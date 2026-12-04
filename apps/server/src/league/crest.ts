import type { CrestStatus, SetClubCrestBody, User } from "@kagz/shared";
import { eq, sql } from "drizzle-orm";
import { writeAudit } from "../audit/audit";
import type { Db } from "../db/client";
import { clubCrestImages, clubs } from "../db/schema";
import {
  afterCrestChange,
  checkCrestPng,
  crestChange,
  decodeBase64,
  toCrest,
  type StoredCrest,
} from "../domain/crest";
import { HttpError, notFound } from "../http/errors";
import { seasonState } from "./contracts";

type Actor = Pick<User, "id" | "email">;

const PROBLEMS = {
  not_png: "Görsel PNG değil ya da bozuk",
  too_big: "Görsel en fazla 300 KB olabilir",
  wrong_size: "Görsel 512×512 piksel olmalı",
} as const;

/** İşlem kaydına yazılan özet: görselin baytları değil, yalnızca türü. */
const summary = (crest: StoredCrest | null) =>
  crest === null
    ? null
    : crest.kind === "image"
      ? { kind: "image" }
      : { kind: "template", shape: crest.shape, symbol: crest.symbol };

async function statusOf(db: Db, clubId: string): Promise<CrestStatus> {
  const [club] = await db
    .select({
      crest: clubs.crest,
      changedSeason: clubs.crestChangedSeason,
      freeNext: clubs.crestFreeNext,
    })
    .from(clubs)
    .where(eq(clubs.id, clubId));
  if (!club) throw notFound("Kulüp");
  const { season, paused } = await seasonState(db);
  return { crest: toCrest(clubId, club.crest) ?? null, ...crestChange(club, season, paused) };
}

/** Menajerin arma durumu: görünen arma ve bu sezon değiştirip değiştiremeyeceği. */
export const crestStatus = (db: Db, clubId: string): Promise<CrestStatus> => statusOf(db, clubId);

/**
 * Armayı şablondan seçer ya da yüklenen PNG'yi saklar (GAME_DESIGN › Kulüp arması). Arma sezonda
 * bir kez değişir (409 `crest_change_limit`); görsel PNG değilse, 512×512 değilse ya da 300 KB'ı
 * aşıyorsa 400 `bad_crest_image`. Yüklenen arma onaysız hemen görünür.
 */
export async function setCrest(
  db: Db,
  change: { clubId: string; actor: Actor; body: SetClubCrestBody },
): Promise<CrestStatus> {
  const { clubId, actor, body } = change;
  let png: Buffer | null = null;
  if (body.kind === "image") {
    png = decodeBase64(body.pngBase64);
    if (!png) throw new HttpError(400, "bad_crest_image", "Görsel okunamadı");
    const problem = checkCrestPng(png);
    if (problem) throw new HttpError(400, "bad_crest_image", PROBLEMS[problem]);
  }
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await tx.execute(sql`select id from clubs where id = ${clubId} for update`);
    const [club] = await tx.select().from(clubs).where(eq(clubs.id, clubId));
    if (!club) throw notFound("Kulüp");
    const { season, paused } = await seasonState(tx);
    const rights = { changedSeason: club.crestChangedSeason, freeNext: club.crestFreeNext };
    if (!crestChange(rights, season, paused).canChange) {
      throw new HttpError(409, "crest_change_limit", "Arma sezonda bir kez değişebilir");
    }

    let crest: StoredCrest;
    if (png) {
      const [image] = await tx
        .insert(clubCrestImages)
        .values({ clubId, png })
        .onConflictDoUpdate({
          target: clubCrestImages.clubId,
          set: { png, updatedAt: sql`now()` },
        })
        .returning({ clubId: clubCrestImages.clubId });
      if (!image) throw new Error("Arma görseli yazılamadı");
      // Sürüm her yüklemede artar ve hiç geri dönmez: adres değişir, tarayıcı önbelleğindeki eski
      // (belki admin'in kaldırdığı) görsel yeni armanın yerine gösterilmez.
      crest = { kind: "image", version: club.crestVersion + 1 };
    } else {
      if (body.kind !== "template") throw new Error("Beklenmeyen arma türü");
      await tx.delete(clubCrestImages).where(eq(clubCrestImages.clubId, clubId));
      crest = { kind: "template", shape: body.shape, symbol: body.symbol };
    }
    const next = afterCrestChange(rights, season, paused);
    await tx
      .update(clubs)
      .set({
        crest,
        crestChangedSeason: next.changedSeason,
        crestFreeNext: next.freeNext,
        ...(crest.kind === "image" ? { crestVersion: crest.version } : {}),
      })
      .where(eq(clubs.id, clubId));
    await writeAudit(tx, {
      actor,
      action: "club.crest",
      target: clubId,
      before: summary(club.crest),
      after: summary(crest),
    });
    return statusOf(tx, clubId);
  });
}

/**
 * Admin yüklenen armayı kaldırır: kulüp kısaltmalı rozete döner, menajer o sezon yeniden seçebilir
 * (bu seçim sezonluk hakkını harcamaz). Yüklenmiş arma yoksa 404.
 */
export async function removeCrest(
  db: Db,
  removal: { clubId: string; actor: Actor; reason: string },
): Promise<void> {
  const { clubId, actor, reason } = removal;
  await db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await tx.execute(sql`select id from clubs where id = ${clubId} for update`);
    const [club] = await tx.select({ crest: clubs.crest }).from(clubs).where(eq(clubs.id, clubId));
    if (club?.crest?.kind !== "image") throw new HttpError(404, "not_found", "Yüklenmiş arma yok");
    await tx.delete(clubCrestImages).where(eq(clubCrestImages.clubId, clubId));
    await tx.update(clubs).set({ crest: null, crestFreeNext: true }).where(eq(clubs.id, clubId));
    await writeAudit(tx, {
      actor,
      action: "club.crest.remove",
      target: clubId,
      before: { kind: "image" },
      after: { removed: true, reason },
    });
  });
}

/** Yüklenen armanın baytları ve güncel sürümü; yoksa null. */
export async function crestImage(
  db: Db,
  clubId: string,
): Promise<{ png: Buffer; version: number } | null> {
  const [row] = await db
    .select({ png: clubCrestImages.png, crest: clubs.crest })
    .from(clubCrestImages)
    .innerJoin(clubs, eq(clubs.id, clubCrestImages.clubId))
    .where(eq(clubCrestImages.clubId, clubId));
  if (!row || row.crest?.kind !== "image") return null;
  return { png: row.png, version: row.crest.version };
}

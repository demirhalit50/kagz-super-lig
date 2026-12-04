import type { ClubSlogan, MascotStatus, SetClubMascotBody, User } from "@kagz/shared";
import { eq, sql } from "drizzle-orm";
import { writeAudit } from "../audit/audit";
import type { Db } from "../db/client";
import { clubMascotImages, clubs } from "../db/schema";
import { afterCrestChange, checkCrestPng, crestChange, decodeBase64 } from "../domain/crest";
import { toMascot, type StoredMascot } from "../domain/mascot";
import { HttpError, notFound } from "../http/errors";
import { seasonState } from "./contracts";

type Actor = Pick<User, "id" | "email">;

const PROBLEMS = {
  not_png: "Görsel PNG değil ya da bozuk",
  too_big: "Görsel en fazla 300 KB olabilir",
  wrong_size: "Görsel 512×512 piksel olmalı",
} as const;

/** İşlem kaydına yazılan özet: görselin baytları değil, yalnızca türü ve adı. */
const summary = (m: StoredMascot | null) =>
  m === null
    ? null
    : {
        kind: m.kind,
        ...(m.kind === "template" ? { animal: m.animal } : {}),
        name: m.name ?? null,
      };

async function statusOf(db: Db, clubId: string): Promise<MascotStatus> {
  const [club] = await db
    .select({
      mascot: clubs.mascot,
      changedSeason: clubs.mascotChangedSeason,
      freeNext: clubs.mascotFreeNext,
    })
    .from(clubs)
    .where(eq(clubs.id, clubId));
  if (!club) throw notFound("Kulüp");
  const { season, paused } = await seasonState(db);
  return { mascot: toMascot(clubId, club.mascot) ?? null, ...crestChange(club, season, paused) };
}

/** Menajerin maskot durumu: görünen maskot ve bu sezon değiştirip değiştiremeyeceği. */
export const mascotStatus = (db: Db, clubId: string): Promise<MascotStatus> => statusOf(db, clubId);

/**
 * Maskotu şablondan seçer ya da yüklenen PNG'yi saklar (GAME_DESIGN › Kulüp maskotu ve sloganı).
 * Sezonda bir kez değişir (409 `mascot_change_limit`); görsel PNG değilse, 512×512 değilse ya da
 * 300 KB'ı aşıyorsa 400 `bad_mascot_image`. Yüklenen görsel onaysız hemen görünür.
 */
export async function setMascot(
  db: Db,
  change: { clubId: string; actor: Actor; body: SetClubMascotBody },
): Promise<MascotStatus> {
  const { clubId, actor, body } = change;
  let png: Buffer | null = null;
  if (body.kind === "image") {
    png = decodeBase64(body.pngBase64);
    if (!png) throw new HttpError(400, "bad_mascot_image", "Görsel okunamadı");
    const problem = checkCrestPng(png);
    if (problem) throw new HttpError(400, "bad_mascot_image", PROBLEMS[problem]);
  }
  const name = body.name ? { name: body.name } : {};
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await tx.execute(sql`select id from clubs where id = ${clubId} for update`);
    const [club] = await tx.select().from(clubs).where(eq(clubs.id, clubId));
    if (!club) throw notFound("Kulüp");
    const { season, paused } = await seasonState(tx);
    const rights = { changedSeason: club.mascotChangedSeason, freeNext: club.mascotFreeNext };
    if (!crestChange(rights, season, paused).canChange) {
      throw new HttpError(409, "mascot_change_limit", "Maskot sezonda bir kez değişebilir");
    }

    let mascot: StoredMascot;
    if (png) {
      await tx
        .insert(clubMascotImages)
        .values({ clubId, png })
        .onConflictDoUpdate({
          target: clubMascotImages.clubId,
          set: { png, updatedAt: sql`now()` },
        });
      // Sürüm hiç geri dönmez: önbellekteki eski (belki kaldırılmış) görsel yeniden gösterilmez.
      mascot = { kind: "image", version: club.mascotVersion + 1, ...name };
    } else {
      if (body.kind !== "template") throw new Error("Beklenmeyen maskot türü");
      await tx.delete(clubMascotImages).where(eq(clubMascotImages.clubId, clubId));
      mascot = { kind: "template", animal: body.animal, ...name };
    }
    const next = afterCrestChange(rights, season, paused);
    await tx
      .update(clubs)
      .set({
        mascot,
        mascotChangedSeason: next.changedSeason,
        mascotFreeNext: next.freeNext,
        ...(mascot.kind === "image" ? { mascotVersion: mascot.version } : {}),
      })
      .where(eq(clubs.id, clubId));
    await writeAudit(tx, {
      actor,
      action: "club.mascot",
      target: clubId,
      before: summary(club.mascot),
      after: summary(mascot),
    });
    return statusOf(tx, clubId);
  });
}

/**
 * Admin yüklenen maskot görselini kaldırır: kulübün maskotu kalmaz, menajer o sezon yeniden seçebilir
 * (bu seçim sezonluk hakkını harcamaz). Yüklenmiş görsel yoksa 404.
 */
export async function removeMascot(
  db: Db,
  removal: { clubId: string; actor: Actor; reason: string },
): Promise<void> {
  const { clubId, actor, reason } = removal;
  await db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await tx.execute(sql`select id from clubs where id = ${clubId} for update`);
    const [club] = await tx
      .select({ mascot: clubs.mascot })
      .from(clubs)
      .where(eq(clubs.id, clubId));
    if (club?.mascot?.kind !== "image") {
      throw new HttpError(404, "not_found", "Yüklenmiş maskot yok");
    }
    await tx.delete(clubMascotImages).where(eq(clubMascotImages.clubId, clubId));
    await tx.update(clubs).set({ mascot: null, mascotFreeNext: true }).where(eq(clubs.id, clubId));
    await writeAudit(tx, {
      actor,
      action: "club.mascot.remove",
      target: clubId,
      before: summary(club.mascot),
      after: { removed: true, reason },
    });
  });
}

/** Yüklenen maskotun baytları ve güncel sürümü; yoksa null. */
export async function mascotImage(
  db: Db,
  clubId: string,
): Promise<{ png: Buffer; version: number } | null> {
  const [row] = await db
    .select({ png: clubMascotImages.png, mascot: clubs.mascot })
    .from(clubMascotImages)
    .innerJoin(clubs, eq(clubs.id, clubMascotImages.clubId))
    .where(eq(clubMascotImages.clubId, clubId));
  if (!row || row.mascot?.kind !== "image") return null;
  return { png: row.png, version: row.mascot.version };
}

/** Sloganı yazar ya da (boş metinle) kaldırır; sınır yok. Değişmediyse kayıt yazılmaz. */
export async function setSlogan(
  db: Db,
  change: { clubId: string; actor: Actor; slogan: string },
): Promise<ClubSlogan> {
  const { clubId, actor } = change;
  const slogan = change.slogan.trim() || null;
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    const [club] = await tx
      .select({ slogan: clubs.slogan })
      .from(clubs)
      .where(eq(clubs.id, clubId))
      .for("update");
    if (!club) throw notFound("Kulüp");
    if (club.slogan !== slogan) {
      await tx.update(clubs).set({ slogan }).where(eq(clubs.id, clubId));
      await writeAudit(tx, {
        actor,
        action: "club.slogan",
        target: clubId,
        before: { slogan: club.slogan },
        after: { slogan },
      });
    }
    return { slogan };
  });
}

/** Admin sloganı kaldırır (gerekçeyle). Slogan yoksa 404. */
export async function removeSlogan(
  db: Db,
  removal: { clubId: string; actor: Actor; reason: string },
): Promise<void> {
  const { clubId, actor, reason } = removal;
  await db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    const [club] = await tx
      .select({ slogan: clubs.slogan })
      .from(clubs)
      .where(eq(clubs.id, clubId))
      .for("update");
    if (!club?.slogan) throw new HttpError(404, "not_found", "Slogan yok");
    await tx.update(clubs).set({ slogan: null }).where(eq(clubs.id, clubId));
    await writeAudit(tx, {
      actor,
      action: "club.slogan.remove",
      target: clubId,
      before: { slogan: club.slogan },
      after: { removed: true, reason },
    });
  });
}

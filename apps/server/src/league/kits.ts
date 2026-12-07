import {
  colorsClash,
  matchKits,
  type KitDesign,
  type KitImageSide,
  type KitKind,
  type KitStatus,
  type SetClubKitsBody,
  type User,
} from "@kagz/shared";
import { and, eq, inArray, sql } from "drizzle-orm";
import { writeAudit } from "../audit/audit";
import type { Db } from "../db/client";
import { clubKitImages, clubs } from "../db/schema";
import { afterCrestChange, checkCrestPng, crestChange, decodeBase64 } from "../domain/crest";
import {
  KIT_IMAGE_COLUMN,
  kitTemplates,
  storedKits,
  toClubKits,
  withoutImage,
} from "../domain/kits";
import { HttpError, notFound } from "../http/errors";
import { getSetting } from "../settings/service";
import { seasonState } from "./contracts";

/**
 * Kulüp formaları (GAME_DESIGN › Forma tasarımı; Halit kararı, 2026-12-04). İki formanın şablonu
 * birlikte sezonda bir kez değişir (ilk tasarım, admin görseli kaldırdıktan sonraki değişiklik ve
 * ara dönem hak harcamaz); görsel yüklemek ve kaldırmak hak harcamaz. Her formanın ön ve arka yüzü
 * için ayrı görsel yüklenir (kullanıcı isteği, 2026-12-07).
 */

type Actor = Pick<User, "id" | "email">;

const PROBLEMS = {
  not_png: "Görsel PNG değil ya da bozuk",
  too_big: "Görsel en fazla 300 KB olabilir",
  wrong_size: "Görsel 512×512 piksel olmalı",
} as const;

/** Formayı çözmek için gereken kulüp sütunları. */
export const kitColumns = {
  id: clubs.id,
  primaryColor: clubs.primaryColor,
  secondaryColor: clubs.secondaryColor,
  kitPattern: clubs.kitPattern,
  kits: clubs.kits,
  kitHomeImage: clubs.kitHomeImage,
  kitAwayImage: clubs.kitAwayImage,
  kitHomeBackImage: clubs.kitHomeBackImage,
  kitAwayBackImage: clubs.kitAwayBackImage,
};

async function statusOf(db: Db, clubId: string): Promise<KitStatus> {
  const [club] = await db
    .select({
      ...kitColumns,
      changedSeason: clubs.kitsChangedSeason,
      freeNext: clubs.kitsFreeNext,
    })
    .from(clubs)
    .where(eq(clubs.id, clubId));
  if (!club) throw notFound("Kulüp");
  const { season, paused } = await seasonState(db);
  return { kits: toClubKits(club), ...crestChange(club, season, paused) };
}

/** Menajerin forma durumu: görünen formalar ve şablonları bu sezon değiştirip değiştiremeyeceği. */
export const kitStatus = (db: Db, clubId: string): Promise<KitStatus> => statusOf(db, clubId);

/** Satırı bu transaction için kilitler ve okur. */
async function lockClub(tx: Db, clubId: string) {
  await tx.execute(sql`select id from clubs where id = ${clubId} for update`);
  const [club] = await tx.select().from(clubs).where(eq(clubs.id, clubId));
  if (!club) throw notFound("Kulüp");
  return club;
}

/**
 * İki formanın şablonunu birlikte kaydeder (görseller korunur). Sezonda bir kez (409
 * `kit_change_limit`); deplasman zemini iç saha zeminine (kulübün ana rengi) `kit.clashThreshold`tan
 * yakınsa 400 `kit_too_close`. İç saha deseni kulübün `kitPattern`'ine yazılır: kulübün tek bir
 * deseni olur (kimlik formu da aynı alanı değiştirir).
 */
export async function setKits(
  db: Db,
  change: { clubId: string; actor: Actor; body: SetClubKitsBody },
): Promise<KitStatus> {
  const { clubId, actor, body } = change;
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    const club = await lockClub(tx, clubId);
    const { season, paused } = await seasonState(tx);
    const rights = { changedSeason: club.kitsChangedSeason, freeNext: club.kitsFreeNext };
    if (!crestChange(rights, season, paused).canChange) {
      throw new HttpError(409, "kit_change_limit", "Formalar sezonda bir kez değişebilir");
    }
    const threshold = await getSetting(tx, "kit.clashThreshold");
    if (colorsClash(body.away.base, club.primaryColor, threshold)) {
      throw new HttpError(400, "kit_too_close", "Deplasman zemini iç saha zeminine çok yakın");
    }
    const next = afterCrestChange(rights, season, paused);
    await tx
      .update(clubs)
      .set({
        kits: storedKits(body),
        kitPattern: body.home.pattern,
        kitsChangedSeason: next.changedSeason,
        kitsFreeNext: next.freeNext,
      })
      .where(eq(clubs.id, clubId));
    await writeAudit(tx, {
      actor,
      action: "club.kits",
      target: clubId,
      before: kitTemplates(club),
      after: body,
    });
    return statusOf(tx, clubId);
  });
}

/**
 * Formanın bir yüzünün (ön / arka; verilmezse ön) görselini yükler ya da değiştirir (hak harcamaz).
 * PNG değilse, 512×512 değilse ya da 300 KB'ı aşıyorsa 400 `bad_kit_image`. Görsel onaysız hemen
 * görünür.
 */
export async function setKitImage(
  db: Db,
  upload: { clubId: string; actor: Actor; kind: KitKind; side?: KitImageSide; pngBase64: string },
): Promise<KitStatus> {
  const { clubId, actor, kind, side = "front" } = upload;
  const column = KIT_IMAGE_COLUMN[kind][side];
  const png = decodeBase64(upload.pngBase64);
  if (!png) throw new HttpError(400, "bad_kit_image", "Görsel okunamadı");
  const problem = checkCrestPng(png);
  if (problem) throw new HttpError(400, "bad_kit_image", PROBLEMS[problem]);
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    const club = await lockClub(tx, clubId);
    await tx
      .insert(clubKitImages)
      .values({ clubId, kind, side, png })
      .onConflictDoUpdate({
        target: [clubKitImages.clubId, clubKitImages.kind, clubKitImages.side],
        set: { png, updatedAt: sql`now()` },
      });
    // Sürüm her yüklemede artar ve hiç geri dönmez: adres değişir, tarayıcı önbelleğindeki eski
    // (belki admin'in kaldırdığı) görsel yeni görselin yerine gösterilmez.
    const version = club.kitImageVersion + 1;
    await tx
      .update(clubs)
      .set({ [column]: version, kitImageVersion: version })
      .where(eq(clubs.id, clubId));
    await writeAudit(tx, {
      actor,
      action: "club.kit.image",
      target: clubId,
      before: club[column] == null ? null : { kind, side },
      after: { kind, side },
    });
    return statusOf(tx, clubId);
  });
}

/**
 * Formanın bir yüzünün (ön / arka; verilmezse ön) görselini kaldırır: vitrinde şablon görünür.
 * Görsel yoksa 404. Admin kaldırırsa (`reason` verilir) menajerin bir sonraki şablon değişikliği
 * hak harcamaz.
 */
export async function removeKitImage(
  db: Db,
  removal: { clubId: string; actor: Actor; kind: KitKind; side?: KitImageSide; reason?: string },
): Promise<KitStatus> {
  const { clubId, actor, kind, side = "front", reason } = removal;
  const column = KIT_IMAGE_COLUMN[kind][side];
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    const club = await lockClub(tx, clubId);
    if (club[column] == null) {
      throw new HttpError(404, "not_found", "Yüklenmiş forma görseli yok");
    }
    await tx
      .delete(clubKitImages)
      .where(
        and(
          eq(clubKitImages.clubId, clubId),
          eq(clubKitImages.kind, kind),
          eq(clubKitImages.side, side),
        ),
      );
    await tx
      .update(clubs)
      .set({ [column]: null, ...(reason === undefined ? {} : { kitsFreeNext: true }) })
      .where(eq(clubs.id, clubId));
    await writeAudit(tx, {
      actor,
      action: "club.kit.image.remove",
      target: clubId,
      before: { kind, side },
      after: reason === undefined ? { kind, side } : { kind, side, reason },
    });
    return statusOf(tx, clubId);
  });
}

/** Yüklenen forma görselinin (ön / arka yüz) baytları ve güncel sürümü; yoksa null. */
export async function kitImage(
  db: Db,
  clubId: string,
  kind: KitKind,
  side: KitImageSide = "front",
): Promise<{ png: Buffer; version: number } | null> {
  const [row] = await db
    .select({ png: clubKitImages.png, version: clubs[KIT_IMAGE_COLUMN[kind][side]] })
    .from(clubKitImages)
    .innerJoin(clubs, eq(clubs.id, clubKitImages.clubId))
    .where(
      and(
        eq(clubKitImages.clubId, clubId),
        eq(clubKitImages.kind, kind),
        eq(clubKitImages.side, side),
      ),
    );
  if (!row || row.version == null) return null;
  return { png: row.png, version: row.version };
}

/**
 * Maçta giyilen formalar (GAME_DESIGN › Forma tasarımı › Maçta hangi forma): ev sahibi iç saha
 * formasını giyer; deplasman takımı da, ancak iki iç saha zemini `kit.clashThreshold`tan yakınsa
 * deplasman formasını giyer. Taktik kilidinde maç girdisine dondurulur; görsel adresi yazılmaz.
 */
export async function wornKits(
  db: Db,
  homeClubId: string,
  awayClubId: string,
): Promise<{ home: KitDesign; away: KitDesign }> {
  const rows = await db
    .select(kitColumns)
    .from(clubs)
    .where(inArray(clubs.id, [homeClubId, awayClubId]));
  const home = rows.find((r) => r.id === homeClubId);
  const away = rows.find((r) => r.id === awayClubId);
  if (!home || !away) throw notFound("Kulüp");
  const threshold = await getSetting(db, "kit.clashThreshold");
  const worn = matchKits(toClubKits(home), toClubKits(away), threshold);
  return { home: withoutImage(worn.home), away: withoutImage(worn.away) };
}

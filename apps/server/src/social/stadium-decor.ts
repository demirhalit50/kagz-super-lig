import {
  DECOR_BASIC_BANNER_ID,
  DECOR_CUSTOM_BANNER_ID,
  DECOR_PLACES,
  EMPTY_MATCH_DECOR,
  RARITIES,
  decorItemById,
  decorKindOf,
  decorProblem,
  openDecorPlaces,
  type AdminClearDecorBody,
  type DecorEntry,
  type DecorPlace,
  type DecorRules,
  type MatchDecor,
  type MatchSideDecor,
  type Rarity,
  type StadiumDecor,
  type StadiumDecorStatus,
  type UploadDecorImageBody,
  type User,
} from "@kagz/shared";
import { eq, or, sql } from "drizzle-orm";
import { writeAudit } from "../audit/audit";
import type { Db } from "../db/client";
import { clubs, fixtures } from "../db/schema";
import { clubStadiumDecor, cosmeticOwnership, matchDecor } from "../db/schema-social";
import { HttpError, notFound } from "../http/errors";
import { facilityLevels } from "../league/facilities";
import { getSetting } from "../settings/service";
import { balanceOf, ensureStart } from "./betting";
import { checkDecorImage } from "./decor-image";

/**
 * Kara market: stadyum süsleri (GAME_DESIGN › Kara market: stadyum süsleri; sözleşme shared
 * `stadium-decor.ts`). Haklar stadyum seviyesiyle bedava gelir (`decor.rights`); eşyalar kozmetik
 * gibi `buyCosmetic` ile alınır. Küfür filtresi yoktur, admin siler. Maç girdisi dondurulurken
 * iki kulübün süsü maça kopyalanır (`freezeMatchDecor`). Oyuna hiçbir etkisi yoktur.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PRICE_KEYS = {
  common: "market.priceCommon",
  select: "market.priceSelect",
  rare: "market.priceRare",
  legendary: "market.priceLegendary",
  epic: "market.priceEpic",
} as const satisfies Record<Rarity, string>;

export async function decorRules(db: Db): Promise<DecorRules> {
  const prices = {} as Record<Rarity, number>;
  for (const r of RARITIES) prices[r] = await getSetting(db, PRICE_KEYS[r]);
  return {
    bannerMaxLength: await getSetting(db, "market.bannerMaxLength"),
    boardMaxLength: await getSetting(db, "decor.boardMaxLength"),
    prices,
    rightsTable: await getSetting(db, "decor.rights"),
  };
}

/** Süs eşyasının fiyatı (shared katalogda değilse undefined). */
export async function decorPrice(db: Db, itemId: string): Promise<number | undefined> {
  const item = decorItemById(itemId);
  if (!item) return undefined;
  return getSetting(db, PRICE_KEYS[item.rarity]);
}

/** Görsel adresi; sürüm tarayıcı önbelleğini yeniler. */
export const decorImagePath = (clubId: string) => `/clubs/${clubId}/stadium-banner`;
const decorImageUrl = (clubId: string, version: number) =>
  `/api${decorImagePath(clubId)}?v=${version}`;

interface DecorRow {
  decor: StadiumDecor;
  hasImage: boolean;
  imageVersion: number;
}

async function decorRow(db: Db, clubId: string): Promise<DecorRow> {
  const [row] = await db
    .select({
      decor: clubStadiumDecor.decor,
      hasImage: sql<boolean>`${clubStadiumDecor.image} is not null`,
      imageVersion: clubStadiumDecor.imageVersion,
    })
    .from(clubStadiumDecor)
    .where(eq(clubStadiumDecor.clubId, clubId));
  return row ?? { decor: {}, hasImage: false, imageVersion: 0 };
}

async function stadiumLevel(db: Db, clubId: string): Promise<number> {
  return (await facilityLevels(db, [clubId])).get(clubId)?.stadium ?? 1;
}

/** Menajerin sahip olduğu süs eşyaları (temel pankart herkeste). */
async function ownedDecor(db: Db, userId: string): Promise<string[]> {
  const rows = await db
    .select({ itemId: cosmeticOwnership.itemId })
    .from(cosmeticOwnership)
    .where(eq(cosmeticOwnership.userId, userId))
    .orderBy(cosmeticOwnership.boughtAt, cosmeticOwnership.itemId);
  return [DECOR_BASIC_BANNER_ID, ...rows.map((r) => r.itemId).filter((id) => decorItemById(id))];
}

function ownClub(user: User): string {
  if (!user.clubId) throw new HttpError(409, "no_club", "Stadyum süsü için kulübün olmalı");
  return user.clubId;
}

export async function decorStatus(db: Db, user: User, now: Date): Promise<StadiumDecorStatus> {
  const clubId = ownClub(user);
  await ensureStart(db, user.id, await getSetting(db, "betting.startBalance"), now);
  const rules = await decorRules(db);
  const level = await stadiumLevel(db, clubId);
  const rights = rules.rightsTable.levels[level - 1]!;
  const open = openDecorPlaces(rights);
  const row = await decorRow(db, clubId);
  return {
    level,
    rights,
    decor: row.decor,
    closed: DECOR_PLACES.filter((p) => row.decor[p] && !open.includes(p)),
    owned: await ownedDecor(db, user.id),
    customBannerUrl: row.hasImage ? decorImageUrl(clubId, row.imageVersion) : null,
    rules,
    balance: await balanceOf(db, user.id),
  };
}

const sameEntry = (a: DecorEntry | undefined, b: DecorEntry | undefined) =>
  a !== undefined && b !== undefined && a.itemId === b.itemId && a.text === b.text;

/**
 * Seçimi kaydeder (tümüyle değişir). Seviye düşünce kapanan yerin süsü olduğu gibi gönderilirse
 * saklanır (silinmez, maça kopyalanmaz); kapalı yere yeni ya da değişmiş süs konamaz.
 */
export async function saveDecor(
  db: Db,
  user: User,
  decor: StadiumDecor,
  now: Date,
): Promise<StadiumDecorStatus> {
  const clubId = ownClub(user);
  const clean: StadiumDecor = {};
  for (const place of DECOR_PLACES) {
    const entry = decor[place];
    if (!entry) continue;
    const text = entry.text?.trim() || null;
    clean[place] = { itemId: entry.itemId, text: decorKindOf(place) === "show" ? null : text };
  }
  const rules = await decorRules(db);
  const level = await stadiumLevel(db, clubId);
  const stored = (await decorRow(db, clubId)).decor;
  const open = [
    ...openDecorPlaces(rules.rightsTable.levels[level - 1]!),
    ...DECOR_PLACES.filter((p) => sameEntry(clean[p], stored[p])),
  ];
  const owned = new Set(await ownedDecor(db, user.id));
  const problem = decorProblem(clean, { open, owned, rules });
  if (problem) {
    const status = ["not_owned", "place_locked"].includes(problem.code) ? 409 : 400;
    throw new HttpError(status, problem.code, problem.message);
  }
  await db
    .insert(clubStadiumDecor)
    .values({ clubId, decor: clean, updatedAt: now })
    .onConflictDoUpdate({
      target: clubStadiumDecor.clubId,
      set: { decor: clean, updatedAt: now },
    });
  return decorStatus(db, user, now);
}

const IMAGE_PROBLEMS = {
  bad_format: "Görsel PNG ya da JPEG değil ya da bozuk",
  too_big: "Görsel en fazla 300 KB olabilir",
  wrong_size: "Görsel 1024×256 piksel olmalı",
} as const;

/** Özel pankart görselini saklar (onaysız hemen görünür). Özel pankart alınmamışsa 409. */
export async function uploadDecorImage(
  db: Db,
  user: User,
  body: UploadDecorImageBody,
  now: Date,
): Promise<StadiumDecorStatus> {
  const clubId = ownClub(user);
  const owned = await ownedDecor(db, user.id);
  if (!owned.includes(DECOR_CUSTOM_BANNER_ID)) {
    throw new HttpError(409, "not_owned", "Görsel yüklemek için önce özel pankartı almalısın");
  }
  const bytes =
    body.base64.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(body.base64)
      ? Buffer.from(body.base64, "base64")
      : null;
  if (!bytes) throw new HttpError(400, "bad_decor_image", "Görsel okunamadı");
  const problem = checkDecorImage(bytes, body.mime);
  if (problem) throw new HttpError(400, "bad_decor_image", IMAGE_PROBLEMS[problem]);
  await db
    .insert(clubStadiumDecor)
    .values({ clubId, image: bytes, imageMime: body.mime, imageVersion: 1, updatedAt: now })
    .onConflictDoUpdate({
      target: clubStadiumDecor.clubId,
      set: {
        image: bytes,
        imageMime: body.mime,
        imageVersion: sql`${clubStadiumDecor.imageVersion} + 1`,
        updatedAt: now,
      },
    });
  return decorStatus(db, user, now);
}

/** Yüklenen özel pankart görseli (herkese açık, sözleşme dışı uç). */
export async function decorImage(
  db: Db,
  clubId: string,
): Promise<{ bytes: Buffer; mime: string; version: number } | null> {
  if (!UUID.test(clubId)) return null;
  const [row] = await db
    .select({
      image: clubStadiumDecor.image,
      mime: clubStadiumDecor.imageMime,
      version: clubStadiumDecor.imageVersion,
    })
    .from(clubStadiumDecor)
    .where(eq(clubStadiumDecor.clubId, clubId));
  if (!row?.image || !row.mime) return null;
  return { bytes: row.image, mime: row.mime, version: row.version };
}

/** Bir kulübün maça kopyalanacak süsü: yalnızca açık yerler; menajeri yoksa ya da boşsa null. */
async function sideDecor(
  db: Db,
  clubId: string,
  side: "home" | "away",
  rules: DecorRules,
): Promise<MatchSideDecor | null> {
  const [club] = await db
    .select({ owner: clubs.ownerUserId })
    .from(clubs)
    .where(eq(clubs.id, clubId));
  if (!club?.owner) return null; // bot kulüp: varsayılan panolar
  const row = await decorRow(db, clubId);
  const rights =
    side === "home"
      ? rules.rightsTable.levels[(await stadiumLevel(db, clubId)) - 1]!
      : rules.rightsTable.away;
  const open = openDecorPlaces(rights);
  const decor: StadiumDecor = {};
  for (const place of open) {
    const entry = row.decor[place];
    if (entry && (entry.itemId === null || decorItemById(entry.itemId))) decor[place] = entry;
  }
  if (Object.keys(decor).length === 0) return null;
  const usesImage = Object.values(decor).some((e) => e?.itemId === DECOR_CUSTOM_BANNER_ID);
  return {
    clubId,
    decor,
    customBannerUrl: usesImage && row.hasImage ? decorImageUrl(clubId, row.imageVersion) : null,
  };
}

/**
 * Maç girdisi dondurulurken çağrılır (aynı transaction): iki kulübün o anki süsleri maça
 * kopyalanır. Maç ve tekrarları hep bu görüntüyle oynar.
 */
export async function freezeMatchDecor(
  tx: Db,
  fixture: { id: string; homeClubId: string; awayClubId: string },
): Promise<void> {
  const rules = await decorRules(tx);
  const decor: MatchDecor = {
    home: await sideDecor(tx, fixture.homeClubId, "home", rules),
    away: await sideDecor(tx, fixture.awayClubId, "away", rules),
  };
  if (!decor.home && !decor.away) return;
  await tx.insert(matchDecor).values({ fixtureId: fixture.id, decor }).onConflictDoNothing();
}

/** Maçın donmuş süsleri; girdi donmamışsa ya da süs yoksa iki taraf null. */
export async function matchDecorOf(db: Db, fixtureId: string): Promise<MatchDecor> {
  if (!UUID.test(fixtureId)) throw notFound("Maç");
  const [fixture] = await db
    .select({ id: fixtures.id })
    .from(fixtures)
    .where(eq(fixtures.id, fixtureId));
  if (!fixture) throw notFound("Maç");
  const [row] = await db
    .select({ decor: matchDecor.decor })
    .from(matchDecor)
    .where(eq(matchDecor.fixtureId, fixtureId));
  return row?.decor ?? EMPTY_MATCH_DECOR;
}

/**
 * Admin: bir yerin yazısını ya da özel pankart görselini gerekçeyle siler; donmuş maç
 * kopyalarından da kalkar. İşlem kaydı `club.decor.clear`.
 */
export async function adminClearDecor(
  db: Db,
  actor: User,
  clubId: string,
  body: AdminClearDecorBody,
): Promise<void> {
  if (!UUID.test(clubId)) throw notFound("Kulüp");
  await db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await tx.execute(sql`select 1 from ${clubs} where ${clubs.id} = ${clubId} for update`);
    const [row] = await tx
      .select({ decor: clubStadiumDecor.decor, hasImage: sql<boolean>`image is not null` })
      .from(clubStadiumDecor)
      .where(eq(clubStadiumDecor.clubId, clubId));
    let before: unknown;
    if (body.target === "image") {
      if (!row?.hasImage) throw notFound("Pankart görseli");
      before = { image: true };
      await tx
        .update(clubStadiumDecor)
        .set({ image: null, imageMime: null })
        .where(eq(clubStadiumDecor.clubId, clubId));
    } else {
      const place: DecorPlace = body.target;
      const entry = row?.decor[place];
      if (!entry?.text) throw notFound("Süs yazısı");
      before = { place, text: entry.text };
      await tx
        .update(clubStadiumDecor)
        .set({ decor: { ...row!.decor, [place]: { ...entry, text: null } } })
        .where(eq(clubStadiumDecor.clubId, clubId));
    }

    // Donmuş kopyalar: bu kulübün taraf olduğu maçlar.
    const frozen = await tx
      .select({ fixtureId: matchDecor.fixtureId, decor: matchDecor.decor })
      .from(matchDecor)
      .where(
        or(
          sql`${matchDecor.decor} -> 'home' ->> 'clubId' = ${clubId}`,
          sql`${matchDecor.decor} -> 'away' ->> 'clubId' = ${clubId}`,
        ),
      );
    for (const f of frozen) {
      const next: MatchDecor = { home: f.decor.home, away: f.decor.away };
      for (const side of ["home", "away"] as const) {
        const s = next[side];
        if (s?.clubId !== clubId) continue;
        if (body.target === "image") next[side] = { ...s, customBannerUrl: null };
        else {
          const e = s.decor[body.target];
          if (e) next[side] = { ...s, decor: { ...s.decor, [body.target]: { ...e, text: null } } };
        }
      }
      await tx.update(matchDecor).set({ decor: next }).where(eq(matchDecor.fixtureId, f.fixtureId));
    }

    await writeAudit(tx, {
      actor,
      action: "club.decor.clear",
      target: clubId,
      before,
      after: { target: body.target, reason: body.reason, matches: frozen.length },
    });
  });
}

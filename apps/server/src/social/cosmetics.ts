import {
  CLUB_COSMETIC_SLOTS,
  COSMETIC_SLOTS,
  EMPTY_LOOK,
  bannerTextProblem,
  cosmeticById,
  decorItemById,
  type ClubLook,
  type CosmeticRules,
  type CosmeticShop,
  type ManagerLook,
  type SaveLookBody,
  type User,
} from "@kagz/shared";
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { writeAudit } from "../audit/audit";
import type { Db } from "../db/client";
import { clubs, users } from "../db/schema";
import { cosmeticOwnership, managerLooks, walletTransactions } from "../db/schema-social";
import { HttpError, notFound } from "../http/errors";
import { getSetting } from "../settings/service";
import { balanceOf, ensureStart, type Tx } from "./betting";
import { decorPrice } from "./stadium-decor";

/**
 * Kara market: kozmetik (GAME_DESIGN › İddia ve kara market; sözleşme shared `cosmetics.ts`).
 * Katalog shared `COSMETICS`'te; sunucu yalnızca sahipliği ve takılı görünümü saklar. Jeton
 * iddiadaki cüzdandan `purchase` hareketiyle düşer. Kozmetiklerin oyuna etkisi yoktur.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function cosmeticRules(db: Db): Promise<CosmeticRules> {
  return {
    prices: {
      common: await getSetting(db, "market.priceCommon"),
      rare: await getSetting(db, "market.priceRare"),
      legendary: await getSetting(db, "market.priceLegendary"),
    },
    bannerMaxLength: await getSetting(db, "market.bannerMaxLength"),
  };
}

async function ownedItems(db: Db | Tx, userId: string): Promise<string[]> {
  const rows = await db
    .select({ itemId: cosmeticOwnership.itemId })
    .from(cosmeticOwnership)
    .where(eq(cosmeticOwnership.userId, userId))
    .orderBy(cosmeticOwnership.boughtAt, cosmeticOwnership.itemId);
  return rows.map((r) => r.itemId);
}

async function lookOf(db: Db | Tx, userId: string): Promise<ManagerLook> {
  const [row] = await db
    .select({ look: managerLooks.look })
    .from(managerLooks)
    .where(eq(managerLooks.userId, userId));
  return { ...EMPTY_LOOK, ...row?.look };
}

async function storeLook(db: Db | Tx, userId: string, look: ManagerLook, now: Date) {
  await db
    .insert(managerLooks)
    .values({ userId, look, updatedAt: now })
    .onConflictDoUpdate({ target: managerLooks.userId, set: { look, updatedAt: now } });
}

export async function cosmeticShop(db: Db, user: User, now: Date): Promise<CosmeticShop> {
  await ensureStart(db, user.id, await getSetting(db, "betting.startBalance"), now);
  return {
    rules: await cosmeticRules(db),
    balance: await balanceOf(db, user.id),
    owned: await ownedItems(db, user.id),
    look: await lookOf(db, user.id),
  };
}

export async function buyCosmetic(
  db: Db,
  user: User,
  itemId: string,
  now: Date,
): Promise<CosmeticShop> {
  // Stadyum süsleri de buradan alınır (GAME_DESIGN › Kara market: stadyum süsleri).
  const item = cosmeticById(itemId);
  const decor = item ? undefined : decorItemById(itemId);
  if (!item && !decor) throw new HttpError(404, "not_found", "Böyle bir eşya yok");
  if (decor?.free) throw new HttpError(409, "already_owned", "Bu eşya herkese bedava");
  if (!user.clubId && (decor || CLUB_COSMETIC_SLOTS.includes(item!.slot))) {
    throw new HttpError(
      409,
      "club_required",
      "Bu eşya kulüp için; misafir yalnızca kişisel eşya alabilir",
    );
  }
  const price = item
    ? (await cosmeticRules(db)).prices[item.rarity]
    : (await decorPrice(db, itemId))!;
  await db.transaction(async (tx) => {
    // Aynı anda iki satın alma bakiyeyi aşmasın, aynı eşya iki kez alınmasın.
    await tx.execute(sql`select 1 from ${users} where ${users.id} = ${user.id} for update`);
    await ensureStart(tx, user.id, await getSetting(db, "betting.startBalance"), now);
    const [had] = await tx
      .select({ itemId: cosmeticOwnership.itemId })
      .from(cosmeticOwnership)
      .where(and(eq(cosmeticOwnership.userId, user.id), eq(cosmeticOwnership.itemId, itemId)));
    if (had) throw new HttpError(409, "already_owned", "Bu eşya zaten senin");
    if ((await balanceOf(tx, user.id)) < price) {
      throw new HttpError(409, "insufficient_balance", "Jetonun yetmiyor");
    }
    await tx.insert(cosmeticOwnership).values({ userId: user.id, itemId, boughtAt: now });
    await tx.insert(walletTransactions).values({
      userId: user.id,
      kind: "purchase",
      amount: -price,
      refId: itemId,
      dedupeKey: `cosmetic:${user.id}:${itemId}`,
      at: now,
    });
  });
  return cosmeticShop(db, user, now);
}

/** Gönderilen alanlar değişir, `null` çıkarır. */
export async function saveLook(
  db: Db,
  user: User,
  body: SaveLookBody,
  now: Date,
): Promise<ManagerLook> {
  const next = await lookOf(db, user.id);
  const owned = new Set(await ownedItems(db, user.id));
  for (const slot of COSMETIC_SLOTS) {
    const id = body[slot];
    if (id === undefined) continue;
    if (id !== null) {
      const item = cosmeticById(id);
      if (!item || item.slot !== slot) {
        throw new HttpError(400, "wrong_slot", "Bu eşya oraya takılmaz");
      }
      if (!owned.has(id)) throw new HttpError(409, "not_owned", "Önce satın almalısın");
    }
    next[slot] = id;
  }
  if (body.bannerText !== undefined) {
    if (body.bannerText === null) next.bannerText = null;
    else {
      const max = await getSetting(db, "market.bannerMaxLength");
      const problem = bannerTextProblem(body.bannerText, max);
      if (problem) throw new HttpError(400, "banner_text_rejected", problem);
      next.bannerText = body.bannerText.trim();
    }
  }
  await storeLook(db, user.id, next, now);
  return next;
}

/** Menajeri olan kulüplerin görünümü (kulüp kartı, amblem süsü). */
export async function listClubLooks(db: Db): Promise<ClubLook[]> {
  const rows = await db
    .select({ clubId: clubs.id, userId: users.id, displayName: users.displayName })
    .from(clubs)
    .innerJoin(users, eq(users.id, clubs.ownerUserId))
    .where(isNotNull(clubs.ownerUserId))
    .orderBy(clubs.name);
  const ids = rows.map((r) => r.userId);
  const looks = new Map(
    ids.length
      ? (
          await db
            .select({ userId: managerLooks.userId, look: managerLooks.look })
            .from(managerLooks)
            .where(inArray(managerLooks.userId, ids))
        ).map((r) => [r.userId, r.look])
      : [],
  );
  return rows.map((r) => ({ ...r, look: { ...EMPTY_LOOK, ...looks.get(r.userId) } }));
}

/** Admin: pankart yazısını siler (pankart takılı kalır); işlem kaydına eski yazıyla düşer. */
export async function adminClearBanner(
  db: Db,
  actor: User,
  userId: string,
  reason: string,
  now: Date,
): Promise<void> {
  if (!UUID.test(userId)) throw notFound("Kullanıcı");
  await db.transaction(async (tx) => {
    const [target] = await tx.select({ id: users.id }).from(users).where(eq(users.id, userId));
    if (!target) throw notFound("Kullanıcı");
    const look = await lookOf(tx, userId);
    await storeLook(tx, userId, { ...look, bannerText: null }, now);
    await writeAudit(tx, {
      actor,
      action: "look.clearBanner",
      target: userId,
      before: { bannerText: look.bannerText },
      after: { bannerText: null, reason },
    });
  });
}

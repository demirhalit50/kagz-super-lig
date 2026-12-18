import {
  CLUB_COSMETIC_SLOTS,
  bannerTextProblem,
  COSMETIC_SLOTS,
  cosmeticById,
  decorItemById,
  EMPTY_LOOK,
  type BettingRules,
  type ClubLook,
  type CosmeticRules,
  type CosmeticShop,
  type Fixture,
  type ManagerLook,
  type Rarity,
  type SaveLookBody,
  type User,
} from "@kagz/shared";
import { recordPurchase, wallet } from "./betting";

/** Mock kara market: kozmetik (gerçekte sunucu, Faz 8 [B]). */

const owned = new Map<string, Set<string>>();
const looks = new Map<string, ManagerLook>();

export const resetCosmetics = () => {
  owned.clear();
  looks.clear();
};

export const ownedBy = (userId: string) => owned.get(userId) ?? new Set<string>();
export const lookOf = (userId: string): ManagerLook => looks.get(userId) ?? { ...EMPTY_LOOK };

type Fail = { ok: false; status: number; code: string; message: string };

export function cosmeticShop(
  fixtures: Fixture[],
  user: User,
  rules: CosmeticRules,
  betting: BettingRules,
): CosmeticShop {
  return {
    rules,
    balance: wallet(fixtures, user, betting).balance,
    owned: [...ownedBy(user.id)],
    look: lookOf(user.id),
  };
}

export function buyCosmetic(
  fixtures: Fixture[],
  user: User,
  itemId: string,
  rules: CosmeticRules,
  betting: BettingRules,
  now = Date.now(),
  /** Stadyum süsleri de buradan alınır (kademe fiyatları süs kurallarından). */
  decorPrices?: Record<Rarity, number>,
): { ok: true; shop: CosmeticShop } | Fail {
  const item = cosmeticById(itemId);
  const decor = item ? undefined : decorItemById(itemId);
  if (!item && !decor) {
    return { ok: false, status: 404, code: "not_found", message: "Böyle bir eşya yok" };
  }
  const mine = ownedBy(user.id);
  if (mine.has(itemId) || decor?.free) {
    return { ok: false, status: 409, code: "already_owned", message: "Bu eşya zaten senin" };
  }
  if (!user.clubId && (decor || CLUB_COSMETIC_SLOTS.includes(item!.slot))) {
    return {
      ok: false,
      status: 409,
      code: "club_required",
      message: "Bu eşya kulüp için; misafir yalnızca kişisel eşya alabilir",
    };
  }
  const price = item ? rules.prices[item.rarity] : (decorPrices?.[decor!.rarity] ?? 0);
  if (wallet(fixtures, user, betting).balance < price) {
    return { ok: false, status: 409, code: "insufficient_balance", message: "Jetonun yetmiyor" };
  }
  recordPurchase(user.id, itemId, price, now);
  owned.set(user.id, new Set([...mine, itemId]));
  return { ok: true, shop: cosmeticShop(fixtures, user, rules, betting) };
}

export function saveLook(
  user: User,
  body: SaveLookBody,
  rules: CosmeticRules,
): { ok: true; look: ManagerLook } | Fail {
  const next = lookOf(user.id);
  const mine = ownedBy(user.id);
  for (const slot of COSMETIC_SLOTS) {
    const id = body[slot];
    if (id === undefined) continue;
    if (id !== null) {
      const item = cosmeticById(id);
      if (!item || item.slot !== slot) {
        return { ok: false, status: 400, code: "wrong_slot", message: "Bu eşya oraya takılmaz" };
      }
      if (!mine.has(id)) {
        return { ok: false, status: 409, code: "not_owned", message: "Önce satın almalısın" };
      }
    }
    next[slot] = id;
  }
  if (body.bannerText !== undefined) {
    if (body.bannerText === null) next.bannerText = null;
    else {
      const problem = bannerTextProblem(body.bannerText, rules.bannerMaxLength);
      if (problem) {
        return { ok: false, status: 400, code: "banner_text_rejected", message: problem };
      }
      next.bannerText = body.bannerText.trim();
    }
  }
  looks.set(user.id, next);
  return { ok: true, look: next };
}

/** Menajeri olan kulüplerin görünümü. */
export const clubLooks = (users: User[]): ClubLook[] =>
  users
    .filter((u) => u.clubId)
    .map((u) => ({
      clubId: u.clubId!,
      userId: u.id,
      displayName: u.displayName,
      look: lookOf(u.id),
    }));

/** Admin: pankart yazısını siler; önceki yazıyı döner (işlem kaydı için). */
export function clearBanner(userId: string): string | null {
  const look = lookOf(userId);
  const before = look.bannerText;
  looks.set(userId, { ...look, bannerText: null });
  return before;
}

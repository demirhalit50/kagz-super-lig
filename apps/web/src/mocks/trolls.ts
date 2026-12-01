import {
  renderFakeNews,
  trollPrice,
  trollProblem,
  type BettingRules,
  type DefenseKind,
  type Fixture,
  type NewsItem,
  type PlaceTrollBody,
  type Troll,
  type TrollEffect,
  type TrollKind,
  type TrollRules,
  type TrollShop,
  type User,
} from "@kagz/shared";
import { recordPurchase, wallet } from "./betting";
import { clubs, playersByClub } from "./data";

/**
 * Mock kara market: trol (gerçekte sunucu, Faz 8 [B]). Troller yalnızca görünüştür.
 * Menajeri olmayan (bot) kulübe de trol yapılabilir, yalnızca "menajere lakap" yapılamaz.
 */

const HOUR = 3_600_000;

interface Stored {
  id: string;
  kind: TrollKind;
  authorId: string;
  authorName: string;
  targetClubId: string;
  playerId: string | null;
  text: string;
  extra: string | null;
  createdAt: number;
  endsAt: number;
  anonymous: boolean;
  reflected: boolean;
  removed: boolean;
}

const trolls: Stored[] = [];
const defenses = new Map<string, { shield: number; mirror: number }>();
let seq = 0;

export function resetTrolls() {
  trolls.length = 0;
  defenses.clear();
  seq = 0;
}

/** Testler için: bir kulübe savunma ver. */
export function setDefense(clubId: string, kind: DefenseKind, until: number) {
  const d = defenses.get(clubId) ?? { shield: 0, mirror: 0 };
  defenses.set(clubId, { ...d, [kind]: until });
}

/** Testler için: bütün trolleri `hours` saat geçmişe kaydır (süre dolsun, haber açıklansın). */
export function ageTrolls(hours: number) {
  for (const t of trolls) {
    t.createdAt -= hours * HOUR;
    t.endsAt -= hours * HOUR;
  }
}

const clubById = (id: string) => clubs.find((c) => c.id === id);
const managerOf = (clubId: string, users: User[]) => users.find((u) => u.clubId === clubId);
const status = (t: Stored, now: number): Troll["status"] =>
  t.removed ? "removed" : t.endsAt <= now ? "expired" : "active";

function view(t: Stored, viewer: User, now: number): Troll {
  const mine = t.authorId === viewer.id;
  const revealed = mine || t.reflected || (status(t, now) !== "active" && !t.anonymous);
  return {
    id: t.id,
    kind: t.kind,
    targetClubId: t.targetClubId,
    playerId: t.playerId,
    text: t.text,
    createdAt: new Date(t.createdAt).toISOString(),
    endsAt: new Date(t.endsAt).toISOString(),
    status: status(t, now),
    reflected: t.reflected,
    anonymous: t.anonymous,
    mine,
    author: revealed ? { userId: t.authorId, displayName: t.authorName } : null,
  };
}

const until = (n: number, now: number) => (n > now ? new Date(n).toISOString() : null);

export function trollShop(
  fixtures: Fixture[],
  user: User,
  rules: TrollRules,
  betting: BettingRules,
  now = Date.now(),
): TrollShop {
  const d = user.clubId ? defenses.get(user.clubId) : undefined;
  const newest = [...trolls].reverse();
  return {
    rules,
    balance: wallet(fixtures, user, betting).balance,
    defenses: { shieldUntil: until(d?.shield ?? 0, now), mirrorUntil: until(d?.mirror ?? 0, now) },
    sent: newest
      .filter((t) => t.authorId === user.id)
      .slice(0, 50)
      .map((t) => view(t, user, now)),
    received: newest
      .filter((t) => t.targetClubId === user.clubId)
      .slice(0, 50)
      .map((t) => view(t, user, now)),
  };
}

type Fail = { ok: false; status: number; code: string; message: string };
const fail = (status: number, code: string, message: string): Fail => ({
  ok: false,
  status,
  code,
  message,
});

/** Yalan haber başlığı, verilen kulübün adlarıyla. */
function newsTitle(templateId: string, clubId: string, playerId: string | null, users: User[]) {
  const club = clubById(clubId)!;
  const p = playerId ? playersByClub.get(clubId)?.find((x) => x.id === playerId) : undefined;
  return renderFakeNews(templateId, {
    manager: managerOf(clubId, users)?.displayName ?? club.ownerName ?? "Teknik direktör",
    club: club.name,
    player: p ? `${p.firstName} ${p.lastName}` : null,
  });
}

export function placeTroll(
  fixtures: Fixture[],
  user: User,
  body: PlaceTrollBody,
  rules: TrollRules,
  betting: BettingRules,
  users: User[],
  now = Date.now(),
): { ok: true; troll: Troll; reflected: boolean } | Fail {
  const problem = trollProblem(body, rules);
  if (problem) return fail(400, "invalid_troll", problem);
  if (!clubById(body.targetClubId)) return fail(404, "not_found", "Kulüp bulunamadı");
  if (body.targetClubId === user.clubId || !user.clubId) {
    return fail(400, "own_club", "Kendi kulübüne trol yapamazsın");
  }
  if (body.kind === "managerNickname" && !managerOf(body.targetClubId, users)) {
    return fail(409, "no_manager", "Bu kulübün menajeri yok");
  }
  if (body.playerId && !playersByClub.get(body.targetClubId)?.some((p) => p.id === body.playerId)) {
    return fail(400, "invalid_troll", "Oyuncu bu kulüpte değil");
  }
  const def = defenses.get(body.targetClubId);
  if ((def?.shield ?? 0) > now) return fail(409, "shielded", "Bu kulübün kalkanı var");
  const active = (clubId: string) =>
    trolls.find(
      (t) => t.kind === body.kind && t.targetClubId === clubId && status(t, now) === "active",
    );
  if (active(body.targetClubId)) {
    return fail(409, "troll_active", "Bu kulüpte aynı türden bir trol zaten sürüyor");
  }
  const price = trollPrice(body.kind, body.hours, body.anonymous, rules);
  if (wallet(fixtures, user, betting).balance < price) {
    return fail(409, "insufficient_balance", "Jetonun yetmiyor");
  }

  // Ayna: trol yapana döner, adı hemen açıklanır, ayna tükenir.
  const reflected = (def?.mirror ?? 0) > now;
  let target = body.targetClubId;
  let playerId = body.playerId ?? null;
  if (reflected) {
    defenses.set(body.targetClubId, { ...def!, mirror: 0 });
    target = user.clubId;
    if (playerId) {
      const best = [...(playersByClub.get(target) ?? [])].sort(
        (a, b) => b.currentAbility - a.currentAbility,
      )[0];
      playerId = best?.id ?? null;
    }
    // Kulüp başına türden bir trol: yapanın üstünde aynısı varsa yerini yenisi alır.
    const old = active(target);
    if (old) old.removed = true;
  }
  const text =
    body.kind === "fakeNews"
      ? newsTitle(body.templateId!, target, playerId, users)
      : (body.text ?? "").trim();
  if (text === null) return fail(400, "invalid_troll", "Haber kalıbı bu kulübe uymuyor");

  const id = `troll-${++seq}`;
  const hours = body.kind === "fakeNews" ? rules.fakeNewsRevealHours : body.hours;
  const t: Stored = {
    id,
    kind: body.kind,
    authorId: user.id,
    authorName: user.displayName,
    targetClubId: target,
    playerId: body.kind === "playerNickname" || body.kind === "fakeNews" ? playerId : null,
    text: text || TROLL_PLACEHOLDER[body.kind],
    extra: body.extra?.trim() || null,
    createdAt: now,
    endsAt: now + hours * HOUR,
    anonymous: body.anonymous,
    reflected,
    removed: false,
  };
  recordPurchase(user.id, id, price, now);
  trolls.push(t);
  return { ok: true, troll: view(t, user, now), reflected };
}

const TROLL_PLACEHOLDER: Record<TrollKind, string> = {
  managerNickname: "",
  playerNickname: "",
  emblemScribble: "Karalandı",
  stadiumName: "",
  pinkKit: "Pembe",
  fakeNews: "",
};

export function buyDefense(
  fixtures: Fixture[],
  user: User,
  kind: DefenseKind,
  rules: TrollRules,
  betting: BettingRules,
  now = Date.now(),
): { ok: true; shop: TrollShop } | Fail {
  if (!user.clubId) return fail(409, "no_manager", "Kulübün yok");
  const d = defenses.get(user.clubId) ?? { shield: 0, mirror: 0 };
  if (d[kind] > now) return fail(409, "defense_active", "Bu savunma zaten açık");
  const price = kind === "shield" ? rules.shieldPrice : rules.mirrorPrice;
  if (wallet(fixtures, user, betting).balance < price) {
    return fail(409, "insufficient_balance", "Jetonun yetmiyor");
  }
  recordPurchase(user.id, `defense-${kind}`, price, now);
  const hours = kind === "shield" ? rules.shieldHours : rules.mirrorHours;
  defenses.set(user.clubId, { ...d, [kind]: now + hours * HOUR });
  return { ok: true, shop: trollShop(fixtures, user, rules, betting, now) };
}

/** Görünüşe uygulanan etkin troller (yalan haber hariç, yazar yok). */
export function activeEffects(now = Date.now()): TrollEffect[] {
  return trolls
    .filter((t) => t.kind !== "fakeNews" && status(t, now) === "active")
    .map((t) => ({
      id: t.id,
      kind: t.kind as TrollEffect["kind"],
      targetClubId: t.targetClubId,
      playerId: t.playerId,
      text: t.text,
      endsAt: new Date(t.endsAt).toISOString(),
    }));
}

/** Haber akışına giren yalan haberler. Açıklanana kadar `fake` alanı yok. */
export function fakeNewsItems(now = Date.now()): NewsItem[] {
  return trolls
    .filter((t) => t.kind === "fakeNews" && !t.removed)
    .map((t) => {
      const revealed = t.reflected || t.endsAt <= now;
      return {
        id: `news-${t.id}`,
        kind: t.playerId ? "transferRumor" : "headline",
        title: t.text,
        body: t.extra ?? "Kulis kaynaklarımız bu iddiayı doğruluyor. Gelişmeleri takip ediyoruz.",
        publishedAt: new Date(t.createdAt).toISOString(),
        author: "Spiker Rıza",
        source: "ai",
        fixtureId: null,
        clubIds: [t.targetClubId],
        playerIds: t.playerId ? [t.playerId] : [],
        ...(revealed
          ? { fake: { authorName: t.anonymous && !t.reflected ? null : t.authorName } }
          : {}),
      };
    });
}

/** Admin: etkin troller yazarıyla (yalan haber açıklanana kadar etkin sayılır). */
export function adminTrolls(admin: User, now = Date.now()) {
  return trolls
    .filter((t) => status(t, now) === "active")
    .reverse()
    .map((t) => ({
      ...view(t, admin, now),
      author: { userId: t.authorId, displayName: t.authorName },
    }));
}

/** Admin: trolü kaldırır; işlem kaydı için önceki hâli döner. */
export function removeTroll(id: string): Stored | null {
  const t = trolls.find((x) => x.id === id && !x.removed);
  if (!t) return null;
  t.removed = true;
  return t;
}

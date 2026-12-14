import { autoPickTactic } from "@kagz/engine";
import {
  couponPayout,
  couponProblem,
  FIRST_GOAL_TIMES,
  marketPicks,
  matchOutcome,
  ownMatchAllowed,
  selectionWins,
  type BettingBoard,
  type BettingRules,
  type Coupon,
  type CouponSelection,
  type Fixture,
  type FixtureOdds,
  type Market,
  type MarketOdds,
  type PlaceCouponBody,
  type PlayerPublic,
  type Position,
  type User,
  type Wallet,
  type WalletTx,
} from "@kagz/shared";
import { playersByClub, quickResult } from "./data";

/**
 * Mock iddia (gerçekte sunucu, Faz 8 [B]). Oranlar basit bir Poisson modelinden: takım gücü
 * ilk 11'in ortalama mevcut yeteneği. Mock fikstürü geçmiş tarihli olduğu için bültendeki maç
 * saatleri SAHTE: sıradaki haftanın maçları "2 saat sonra" sayılır.
 */

const HOUR = 3_600_000;
const MAX_ODDS = 50;
const MAX_GOALS = 10;

// --- Model ---

function startingEleven(clubId: string): PlayerPublic[] {
  const players = playersByClub.get(clubId) ?? [];
  const byId = new Map(players.map((p) => [p.id, p]));
  const tactic = autoPickTactic(players);
  return tactic.lineup.map((s) => byId.get(s.playerId)).filter((p): p is PlayerPublic => !!p);
}

const strength = (eleven: PlayerPublic[]) =>
  eleven.reduce((a, p) => a + p.currentAbility, 0) / Math.max(1, eleven.length);

function poisson(lambda: number): number[] {
  const out: number[] = [];
  let p = Math.exp(-lambda);
  for (let k = 0; k <= MAX_GOALS; k++) {
    out.push(p);
    p = (p * lambda) / (k + 1);
  }
  return out;
}

/** Gol payı: mevkiye ve şut özelliğine göre. */
const SCORE_SHARE: Partial<Record<Position, number>> = {
  ST: 0.35,
  LW: 0.18,
  RW: 0.18,
  AM: 0.14,
  LM: 0.08,
  RM: 0.08,
  CM: 0.06,
  DM: 0.03,
  LB: 0.02,
  RB: 0.02,
  CB: 0.03,
};
const POTM_SHARE: Partial<Record<Position, number>> = {
  ST: 1.6,
  AM: 1.4,
  LW: 1.3,
  RW: 1.3,
  GK: 0.8,
};

/** Sabit olasılıklı pazarlar ("var" ya da "üst" olasılığı). TODO(design): motor istatistiğinden. */
const FLAT_YES: Partial<Record<Market, number>> = {
  redCard: 0.12,
  penalty: 0.25,
  corners: 0.45,
  yellowCards: 0.55,
  ownGoal: 0.06,
  hatTrick: 0.03,
};

const price = (p: number, boost: number) =>
  Math.min(MAX_ODDS, Math.max(1.05, Math.round((1 / Math.max(p, 1e-3)) * (1 + boost) * 100) / 100));

interface Priced {
  fixture: Fixture;
  markets: Map<
    Market,
    Map<string, { odds: number; playerName: string | null; side: "home" | "away" | null }>
  >;
}

/** Maç boyu beklenen gol (ev, deplasman): ilk 11'lerin gücünden. */
export function teamLambdas(f: Fixture) {
  const diff =
    (strength(startingEleven(f.homeClubId)) - strength(startingEleven(f.awayClubId))) / 15;
  return { lh: 1.45 * Math.exp(diff / 2), la: 1.15 * Math.exp(-diff / 2) };
}

function priceFixture(f: Fixture, boost: number): Priced {
  const home = startingEleven(f.homeClubId);
  const away = startingEleven(f.awayClubId);
  const { lh, la } = teamLambdas(f);
  const ph = poisson(lh);
  const pa = poisson(la);
  const hh = poisson(lh / 2);
  const ha = poisson(la / 2);
  const markets: Priced["markets"] = new Map();
  const put = (
    m: Market,
    pick: string,
    p: number,
    playerName: string | null = null,
    side: "home" | "away" | null = null,
  ) => {
    let map = markets.get(m);
    if (!map) markets.set(m, (map = new Map()));
    map.set(pick, { odds: price(p, boost), playerName, side });
  };

  // Skor dağılımı
  const res = { "1": 0, X: 0, "2": 0 } as Record<string, number>;
  const range = { "0-1": 0, "2-3": 0, "4-5": 0, "6+": 0 } as Record<string, number>;
  let over = 0;
  let btts = 0;
  let other = 1;
  for (let h = 0; h <= MAX_GOALS; h++) {
    for (let a = 0; a <= MAX_GOALS; a++) {
      const p = ph[h]! * pa[a]!;
      res[h > a ? "1" : h < a ? "2" : "X"]! += p;
      const t = h + a;
      range[t <= 1 ? "0-1" : t <= 3 ? "2-3" : t <= 5 ? "4-5" : "6+"]! += p;
      if (t > 2.5) over += p;
      if (h > 0 && a > 0) btts += p;
      if (h <= 4 && a <= 4) {
        put("correctScore", `${h}-${a}`, p);
        other -= p;
      }
    }
  }
  put("correctScore", "other", other);
  for (const k of ["1", "X", "2"]) put("result", k, res[k]!);
  put("doubleChance", "1X", res["1"]! + res.X!);
  put("doubleChance", "12", res["1"]! + res["2"]!);
  put("doubleChance", "X2", res.X! + res["2"]!);
  put("totalGoals", "over", over);
  put("totalGoals", "under", 1 - over);
  put("btts", "yes", btts);
  put("btts", "no", 1 - btts);
  for (const k of Object.keys(range)) put("goalRange", k, range[k]!);

  // İlk yarı ve İY/MS: iki yarı bağımsız.
  const r = (h: number, a: number) => (h > a ? "1" : h < a ? "2" : "X");
  const ht = { "1": 0, X: 0, "2": 0 } as Record<string, number>;
  const htft = new Map<string, number>();
  for (let h1 = 0; h1 <= 6; h1++) {
    for (let a1 = 0; a1 <= 6; a1++) {
      const p1 = hh[h1]! * ha[a1]!;
      ht[r(h1, a1)]! += p1;
      for (let h2 = 0; h2 <= 6; h2++) {
        for (let a2 = 0; a2 <= 6; a2++) {
          const key = `${r(h1, a1)}/${r(h1 + h2, a1 + a2)}`;
          htft.set(key, (htft.get(key) ?? 0) + p1 * hh[h2]! * ha[a2]!);
        }
      }
    }
  }
  for (const k of ["1", "X", "2"]) put("halfTime", k, ht[k]!);
  for (const k of marketPicks("htft")!) put("htft", k, htft.get(k) ?? 0);

  // İlk gol dakikası
  const total = lh + la;
  const bands: [number, number][] = [
    [0, 15],
    [15, 30],
    [30, 45],
    [45, 60],
    [60, 75],
    [75, 90],
  ];
  FIRST_GOAL_TIMES.forEach((k, i) => {
    const b = bands[i];
    put(
      "firstGoalTime",
      k,
      b ? Math.exp((-total * b[0]) / 90) - Math.exp((-total * b[1]) / 90) : Math.exp(-total),
    );
  });
  put("lateGoal", "yes", 1 - Math.exp((-total * 12) / 90));
  put("lateGoal", "no", Math.exp((-total * 12) / 90));
  for (const [m, p] of Object.entries(FLAT_YES) as [Market, number][]) {
    const [yes, no] = m === "corners" || m === "yellowCards" ? ["over", "under"] : ["yes", "no"];
    put(m, yes, p);
    put(m, no, 1 - p);
  }

  // Oyuncu pazarları
  for (const [side, eleven, lambda] of [
    ["home", home, lh],
    ["away", away, la],
  ] as const) {
    const w = eleven.map(
      (p) => (SCORE_SHARE[p.position] ?? 0) * (p.attributes.technical.shooting / 12),
    );
    const sum = w.reduce((a, b) => a + b, 0) || 1;
    eleven.forEach((p, i) => {
      const name = `${p.firstName} ${p.lastName}`;
      const share = w[i]! / sum;
      if (share > 0) {
        put("anytimeScorer", p.id, 1 - Math.exp(-lambda * share), name, side);
        put("firstScorer", p.id, ((lambda * share) / total) * (1 - Math.exp(-total)), name, side);
      }
      const potm = (POTM_SHARE[p.position] ?? 1) * (lambda / total + 0.5);
      put("playerOfMatch", p.id, potm / 22 / 1.2, name, side);
    });
  }
  put("firstScorer", "none", Math.exp(-total));
  return { fixture: f, markets };
}

// --- Durum ---

interface StoredCoupon {
  id: string;
  userId: string;
  placedAt: string;
  stake: number;
  selections: Omit<CouponSelection, "status">[];
}
const coupons: StoredCoupon[] = [];
/** Kara market alışverişleri (cüzdandan düşer). */
const purchases: { userId: string; itemId: string; amount: number; at: string }[] = [];
/**
 * Misafirlerin favori geçmişi: `from` anından itibaren geçerli takım. Ödül, maçın taktik kilidi
 * anındaki (maça 60 dakika kala) favoriye göre verilir (GAME_DESIGN › Misafir).
 */
const favorites = new Map<string, { clubId: string; from: number }[]>();
export const FAVORITE_LOCK_MS = 60 * 60 * 1000;
export function setFavorite(userId: string, clubId: string, now = Date.now()) {
  favorites.set(userId, [...(favorites.get(userId) ?? []), { clubId, from: now }]);
}
function favoriteAt(userId: string, at: number): string | null {
  let out: string | null = null;
  for (const h of favorites.get(userId) ?? []) if (h.from <= at) out = h.clubId;
  return out;
}

export const resetBetting = () => {
  coupons.length = 0;
  purchases.length = 0;
  favorites.clear();
  // Mock misafir sezonun başından beri aynı takımı tutuyor.
  favorites.set("user-guest", [{ clubId: "club-3", from: 0 }]);
};
export function recordPurchase(userId: string, itemId: string, amount: number, now: number) {
  purchases.push({ userId, itemId, amount, at: new Date(now).toISOString() });
}

const START_AT = Date.UTC(2026, 0, 1);

/** Bültendeki maçlar: oynanmamış ilk hafta (SAHTE saatlerle; Halit kararı, 2026-12-06). */
function openFixtures(fixtures: Fixture[], rules: BettingRules, now: number) {
  const rounds = [
    ...new Set(
      fixtures
        .filter((f) => f.status === "scheduled" && (f.competition ?? "league") === "league")
        .map((f) => f.round),
    ),
  ]
    // Gerçekte bir haftanın maçları birlikte başlar; mock'ta yalnızca kendi maçımız canlı
    // olabildiği için içinde başlamış maç olan hafta bültene girmez.
    .filter((r) =>
      fixtures.every(
        (f) =>
          f.round !== r || (f.competition ?? "league") !== "league" || f.status === "scheduled",
      ),
    )
    .sort((a, b) => a - b)
    .slice(0, 1);
  return fixtures
    .filter(
      (f) =>
        f.status === "scheduled" &&
        rounds.includes(f.round) &&
        (f.competition ?? "league") === "league",
    )
    .map((f) => {
      const at = now + 2 * HOUR;
      return { f, scheduledAt: at, closesAt: at - rules.closeMinutes * 60_000 };
    });
}

/** Ödül için taraf: menajerde kendi kulübü, misafirde kilit anındaki favorisi. */
function rewardSide(user: User, f: Fixture): "home" | "away" | null {
  if (user.role !== "guest") return sideOf(user, f);
  const fav = favoriteAt(user.id, Date.parse(f.scheduledAt) - FAVORITE_LOCK_MS);
  return fav === f.homeClubId ? "home" : fav === f.awayClubId ? "away" : null;
}

function sideOf(user: User, f: Fixture): "home" | "away" | null {
  if (user.clubId === f.homeClubId) return "home";
  if (user.clubId === f.awayClubId) return "away";
  return null;
}

export function bettingBoard(
  fixtures: Fixture[],
  user: User,
  rules: BettingRules,
  now = Date.now(),
): BettingBoard {
  return {
    rules,
    fixtures: openFixtures(fixtures, rules, now).map(
      ({ f, scheduledAt, closesAt }): FixtureOdds => {
        const priced = priceFixture(f, rules.oddsBoost);
        const side = sideOf(user, f);
        const markets: MarketOdds[] = [...priced.markets.entries()].map(([market, opts]) => ({
          market,
          options: [...opts.entries()].map(([pick, o]) => ({
            pick,
            playerName: o.playerName,
            odds: o.odds,
            restricted: side !== null && !ownMatchAllowed(market, pick, side, o.side === side),
          })),
        }));
        return {
          fixtureId: f.id,
          homeClubId: f.homeClubId,
          awayClubId: f.awayClubId,
          scheduledAt: new Date(scheduledAt).toISOString(),
          closesAt: new Date(closesAt).toISOString(),
          ownMatch: side !== null,
          markets,
        };
      },
    ),
  };
}

function selectionStatus(
  s: StoredCoupon["selections"][number],
  fixtures: Fixture[],
): CouponSelection["status"] {
  const f = fixtures.find((x) => x.id === s.fixtureId);
  if (!f || f.status === "postponed" || f.status === "cancelled") return "void";
  if (f.status !== "played") return "pending";
  const r = quickResult(f);
  return selectionWins(s.market, s.pick, matchOutcome(r.events, r.stats, r.playerOfTheMatchId))
    ? "won"
    : "lost";
}

function toCoupon(c: StoredCoupon, fixtures: Fixture[]): Coupon {
  const selections = c.selections.map((s) => ({ ...s, status: selectionStatus(s, fixtures) }));
  const r = couponPayout(c.stake, selections);
  return {
    id: c.id,
    placedAt: c.placedAt,
    stake: c.stake,
    selections,
    status: r.status,
    guaranteedPayout: r.guaranteed,
    maxPayout: r.max,
    payout: r.payout,
  };
}

export function listCoupons(fixtures: Fixture[], user: User): Coupon[] {
  return coupons
    .filter((c) => c.userId === user.id)
    .map((c) => toCoupon(c, fixtures))
    .reverse();
}

/** Cüzdana hareket ekleyen başka mock'lar (canlı iddia). */
export const walletSources: ((fixtures: Fixture[], user: User) => WalletTx[])[] = [];

export function wallet(fixtures: Fixture[], user: User, rules: BettingRules): Wallet {
  const txs: WalletTx[] = [
    {
      id: "tx-start",
      at: new Date(START_AT).toISOString(),
      kind: "start",
      amount: rules.startBalance,
      refId: null,
    },
  ];
  for (const f of fixtures) {
    const side = rewardSide(user, f);
    if (!side || f.status !== "played") continue;
    const s = quickResult(f).score;
    const mine = s[side];
    const theirs = s[side === "home" ? "away" : "home"];
    if (mine > theirs)
      txs.push({
        id: `tx-${f.id}`,
        at: f.scheduledAt,
        kind: "matchWin",
        amount: rules.winReward,
        refId: f.id,
      });
    else if (mine === theirs)
      txs.push({
        id: `tx-${f.id}`,
        at: f.scheduledAt,
        kind: "matchDraw",
        amount: rules.drawReward,
        refId: f.id,
      });
    else if (rules.lossReward > 0)
      txs.push({
        id: `tx-${f.id}`,
        at: f.scheduledAt,
        kind: "matchLoss",
        amount: rules.lossReward,
        refId: f.id,
      });
  }
  for (const c of coupons.filter((x) => x.userId === user.id)) {
    txs.push({
      id: `tx-${c.id}-stake`,
      at: c.placedAt,
      kind: "stake",
      amount: -c.stake,
      refId: c.id,
    });
    const done = toCoupon(c, fixtures);
    if (done.payout)
      txs.push({
        id: `tx-${c.id}-payout`,
        at: c.placedAt,
        kind: "payout",
        amount: done.payout,
        refId: c.id,
      });
  }
  purchases
    .filter((x) => x.userId === user.id)
    .forEach((x, i) =>
      txs.push({
        id: `tx-buy-${i + 1}`,
        at: x.at,
        kind: "purchase",
        amount: -x.amount,
        refId: x.itemId,
      }),
    );
  for (const source of walletSources) txs.push(...source(fixtures, user));
  const balance = txs.reduce((a, t) => a + t.amount, 0);
  txs.sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id));
  return { balance, transactions: txs.slice(0, 50) };
}

type Fail = { ok: false; status: number; code: string; message: string };

export function placeCoupon(
  fixtures: Fixture[],
  user: User,
  body: PlaceCouponBody,
  rules: BettingRules,
  now = Date.now(),
): { ok: true; coupon: Coupon } | Fail {
  const problem = couponProblem(body, rules);
  if (problem) return { ok: false, status: 400, code: "invalid_coupon", message: problem };
  const open = new Map(openFixtures(fixtures, rules, now).map((x) => [x.f.id, x]));
  const selections: StoredCoupon["selections"] = [];
  for (const p of body.picks) {
    const o = open.get(p.fixtureId);
    if (!o || o.closesAt <= now) {
      return { ok: false, status: 409, code: "betting_closed", message: "Bu maçın kuponu kapandı" };
    }
    const opt = priceFixture(o.f, rules.oddsBoost).markets.get(p.market)?.get(p.pick);
    if (!opt)
      return { ok: false, status: 400, code: "invalid_coupon", message: "Bilinmeyen seçim" };
    const side = sideOf(user, o.f);
    if (side && !ownMatchAllowed(p.market, p.pick, side, opt.side === side)) {
      return {
        ok: false,
        status: 409,
        code: "own_match_restricted",
        message: "Kendi maçında yalnızca kendi takımının lehine oynayabilirsin",
      };
    }
    selections.push({ ...p, odds: opt.odds, playerName: opt.playerName });
  }
  if (wallet(fixtures, user, rules).balance < body.stake) {
    return { ok: false, status: 409, code: "insufficient_balance", message: "Jetonun yetmiyor" };
  }
  const c: StoredCoupon = {
    id: `coupon-${coupons.length + 1}`,
    userId: user.id,
    placedAt: new Date(now).toISOString(),
    stake: body.stake,
    selections,
  };
  coupons.push(c);
  return { ok: true, coupon: toCoupon(c, fixtures) };
}

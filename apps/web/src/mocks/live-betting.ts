import {
  LIVE_MARKETS,
  LIVE_PICKS,
  liveBetWins,
  liveOwnMatchAllowed,
  type Fixture,
  type LiveBet,
  type LiveBetRules,
  type LiveBoard,
  type LiveFixtureOdds,
  type LiveMarket,
  type PlaceLiveBetBody,
  type User,
  type WalletTx,
  expectedRegulationEnd,
  matchClock,
  matchPeriods,
  regulationEvents,
} from "@kagz/shared";
import { getResult } from "./data";
import { teamLambdas, walletSources, wallet } from "./betting";
import { liveNow } from "./live";
import type { BettingRules } from "@kagz/shared";

/**
 * Mock canlı iddia (gerçekte sunucu, Faz 8 [B]). Oran, ekrandaki andan
 * önden gönderilen süre (`liveLookaheadSeconds`, hıza göre) sonraki skora ve kalan süreye göre (Poisson) hesaplanır;
 * istemcinin önden aldığı olaylar fiyata zaten girmiştir. Oran dakika içinde sabit kalır.
 */

const FULL = 90 * 60;
const MAX_GOALS = 8;

interface Stored {
  id: string;
  userId: string;
  fixtureId: string;
  market: LiveMarket;
  pick: string;
  odds: number;
  stake: number;
  placedAt: string;
  minute: number;
  scoreAtBet: { home: number; away: number };
  /** Fiyatın dayandığı maç saniyesi (lookahead dahil). */
  afterSeconds: number;
}
const bets: Stored[] = [];
export const resetLiveBetting = () => {
  bets.length = 0;
};

function poisson(lambda: number): number[] {
  const out: number[] = [];
  let p = Math.exp(-lambda);
  for (let k = 0; k <= MAX_GOALS; k++) {
    out.push(p);
    p = (p * lambda) / (k + 1);
  }
  return out;
}

const sideOf = (user: User, f: Fixture) =>
  user.clubId === f.homeClubId ? "home" : user.clubId === f.awayClubId ? "away" : null;

/** Şu anki fiyatlama: dakika, oranın skoru ve seçeneklerin olasılığı. */
function pricing(f: Fixture, now: number) {
  const { phase, matchSeconds, lookahead } = liveNow(f.id, now);
  const events = getResult(f).events;
  // Ekrandaki saat (sunucuyla aynı): yalnızca şimdiye kadar açılan olaylarla.
  const clock = matchClock(matchSeconds, matchPeriods(events.filter((e) => e.t <= matchSeconds)));
  const minute = clock.minute;
  // Dakika başına sabit oran: fiyat anı = dakikanın başı + lookahead; en geç normal sürenin
  // beklenen bitişi (duyurulmamış eklenen süre ortalamayla).
  const ahead = Math.floor(matchSeconds / 60) * 60 + 60 + lookahead;
  const end = expectedRegulationEnd(events, ahead);
  const at = Math.min(end, ahead);
  const allGoals = regulationEvents(events).filter((e) => e.type === "goal");
  const count = (upTo: number) => {
    const g = allGoals.filter((e) => e.t <= upTo);
    return {
      home: g.filter((e) => e.side === "home").length,
      away: g.filter((e) => e.side === "away").length,
    };
  };
  // Fiyatın skoru ileri anınki; gösterilen skor ise ekrandaki anınki (gol önceden söylenmez).
  const score = count(at);
  const shown = count(matchSeconds);
  const { lh, la } = teamLambdas(f);
  const rem = Math.max(0, (end - at) / FULL);
  const rh = lh * rem;
  const ra = la * rem;
  const ph = poisson(rh);
  const pa = poisson(ra);
  const p: Record<string, number> = { "1": 0, X: 0, "2": 0, over: 0, under: 0 };
  for (let i = 0; i <= MAX_GOALS; i++) {
    for (let j = 0; j <= MAX_GOALS; j++) {
      const q = ph[i]! * pa[j]!;
      const h = score.home + i;
      const a = score.away + j;
      p[h > a ? "1" : h < a ? "2" : "X"]! += q;
      p[h + a > 2.5 ? "over" : "under"]! += q;
    }
  }
  const none = Math.exp(-(rh + ra));
  const share = rh + ra > 0 ? rh / (rh + ra) : 0.5;
  const prob: Record<LiveMarket, Record<string, number>> = {
    result: { "1": p["1"]!, X: p.X!, "2": p["2"]! },
    nextGoal: { home: share * (1 - none), away: (1 - share) * (1 - none), none },
    totalGoals: { under: p.under!, over: p.over! },
  };
  return { phase, minute, clockSeconds: clock.seconds, at, shown, prob };
}

const price = (p: number, rules: LiveBetRules, boost: number) =>
  Math.max(1.01, Math.round((1 / p) * (1 + boost) * rules.oddsFactor * 100) / 100);

function fixtureOdds(
  f: Fixture,
  user: User,
  rules: LiveBetRules,
  boost: number,
  now: number,
): LiveFixtureOdds {
  const pr = pricing(f, now);
  const side = sideOf(user, f);
  const markets = LIVE_MARKETS.map((market) => ({
    market,
    options: LIVE_PICKS[market]
      .filter((pick) => {
        const q = pr.prob[market][pick] ?? 0;
        return q > 0.01 && q < 0.99; // sonucu belli olan seçenek listelenmez
      })
      .map((pick) => ({
        pick,
        odds: price(pr.prob[market][pick]!, rules, boost),
        restricted: side !== null && !liveOwnMatchAllowed(market, pick, side),
      })),
  })).filter((m) => m.options.length >= 2);
  return {
    fixtureId: f.id,
    homeClubId: f.homeClubId,
    awayClubId: f.awayClubId,
    minute: pr.minute,
    score: pr.shown,
    open: pr.phase === "live" && pr.clockSeconds < rules.closeMinute * 60,
    ownMatch: side !== null,
    markets,
  };
}

export function liveBoard(
  fixtures: Fixture[],
  user: User,
  rules: LiveBetRules,
  boost: number,
  now = Date.now(),
): LiveBoard {
  return {
    rules,
    fixtures: fixtures
      .filter((f) => f.status === "live")
      .map((f) => fixtureOdds(f, user, rules, boost, now)),
  };
}

function settle(b: Stored, fixtures: Fixture[], now: number): LiveBet {
  const f = fixtures.find((x) => x.id === b.fixtureId);
  let status: LiveBet["status"] = "open";
  if (!f || f.status === "postponed" || f.status === "cancelled") status = "void";
  else {
    const live = liveNow(f.id, now);
    const nowSeconds =
      f.status === "played" || live.phase === "finished" ? Infinity : live.matchSeconds;
    const won = liveBetWins(b.market, b.pick, getResult(f).events, b.afterSeconds, nowSeconds);
    if (won !== null) status = won ? "won" : "lost";
  }
  const { userId: _u, afterSeconds: _a, ...rest } = b;
  return {
    ...rest,
    status,
    payout:
      status === "won"
        ? Math.round(b.stake * b.odds)
        : status === "void"
          ? b.stake
          : status === "lost"
            ? 0
            : null,
  };
}

export function listLiveBets(fixtures: Fixture[], user: User, now = Date.now()): LiveBet[] {
  return bets
    .filter((b) => b.userId === user.id)
    .map((b) => settle(b, fixtures, now))
    .reverse();
}

// Canlı bahislerin jetonu cüzdana girer.
walletSources.push((fixtures, user) => {
  const txs: WalletTx[] = [];
  for (const b of bets.filter((x) => x.userId === user.id)) {
    txs.push({
      id: `tx-${b.id}-stake`,
      at: b.placedAt,
      kind: "stake",
      amount: -b.stake,
      refId: b.id,
    });
    const s = settle(b, fixtures, Date.now());
    if (s.payout) {
      txs.push({
        id: `tx-${b.id}-payout`,
        at: b.placedAt,
        kind: "payout",
        amount: s.payout,
        refId: b.id,
      });
    }
  }
  return txs;
});

type Fail = { ok: false; status: number; code: string; message: string };

export function placeLiveBet(
  fixtures: Fixture[],
  user: User,
  body: PlaceLiveBetBody,
  rules: LiveBetRules,
  betting: BettingRules,
  now = Date.now(),
): { ok: true; bet: LiveBet } | Fail {
  const f = fixtures.find((x) => x.id === body.fixtureId && x.status === "live");
  if (!f) return { ok: false, status: 409, code: "betting_closed", message: "Bu maç canlı değil" };
  if (body.stake < rules.minStake || body.stake > rules.maxStake) {
    return {
      ok: false,
      status: 400,
      code: "invalid_bet",
      message: `Yatırılan jeton ${rules.minStake}–${rules.maxStake} olmalı`,
    };
  }
  const odds = fixtureOdds(f, user, rules, betting.oddsBoost, now);
  if (!odds.open) {
    return { ok: false, status: 409, code: "betting_closed", message: "Canlı iddia kapandı" };
  }
  const opt = odds.markets
    .find((m) => m.market === body.market)
    ?.options.find((o) => o.pick === body.pick);
  if (!opt) return { ok: false, status: 400, code: "invalid_bet", message: "Bu seçenek artık yok" };
  if (opt.restricted) {
    return {
      ok: false,
      status: 409,
      code: "own_match_restricted",
      message: "Kendi maçında yalnızca kendi takımının lehine oynayabilirsin",
    };
  }
  // Oran düştüyse bahis alınmaz; aynı ya da yüksekse güncel oranla alınır.
  if (opt.odds < body.odds) {
    return {
      ok: false,
      status: 409,
      code: "odds_changed",
      message: `Oran değişti: ${opt.odds.toFixed(2).replace(".", ",")}`,
    };
  }
  if (wallet(fixtures, user, betting).balance < body.stake) {
    return { ok: false, status: 409, code: "insufficient_balance", message: "Jetonun yetmiyor" };
  }
  const pr = pricing(f, now);
  const b: Stored = {
    id: `live-bet-${bets.length + 1}`,
    userId: user.id,
    fixtureId: f.id,
    market: body.market,
    pick: body.pick,
    odds: opt.odds,
    stake: body.stake,
    placedAt: new Date(now).toISOString(),
    minute: pr.minute,
    scoreAtBet: pr.shown,
    afterSeconds: pr.at,
  };
  bets.push(b);
  return { ok: true, bet: settle(b, fixtures, now) };
}

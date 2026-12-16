import {
  liveLookaheadSeconds,
  liveRevealedSeconds,
  liveSpeedAt,
  LIVE_MARKETS,
  LIVE_PICKS,
  liveBetWins,
  liveMatchTime,
  liveOwnMatchAllowed,
  type LiveBet,
  type LiveBetRules,
  type LiveBoard,
  type LiveFixtureOdds,
  type LiveMarket,
  type MatchEvent,
  type PlaceLiveBetBody,
  type User,
  expectedRegulationEnd,
  matchClock,
  matchPeriods,
  regulationEvents,
} from "@kagz/shared";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { fixtures, matchEvents, matches, players, users } from "../db/schema";
import { liveBets, walletTransactions } from "../db/schema-social";
import { HttpError } from "../http/errors";
import { toMatchEvent } from "../routes/matches";
import { getSetting } from "../settings/service";
import { balanceOf, ensureStart } from "./betting";
import { teamLambdas } from "./odds";
import { official } from "../league/competition";

/**
 * Canlı iddia (GAME_DESIGN › İddia ve kara market › Canlı iddia; sözleşme shared
 * `live-betting.ts`). Maç önceden simüle edilmiştir; saat canlı yayınla aynı fonksiyondan
 * (`liveMatchTime`) hesaplanır. Oran, ekrandaki dakikanın sonundan önden gönderme süresi
 * (`liveLookaheadSeconds`; 1x–5x'te 30 maç saniyesi) sonraki skora ve kalan süreye göre (Poisson)
 * verilir: istemcinin önden aldığı olaylar fiyata zaten girmiştir. Hız düştüyse daha önce önden
 * gönderilmiş an (`liveRevealedSeconds`) esas alınır. Oran dakika içinde sabittir. Bahisler maç
 * bitince `settleLiveBets` ile sonuçlanır (o zamana kadar "açık"; sonuç erken açılmaz).
 *
 * Dakika ve kapanış ekrandaki maç saatine göredir (ikinci yarıda ilk yarının eklenen süresi
 * düşülür). Kalan süre normal sürenin beklenen bitişine göredir: duyurulmuş eklenen süre bilinir,
 * duyurulmamışı ortalamayla tahmin edilir (`expectedRegulationEnd`). Kupa uzatması sayılmaz.
 */

const FULL = 90 * 60;
const MAX_GOALS = 8;

export async function liveBetRules(db: Db): Promise<LiveBetRules> {
  return {
    oddsFactor: await getSetting(db, "betting.liveOddsFactor"),
    closeMinute: await getSetting(db, "betting.liveCloseMinute"),
    minStake: await getSetting(db, "betting.minStake"),
    maxStake: await getSetting(db, "betting.maxStake"),
  };
}

function poisson(lambda: number): number[] {
  const out: number[] = [];
  let p = Math.exp(-lambda);
  for (let k = 0; k <= MAX_GOALS; k++) {
    out.push(p);
    p = (p * lambda) / (k + 1);
  }
  return out;
}

export const livePrice = (p: number, factor: number, boost: number) =>
  Math.max(1.01, Math.round((1 / p) * (1 + boost) * factor * 100) / 100);

type Score = { home: number; away: number };

/** Normal süre golleri (kupa uzatmasındakiler sayılmaz). */
const normalGoals = (events: readonly MatchEvent[]) =>
  regulationEvents(events).filter((e) => e.type === "goal");

const scoreAt = (goals: readonly MatchEvent[], t: number): Score => {
  const g = goals.filter((e) => e.t <= t);
  return {
    home: g.filter((e) => e.side === "home").length,
    away: g.filter((e) => e.side === "away").length,
  };
};

/**
 * Seçeneklerin olasılığı: fiyat anındaki skor + kalan sürede iki takımın Poisson golleri.
 * Saf fonksiyon (test edilir).
 */
export function liveProbabilities(
  score: Score,
  at: number,
  lambdas: { lh: number; la: number },
  /** Normal sürenin (beklenen) bitişi, geçen süre (saniye). */
  end = FULL,
): Record<LiveMarket, Record<string, number>> {
  const rem = Math.max(0, (end - at) / FULL);
  const rh = lambdas.lh * rem;
  const ra = lambdas.la * rem;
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
  return {
    result: { "1": p["1"]!, X: p.X!, "2": p["2"]! },
    nextGoal: { home: share * (1 - none), away: (1 - share) * (1 - none), none },
    totalGoals: { under: p.under!, over: p.over! },
  };
}

interface LiveFixture {
  id: string;
  homeClubId: string;
  awayClubId: string;
  startedAt: Date;
  speedChanges: (typeof matches.$inferSelect)["liveSpeedChanges"];
  lineups: (typeof matches.$inferSelect)["lineups"];
}

async function liveFixtures(db: Db, fixtureId?: string): Promise<LiveFixture[]> {
  const rows = await db
    .select({
      id: fixtures.id,
      homeClubId: fixtures.homeClubId,
      awayClubId: fixtures.awayClubId,
      scheduledAt: fixtures.scheduledAt,
      liveStartedAt: matches.liveStartedAt,
      speedChanges: matches.liveSpeedChanges,
      lineups: matches.lineups,
    })
    .from(fixtures)
    .innerJoin(matches, eq(matches.fixtureId, fixtures.id))
    .where(
      and(
        eq(fixtures.status, "live"),
        official(),
        fixtureId ? eq(fixtures.id, fixtureId) : undefined,
      ),
    )
    .orderBy(asc(fixtures.scheduledAt), asc(fixtures.id))
    .limit(20);
  return rows.map((r) => ({ ...r, startedAt: r.liveStartedAt ?? r.scheduledAt }));
}

async function eventsOf(db: Db, fixtureId: string): Promise<MatchEvent[]> {
  const rows = await db
    .select()
    .from(matchEvents)
    .where(eq(matchEvents.fixtureId, fixtureId))
    .orderBy(asc(matchEvents.seq));
  return rows.map(toMatchEvent);
}

/** Takım gücü: maçta oynayan ilk 11'in mevcut yeteneği. */
async function lambdasOf(db: Db, f: LiveFixture) {
  const ids = [...f.lineups.home, ...f.lineups.away].map((l) => l.playerId);
  const rows = ids.length
    ? await db
        .select({ id: players.id, currentAbility: players.currentAbility })
        .from(players)
        .where(inArray(players.id, ids))
    : [];
  const ability = new Map(rows.map((r) => [r.id, r.currentAbility]));
  const side = (list: { playerId: string }[]) =>
    list.map((l) => ({ currentAbility: ability.get(l.playerId) ?? 50 }));
  return teamLambdas(side(f.lineups.home), side(f.lineups.away));
}

interface Pricing {
  open: boolean;
  minute: number;
  /** Fiyatın dayandığı maç saniyesi. */
  at: number;
  /** Ekrandaki skor (önden bilinen gol söylenmez). */
  shown: Score;
  prob: Record<LiveMarket, Record<string, number>>;
}

async function pricing(db: Db, f: LiveFixture, rules: LiveBetRules, now: Date): Promise<Pricing> {
  const events = await eventsOf(db, f.id);
  const goals = normalGoals(events);
  const clock = { speedChanges: f.speedChanges, endMatchSeconds: events.at(-1)?.t ?? 0 };
  const realMs = now.getTime() - f.startedAt.getTime();
  const goalTimes = events.filter((e) => e.type === "goal").map((e) => e.t);
  const time = liveMatchTime(clock, realMs, goalTimes);
  const elapsedMinute = Math.floor(time.matchSeconds / 60);
  // Ekrandaki saat: yalnızca şimdiye kadar açılan olaylarla (eklenen süre önceden söylenmez).
  const shownClock = matchClock(
    time.matchSeconds,
    matchPeriods(events.filter((e) => e.t <= time.matchSeconds)),
  );
  // Dakika boyunca sabit oran: fiyat anı = dakikanın sonu + lookahead (hızlı yayında daha uzun).
  const ahead = Math.max(
    elapsedMinute * 60 + 60 + liveLookaheadSeconds(liveSpeedAt(f.speedChanges, realMs)),
    // Hız düştüyse daha önce önden gönderilmiş an (tam saniyeye yukarı yuvarlanır).
    Math.ceil(liveRevealedSeconds(clock, realMs, goalTimes)),
  );
  const end = expectedRegulationEnd(events, ahead);
  const at = Math.min(end, ahead);
  const started = now >= f.startedAt;
  return {
    open: started && !time.finished && shownClock.seconds < rules.closeMinute * 60,
    minute: shownClock.minute,
    at,
    shown: scoreAt(goals, time.matchSeconds),
    prob: liveProbabilities(scoreAt(goals, at), at, await lambdasOf(db, f), end),
  };
}

const sideOf = (user: User, f: LiveFixture) =>
  user.clubId === f.homeClubId ? "home" : user.clubId === f.awayClubId ? "away" : null;

function toOdds(
  f: LiveFixture,
  pr: Pricing,
  user: User,
  rules: LiveBetRules,
  boost: number,
): LiveFixtureOdds {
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
        odds: livePrice(pr.prob[market][pick]!, rules.oddsFactor, boost),
        restricted: side !== null && !liveOwnMatchAllowed(market, pick, side),
      })),
  })).filter((m) => m.options.length >= 2);
  return {
    fixtureId: f.id,
    homeClubId: f.homeClubId,
    awayClubId: f.awayClubId,
    minute: pr.minute,
    score: pr.shown,
    open: pr.open,
    ownMatch: side !== null,
    markets,
  };
}

export async function liveBoard(db: Db, user: User, now: Date): Promise<LiveBoard> {
  const rules = await liveBetRules(db);
  const boost = await getSetting(db, "betting.oddsBoost");
  const out: LiveFixtureOdds[] = [];
  for (const f of await liveFixtures(db)) {
    out.push(toOdds(f, await pricing(db, f, rules, now), user, rules, boost));
  }
  return { rules, fixtures: out };
}

function toLiveBet(r: typeof liveBets.$inferSelect): LiveBet {
  return {
    id: r.id,
    fixtureId: r.fixtureId,
    market: r.market,
    pick: r.pick,
    odds: r.odds,
    stake: r.stake,
    placedAt: r.placedAt.toISOString(),
    minute: r.minute,
    scoreAtBet: { home: r.scoreHome, away: r.scoreAway },
    status: r.status,
    payout: r.payout,
  };
}

export async function listLiveBets(db: Db, user: User): Promise<LiveBet[]> {
  const rows = await db
    .select()
    .from(liveBets)
    .where(eq(liveBets.userId, user.id))
    .orderBy(desc(liveBets.placedAt), desc(liveBets.id))
    .limit(100);
  return rows.map(toLiveBet);
}

const closed = (message: string) => new HttpError(409, "betting_closed", message);
const fmt = (odds: number) => odds.toFixed(2).replace(".", ",");

export async function placeLiveBet(
  db: Db,
  user: User,
  body: PlaceLiveBetBody,
  now: Date,
): Promise<LiveBet> {
  const rules = await liveBetRules(db);
  if (body.stake < rules.minStake || body.stake > rules.maxStake) {
    throw new HttpError(
      400,
      "invalid_bet",
      `Yatırılan jeton ${rules.minStake}–${rules.maxStake} olmalı`,
    );
  }
  if (!LIVE_PICKS[body.market].includes(body.pick)) {
    throw new HttpError(400, "invalid_bet", "Bilinmeyen seçim");
  }
  const [f] = /^[0-9a-f-]{36}$/i.test(body.fixtureId) ? await liveFixtures(db, body.fixtureId) : [];
  if (!f) throw closed("Bu maç canlı değil");
  const boost = await getSetting(db, "betting.oddsBoost");
  const pr = await pricing(db, f, rules, now);
  if (!pr.open) throw closed("Canlı iddia kapandı");
  const opt = toOdds(f, pr, user, rules, boost)
    .markets.find((m) => m.market === body.market)
    ?.options.find((o) => o.pick === body.pick);
  if (!opt) throw new HttpError(400, "invalid_bet", "Bu seçenek artık yok");
  if (opt.restricted) {
    throw new HttpError(
      409,
      "own_match_restricted",
      "Kendi maçında yalnızca kendi takımının lehine oynayabilirsin",
    );
  }
  // Oran düştüyse bahis alınmaz; aynı ya da yüksekse güncel oranla alınır.
  if (opt.odds < body.odds) {
    throw new HttpError(409, "odds_changed", `Oran değişti: ${fmt(opt.odds)}`);
  }
  const startBalance = await getSetting(db, "betting.startBalance");

  return db.transaction(async (tx) => {
    // Aynı kullanıcının iki bahsi aynı anda bakiyeyi aşmasın.
    await tx.execute(sql`select 1 from ${users} where ${users.id} = ${user.id} for update`);
    await ensureStart(tx, user.id, startBalance, now);
    if ((await balanceOf(tx, user.id)) < body.stake) {
      throw new HttpError(409, "insufficient_balance", "Jetonun yetmiyor");
    }
    const [row] = await tx
      .insert(liveBets)
      .values({
        userId: user.id,
        fixtureId: f.id,
        market: body.market,
        pick: body.pick,
        odds: opt.odds,
        stake: body.stake,
        placedAt: now,
        minute: pr.minute,
        scoreHome: pr.shown.home,
        scoreAway: pr.shown.away,
        afterSeconds: pr.at,
      })
      .returning();
    await tx.insert(walletTransactions).values({
      userId: user.id,
      kind: "stake",
      amount: -body.stake,
      refId: row!.id,
      dedupeKey: `livestake:${row!.id}`,
      at: now,
    });
    return toLiveBet(row!);
  });
}

/**
 * Biten (oynanmış) maçların açık canlı bahisleri sonuçlanır; ertelenen ve iptal edilen maçınki
 * iade edilir.
 * Her bahis bir kez işlenir (`status = open` koşulu ve tekil `dedupeKey`). `settleBetting` çağırır.
 */
export async function settleLiveBets(db: Db, now: Date): Promise<number> {
  const open = await db
    .select({ bet: liveBets, fixtureStatus: fixtures.status })
    .from(liveBets)
    .innerJoin(fixtures, eq(fixtures.id, liveBets.fixtureId))
    .where(
      and(
        eq(liveBets.status, "open"),
        inArray(fixtures.status, ["played", "postponed", "cancelled"]),
      ),
    );
  const events = new Map<string, MatchEvent[]>();
  let count = 0;
  for (const { bet, fixtureStatus } of open) {
    let status: LiveBet["status"] = "void";
    if (fixtureStatus === "played") {
      let list = events.get(bet.fixtureId);
      if (!list) events.set(bet.fixtureId, (list = await eventsOf(db, bet.fixtureId)));
      const won = liveBetWins(bet.market, bet.pick, list, bet.afterSeconds, Infinity);
      status = won ? "won" : "lost";
    }
    const payout =
      status === "won" ? Math.round(bet.stake * bet.odds) : status === "void" ? bet.stake : 0;
    const done = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(liveBets)
        .set({ status, payout, settledAt: now })
        .where(and(eq(liveBets.id, bet.id), eq(liveBets.status, "open")))
        .returning({ id: liveBets.id });
      if (!row) return false;
      if (payout > 0) {
        await tx
          .insert(walletTransactions)
          .values({
            userId: bet.userId,
            kind: "payout",
            amount: payout,
            refId: bet.id,
            dedupeKey: `livepayout:${bet.id}`,
            at: now,
          })
          .onConflictDoNothing();
      }
      return true;
    });
    if (done) count++;
  }
  return count;
}

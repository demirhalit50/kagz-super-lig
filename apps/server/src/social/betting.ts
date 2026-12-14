import { autoPickTactic } from "@kagz/engine";
import {
  couponPayout,
  couponProblem,
  matchOutcome,
  ownMatchAllowed,
  selectionWins,
  type BettingBoard,
  type BettingRules,
  type Coupon,
  type CouponSelection,
  type FixtureOdds,
  type MatchEvent,
  type PlaceCouponBody,
  type User,
  type Wallet,
  type WalletTx,
} from "@kagz/shared";
import { and, asc, desc, eq, gt, inArray, notInArray, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { clubs, fixtures, matchEvents, matches, players, users } from "../db/schema";
import {
  bettingSettledFixtures,
  coupons,
  matchFixingBetCancels,
  walletTransactions,
  type StoredSelection,
} from "../db/schema-social";
import { injuredAt } from "../domain/discipline";
import { HttpError } from "../http/errors";
import { usersFavoring } from "../league/favorites";
import { getSetting } from "../settings/service";
import { settleLiveBets } from "./live-betting";
import { priceFixture, type OddsPlayer, type PricedMarkets } from "./odds";
import { official } from "../league/competition";

/**
 * Jeton cüzdanı ve maç öncesi iddia (GAME_DESIGN › İddia ve kara market; sözleşme shared
 * `betting.ts`). Değerlendirme shared'daki `matchOutcome` + `selectionWins` + `couponPayout` ile:
 * web'deki hesapla aynı.
 * - Jeton kişisel hesaptır; kulüp kasasından ayrıdır. Satın alınamaz, kulüp bütçesine aktarılamaz.
 * - Başlangıç jetonu ilk erişimde yazılır. Maç ödülü kulübün sahibine, misafirde maçın taktik
 *   kilidi anındaki favorisine göre verilir.
 * - Kupon oynanınca jeton düşer ve oran sabitlenir; kazanç maç işlenince yatar.
 */

/** Bültende yalnızca sıradaki hafta (Halit kararı, 2026-12-06; önce iki haftaydı). */
const WINDOW_ROUNDS = 1;

export async function bettingRules(db: Db): Promise<BettingRules> {
  return {
    winReward: await getSetting(db, "betting.winReward"),
    drawReward: await getSetting(db, "betting.drawReward"),
    lossReward: await getSetting(db, "betting.lossReward"),
    startBalance: await getSetting(db, "betting.startBalance"),
    minStake: await getSetting(db, "betting.minStake"),
    maxStake: await getSetting(db, "betting.maxStake"),
    minBankos: await getSetting(db, "betting.minBankos"),
    maxBankos: await getSetting(db, "betting.maxBankos"),
    maxExtras: await getSetting(db, "betting.maxExtras"),
    closeMinutes: await getSetting(db, "betting.closeMinutes"),
    oddsBoost: await getSetting(db, "betting.oddsBoost"),
  };
}

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Başlangıç jetonu (bir kez). */
export async function ensureStart(db: Db | Tx, userId: string, startBalance: number, at: Date) {
  await db
    .insert(walletTransactions)
    .values({
      userId,
      kind: "start",
      amount: startBalance,
      refId: null,
      dedupeKey: `start:${userId}`,
      at,
    })
    .onConflictDoNothing();
}

export async function balanceOf(db: Db | Tx, userId: string): Promise<number> {
  const [row] = await db
    .select({ sum: sql<string | null>`sum(${walletTransactions.amount})` })
    .from(walletTransactions)
    .where(eq(walletTransactions.userId, userId));
  return Number(row?.sum ?? 0);
}

export async function getWallet(db: Db, user: User, now: Date): Promise<Wallet> {
  await ensureStart(db, user.id, await getSetting(db, "betting.startBalance"), now);
  const rows = await db
    .select()
    .from(walletTransactions)
    .where(eq(walletTransactions.userId, user.id))
    .orderBy(desc(walletTransactions.at), desc(walletTransactions.id))
    .limit(50);
  const transactions: WalletTx[] = rows.map((r) => ({
    id: r.id,
    at: r.at.toISOString(),
    kind: r.kind,
    amount: r.amount,
    refId: r.refId,
  }));
  return { balance: await balanceOf(db, user.id), transactions };
}

// --- Bülten ---

interface OpenFixture {
  id: string;
  round: number;
  homeClubId: string;
  awayClubId: string;
  scheduledAt: Date;
  closesAt: Date;
}

/** Kuponu henüz kapanmamış maçlar: oynanmamış ilk haftanın maçları. */
async function openFixtures(db: Db, rules: BettingRules, now: Date): Promise<OpenFixture[]> {
  const closeMs = rules.closeMinutes * 60_000;
  const rows = await db
    .select({
      id: fixtures.id,
      round: fixtures.round,
      homeClubId: fixtures.homeClubId,
      awayClubId: fixtures.awayClubId,
      scheduledAt: fixtures.scheduledAt,
    })
    .from(fixtures)
    .where(
      and(
        eq(fixtures.status, "scheduled"),
        gt(fixtures.scheduledAt, new Date(now.getTime() + closeMs)),
        official(),
      ),
    )
    .orderBy(asc(fixtures.scheduledAt));
  const rounds = [...new Set(rows.map((r) => r.round))].slice(0, WINDOW_ROUNDS);
  return rows
    .filter((r) => rounds.includes(r.round))
    .map((r) => ({ ...r, closesAt: new Date(r.scheduledAt.getTime() - closeMs) }));
}

/** Kulübün oranlar için ilk 11'i: oynayabilir A takım oyuncularından otomatik dizilim. */
async function elevens(db: Db, clubIds: string[]): Promise<Map<string, OddsPlayer[]>> {
  if (!clubIds.length) return new Map();
  const rows = await db
    .select({
      id: players.id,
      clubId: players.clubId,
      firstName: players.firstName,
      lastName: players.lastName,
      position: players.position,
      currentAbility: players.currentAbility,
      attributes: players.attributes,
      injuredMatches: players.injuredMatches,
      injuredUntil: players.injuredUntil,
      suspendedMatches: players.suspendedMatches,
    })
    .from(players)
    .where(and(inArray(players.clubId, clubIds), eq(players.squad, "first")))
    .orderBy(asc(players.shirtNumber), asc(players.id));
  const out = new Map<string, OddsPlayer[]>();
  const now = new Date();
  for (const clubId of clubIds) {
    const squad = rows.filter(
      (p) => p.clubId === clubId && !injuredAt(p, now) && p.suspendedMatches === 0,
    );
    const byId = new Map(squad.map((p) => [p.id, p]));
    const eleven = autoPickTactic(squad)
      .lineup.map((s) => byId.get(s.playerId))
      .filter((p): p is (typeof squad)[number] => !!p)
      .map((p) => ({
        id: p.id,
        name: `${p.firstName} ${p.lastName}`,
        position: p.position,
        currentAbility: p.currentAbility,
        shooting: p.attributes.technical.shooting,
      }));
    out.set(clubId, eleven);
  }
  return out;
}

async function pricedFixtures(db: Db, list: OpenFixture[], boost: number) {
  const teams = await elevens(db, [...new Set(list.flatMap((f) => [f.homeClubId, f.awayClubId]))]);
  return new Map(
    list.map((f) => [
      f.id,
      priceFixture(teams.get(f.homeClubId) ?? [], teams.get(f.awayClubId) ?? [], boost),
    ]),
  );
}

const sideOf = (user: User, f: { homeClubId: string; awayClubId: string }) =>
  user.clubId === f.homeClubId ? "home" : user.clubId === f.awayClubId ? "away" : null;

export async function bettingBoard(db: Db, user: User, now: Date): Promise<BettingBoard> {
  const rules = await bettingRules(db);
  const list = await openFixtures(db, rules, now);
  const priced = await pricedFixtures(db, list, rules.oddsBoost);
  return {
    rules,
    fixtures: list.map((f): FixtureOdds => {
      const side = sideOf(user, f);
      const markets = priced.get(f.id)!;
      return {
        fixtureId: f.id,
        homeClubId: f.homeClubId,
        awayClubId: f.awayClubId,
        scheduledAt: f.scheduledAt.toISOString(),
        closesAt: f.closesAt.toISOString(),
        ownMatch: side !== null,
        markets: [...markets.entries()].map(([market, opts]) => ({
          market,
          options: [...opts.entries()].map(([pick, o]) => ({
            pick,
            playerName: o.playerName,
            odds: o.odds,
            restricted: side !== null && !ownMatchAllowed(market, pick, side, o.side === side),
          })),
        })),
      };
    }),
  };
}

// --- Kupon ---

function toCoupon(
  row: typeof coupons.$inferSelect,
  statusOf: (s: StoredSelection) => CouponSelection["status"],
): Coupon {
  const selections = row.selections.map((s) => ({ ...s, status: s.status ?? statusOf(s) }));
  const r = couponPayout(row.stake, selections);
  return {
    id: row.id,
    placedAt: row.placedAt.toISOString(),
    stake: row.stake,
    selections,
    status: row.status === "open" ? r.status : row.status,
    guaranteedPayout: r.guaranteed,
    maxPayout: r.max,
    payout: row.status === "open" ? r.payout : row.payout,
  };
}

const closedCode = (message: string) => new HttpError(409, "betting_closed", message);

export async function placeCoupon(
  db: Db,
  user: User,
  body: PlaceCouponBody,
  now: Date,
): Promise<Coupon> {
  const rules = await bettingRules(db);
  const problem = couponProblem(body, rules);
  if (problem) throw new HttpError(400, "invalid_coupon", problem);

  const open = new Map((await openFixtures(db, rules, now)).map((f) => [f.id, f]));
  const picked = body.picks.map((p) => open.get(p.fixtureId));
  if (picked.some((f) => !f)) throw closedCode("Bu maçın kuponu kapandı");
  const priced = await pricedFixtures(db, picked as OpenFixture[], rules.oddsBoost);

  const selections: StoredSelection[] = body.picks.map((p) => {
    const f = open.get(p.fixtureId)!;
    const opt = priced.get(f.id)?.get(p.market)?.get(p.pick);
    if (!opt) throw new HttpError(400, "invalid_coupon", "Bilinmeyen seçim");
    const side = sideOf(user, f);
    if (side && !ownMatchAllowed(p.market, p.pick, side, opt.side === side)) {
      throw new HttpError(
        409,
        "own_match_restricted",
        "Kendi maçında yalnızca kendi takımının lehine oynayabilirsin",
      );
    }
    return { ...p, odds: opt.odds, playerName: opt.playerName };
  });

  return db.transaction(async (tx) => {
    // Aynı kullanıcının iki kuponu aynı anda bakiyeyi aşmasın.
    await tx.execute(sql`select 1 from ${users} where ${users.id} = ${user.id} for update`);
    await ensureStart(tx, user.id, rules.startBalance, now);
    if ((await balanceOf(tx, user.id)) < body.stake) {
      throw new HttpError(409, "insufficient_balance", "Jetonun yetmiyor");
    }
    const [row] = await tx
      .insert(coupons)
      .values({ userId: user.id, placedAt: now, stake: body.stake, selections })
      .returning();
    await tx.insert(walletTransactions).values({
      userId: user.id,
      kind: "stake",
      amount: -body.stake,
      refId: row!.id,
      dedupeKey: `stake:${row!.id}`,
      at: now,
    });
    return toCoupon(row!, () => "pending");
  });
}

/**
 * Seçimin durumu (maç oynandıysa olaylardan). Ertelenen, iptal edilen, hükmen biten ya da ligi
 * yeniden başlatılınca silinen maçın seçimi void (GAME_DESIGN › Maç iptali, Ligi yeniden başlat).
 */
async function selectionStatuses(db: Db, list: StoredSelection[]) {
  const ids = [...new Set(list.map((s) => s.fixtureId))];
  const outcomes = new Map<string, ReturnType<typeof matchOutcome> | "void" | "pending">();
  if (!ids.length) return () => "pending" as const;
  const rows = await db
    .select({ id: fixtures.id, status: fixtures.status, forfeit: fixtures.forfeit })
    .from(fixtures)
    .where(inArray(fixtures.id, ids));
  const played = rows.filter((r) => r.status === "played" && !r.forfeit).map((r) => r.id);
  for (const r of rows) {
    if (r.status === "postponed" || r.status === "cancelled" || r.forfeit) {
      outcomes.set(r.id, "void");
    }
  }
  const found = new Set(rows.map((r) => r.id));
  for (const id of ids) if (!found.has(id)) outcomes.set(id, "void");
  if (played.length) {
    const results = await db
      .select({
        fixtureId: matches.fixtureId,
        stats: matches.stats,
        potm: matches.playerOfTheMatchId,
      })
      .from(matches)
      .where(inArray(matches.fixtureId, played));
    const events = await db
      .select({
        fixtureId: matchEvents.fixtureId,
        seq: matchEvents.seq,
        t: matchEvents.t,
        minute: matchEvents.minute,
        type: matchEvents.type,
        side: matchEvents.side,
        playerId: matchEvents.playerId,
      })
      .from(matchEvents)
      .where(inArray(matchEvents.fixtureId, played))
      .orderBy(asc(matchEvents.fixtureId), asc(matchEvents.seq));
    for (const m of results) {
      const evs = events.filter((e) => e.fixtureId === m.fixtureId) as unknown as MatchEvent[];
      outcomes.set(m.fixtureId, matchOutcome(evs, m.stats, m.potm));
    }
  }
  // Şike cezasıyla kuponları iptal edilen maç (GAME_DESIGN › Şike tespiti › Cezalar): seçim void.
  const cancelled = await db
    .select({ id: matchFixingBetCancels.fixtureId })
    .from(matchFixingBetCancels)
    .where(inArray(matchFixingBetCancels.fixtureId, ids));
  for (const c of cancelled) outcomes.set(c.id, "void");
  return (s: StoredSelection): CouponSelection["status"] => {
    const o = outcomes.get(s.fixtureId);
    if (o === "void") return "void";
    if (!o || o === "pending") return "pending";
    return selectionWins(s.market, s.pick, o) ? "won" : "lost";
  };
}

export async function listCoupons(db: Db, user: User): Promise<Coupon[]> {
  const rows = await db
    .select()
    .from(coupons)
    .where(eq(coupons.userId, user.id))
    .orderBy(desc(coupons.placedAt))
    .limit(100);
  const statusOf = await selectionStatuses(
    db,
    rows.filter((r) => r.status === "open").flatMap((r) => r.selections),
  );
  return rows.map((r) => toCoupon(r, statusOf));
}

// --- Maç günü işi ---

/**
 * Biten maçların jeton ödülleri ve kuponların sonuçlanması. Tekrar çalışması zararsızdır: her maç
 * ve kupon bir kez işlenir, her hareketin `dedupeKey`'i tekildir. Canlı bahisler de burada sonuçlanır
 * (`settleLiveBets`).
 */
export async function settleBetting(
  db: Db,
  now: Date,
): Promise<{ fixtures: number; coupons: number; liveBets: number }> {
  const rules = await bettingRules(db);
  const lockMinutes = await getSetting(db, "league.tacticLockMinutes");

  // 1. Maç ödülleri
  const settled = db.select({ id: bettingSettledFixtures.fixtureId }).from(bettingSettledFixtures);
  const due = await db
    .select({
      id: fixtures.id,
      scheduledAt: fixtures.scheduledAt,
      homeClubId: fixtures.homeClubId,
      awayClubId: fixtures.awayClubId,
      homeScore: matches.homeScore,
      awayScore: matches.awayScore,
      forfeit: fixtures.forfeit,
    })
    .from(fixtures)
    .innerJoin(matches, eq(matches.fixtureId, fixtures.id))
    .where(and(eq(fixtures.status, "played"), official(), notInArray(fixtures.id, settled)));
  for (const f of due) {
    const lockAt = new Date(f.scheduledAt.getTime() - lockMinutes * 60_000);
    const owners = await db
      .select({ id: clubs.id, owner: clubs.ownerUserId })
      .from(clubs)
      .where(inArray(clubs.id, [f.homeClubId, f.awayClubId]));
    const rewards: {
      userId: string;
      kind: "matchWin" | "matchDraw" | "matchLoss";
      amount: number;
    }[] = [];
    for (const [clubId, mine, theirs] of [
      [f.homeClubId, f.homeScore, f.awayScore],
      [f.awayClubId, f.awayScore, f.homeScore],
    ] as const) {
      // Hükmen maç oynanmadı: kuponları gibi maç ödülü de yok (Halit kararı, 2026-12-04).
      if (f.forfeit) continue;
      const kind = mine > theirs ? "matchWin" : mine === theirs ? "matchDraw" : "matchLoss";
      const amount =
        kind === "matchWin"
          ? rules.winReward
          : kind === "matchDraw"
            ? rules.drawReward
            : rules.lossReward;
      if (amount <= 0) continue;
      const owner = owners.find((c) => c.id === clubId)?.owner;
      const fans = await usersFavoring(db, clubId, lockAt);
      for (const userId of new Set([...(owner ? [owner] : []), ...fans])) {
        rewards.push({ userId, kind, amount });
      }
    }
    await db.transaction(async (tx) => {
      const [first] = await tx
        .insert(bettingSettledFixtures)
        .values({ fixtureId: f.id, settledAt: now })
        .onConflictDoNothing()
        .returning();
      if (!first) return;
      for (const r of rewards) {
        await ensureStart(tx, r.userId, rules.startBalance, now);
        await tx
          .insert(walletTransactions)
          .values({
            userId: r.userId,
            kind: r.kind,
            amount: r.amount,
            refId: f.id,
            dedupeKey: `match:${f.id}:${r.userId}`,
            at: now,
          })
          .onConflictDoNothing();
      }
    });
  }

  // 2. Kuponlar
  const open = await db.select().from(coupons).where(eq(coupons.status, "open"));
  const statusOf = await selectionStatuses(
    db,
    open.flatMap((c) => c.selections),
  );
  let couponCount = 0;
  for (const c of open) {
    const selections = c.selections.map((s) => ({ ...s, status: statusOf(s) }));
    const r = couponPayout(c.stake, selections);
    if (r.status === "open") continue;
    await db.transaction(async (tx) => {
      const updated = await tx
        .update(coupons)
        .set({ status: r.status, payout: r.payout, selections, settledAt: now })
        .where(and(eq(coupons.id, c.id), eq(coupons.status, "open")))
        .returning({ id: coupons.id });
      if (!updated.length || !r.payout) return;
      await tx
        .insert(walletTransactions)
        .values({
          userId: c.userId,
          kind: "payout",
          amount: r.payout,
          refId: c.id,
          dedupeKey: `payout:${c.id}`,
          at: now,
        })
        .onConflictDoNothing();
    });
    couponCount++;
  }
  return { fixtures: due.length, coupons: couponCount, liveBets: await settleLiveBets(db, now) };
}

export type { PricedMarkets };

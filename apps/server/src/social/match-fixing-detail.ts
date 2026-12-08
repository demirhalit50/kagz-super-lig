import {
  MARKET_LABELS,
  livePickLabel,
  pickLabel,
  type MatchFixingBet,
  type MatchFixingDetail,
  type MatchFixingSimulation,
  type MatchFixingSuspectDetail,
  type MatchFixingTacticSummary,
  type MatchFixingTrade,
  type User,
} from "@kagz/shared";
import { and, desc, eq, inArray, lt, ne, or, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { clubs, fixtures, matchInputs, matches, trades, users } from "../db/schema";
import {
  coupons,
  liveBets,
  matchFixingBetCancels,
  matchFixingPenalties,
  matchFixingScores,
} from "../db/schema-social";
import { notFound } from "../http/errors";
import { getSetting } from "../settings/service";
import { ownClubIds, toSuspect } from "./match-fixing";
import { betAgainst } from "./match-fixing-score";
import { toPenalty } from "./match-fixing-penalty";

/**
 * Detaylı tarama (GAME_DESIGN › Şike tespiti › Detaylı tarama): dizilimler, puan dökümü, son
 * taktikler, iddialar, takaslar, cezalar. Şike iddiaları ve simülasyon kendi modüllerinden
 * eklenir (`extras`).
 */

const NO_SIMULATION: MatchFixingSimulation = {
  status: "none",
  runs: 0,
  clubs: [],
  finishedAt: null,
};

async function recentTactics(
  db: Db,
  fixture: typeof fixtures.$inferSelect,
  clubId: string,
  limit: number,
): Promise<MatchFixingTacticSummary[]> {
  const rows = await db
    .select({ f: fixtures, input: matchInputs.input })
    .from(fixtures)
    .innerJoin(matchInputs, eq(matchInputs.fixtureId, fixtures.id))
    .where(
      and(
        eq(fixtures.competition, "league"),
        or(eq(fixtures.homeClubId, clubId), eq(fixtures.awayClubId, clubId)),
        lt(fixtures.scheduledAt, fixture.scheduledAt),
        ne(fixtures.id, fixture.id),
      ),
    )
    .orderBy(desc(fixtures.scheduledAt))
    .limit(limit);
  return rows.map(({ f, input }) => {
    const home = f.homeClubId === clubId;
    const team = home ? input.home : input.away;
    const opponent = home ? input.away : input.home;
    return {
      fixtureId: f.id,
      round: f.round,
      opponentName: opponent.meta?.name ?? "?",
      formation: team.tactic.formation,
      mentality: team.tactic.instructions.mentality,
      pressing: team.tactic.instructions.pressing,
    };
  });
}

export async function matchFixingDetail(
  db: Db,
  fixtureId: string,
  user: Pick<User, "id">,
  extras: {
    claims?: MatchFixingDetail["claims"];
    simulation?: MatchFixingSimulation;
  } = {},
): Promise<MatchFixingDetail> {
  const [row] = await db
    .select({ f: fixtures, home: matches.homeScore, away: matches.awayScore })
    .from(fixtures)
    .leftJoin(matches, eq(matches.fixtureId, fixtures.id))
    .where(eq(fixtures.id, fixtureId));
  const scores = await db
    .select()
    .from(matchFixingScores)
    .where(eq(matchFixingScores.fixtureId, fixtureId));
  const penaltyRows = await db
    .select()
    .from(matchFixingPenalties)
    .where(eq(matchFixingPenalties.fixtureId, fixtureId))
    .orderBy(desc(matchFixingPenalties.createdAt));
  const claims = extras.claims ?? [];
  if (!row || (scores.length === 0 && claims.length === 0 && penaltyRows.length === 0)) {
    throw notFound("Şüpheli maç");
  }
  const f = row.f;
  const rules = await getSetting(db, "matchFixing.rules");
  const nameRows = await db
    .select({ id: clubs.id, name: clubs.name, owner: clubs.ownerUserId })
    .from(clubs)
    .where(inArray(clubs.id, [f.homeClubId, f.awayClubId]));
  const names = new Map(nameRows.map((c) => [c.id, c.name]));
  const mine = await ownClubIds(db, user.id);

  const suspects: MatchFixingSuspectDetail[] = [];
  for (const s of [...scores].sort((a, b) => b.points - a.points)) {
    suspects.push({
      ...toSuspect(s, names.get(s.clubId) ?? "?"),
      played: s.played,
      best: s.best,
      tactic: s.tactic,
      recentTactics: await recentTactics(db, f, s.clubId, rules.passive.recentMatches),
    });
  }
  // İddialar en yüksek puanlı kulübe göre "kaybına mı" işaretlenir.
  const focus = suspects[0]?.clubId ?? f.awayClubId;
  const side = focus === f.homeClubId ? "home" : "away";

  const people = async (ids: string[]) => {
    if (ids.length === 0) return new Map<string, { name: string; club: string | null }>();
    const rows = await db
      .select({ id: users.id, name: users.displayName, club: clubs.name })
      .from(users)
      .leftJoin(clubs, eq(clubs.ownerUserId, users.id))
      .where(inArray(users.id, ids));
    return new Map(rows.map((r) => [r.id, { name: r.name, club: r.club }]));
  };
  const couponRows = await db
    .select()
    .from(coupons)
    .where(sql`${coupons.selections} @> ${JSON.stringify([{ fixtureId }])}::jsonb`);
  const liveRows = await db.select().from(liveBets).where(eq(liveBets.fixtureId, fixtureId));
  const who = await people([
    ...new Set([...couponRows.map((c) => c.userId), ...liveRows.map((b) => b.userId)]),
  ]);
  const bets: MatchFixingBet[] = [
    ...couponRows.flatMap((c) => {
      const s = c.selections.find((x) => x.fixtureId === fixtureId);
      if (!s) return [];
      const label = s.playerName ?? pickLabel(s.market, s.pick);
      return [
        {
          userName: who.get(c.userId)?.name ?? "?",
          clubName: who.get(c.userId)?.club ?? null,
          kind: "coupon" as const,
          pick: `${MARKET_LABELS[s.market]}: ${label}`,
          selections: c.selections.length,
          stake: c.stake,
          status: c.status,
          payout: c.payout,
          against: betAgainst(s.market, s.pick, side),
        },
      ];
    }),
    ...liveRows.map((b) => ({
      userName: who.get(b.userId)?.name ?? "?",
      clubName: who.get(b.userId)?.club ?? null,
      kind: "live" as const,
      pick: `Canlı ${b.minute}': ${livePickLabel(b.market, b.pick)}`,
      selections: 1,
      stake: b.stake,
      status: b.status,
      payout: b.payout,
      against: betAgainst(b.market, b.pick, side),
    })),
  ].sort((a, b) => Number(b.against) - Number(a.against) || b.stake - a.stake);

  const tradeRows = await db
    .select()
    .from(trades)
    .where(
      and(
        eq(trades.status, "accepted"),
        or(
          and(eq(trades.proposerClubId, f.homeClubId), eq(trades.receiverClubId, f.awayClubId)),
          and(eq(trades.proposerClubId, f.awayClubId), eq(trades.receiverClubId, f.homeClubId)),
        ),
      ),
    )
    .orderBy(desc(trades.respondedAt))
    .limit(20);
  const tradeList: MatchFixingTrade[] = tradeRows.map((t) => ({
    at: (t.respondedAt ?? t.createdAt).toISOString(),
    kind: t.kind === "loan" ? "loan" : "trade",
    proposerName: names.get(t.proposerClubId) ?? "?",
    receiverName: names.get(t.receiverClubId) ?? "?",
    proposerValue: t.proposerValue,
    receiverValue: t.receiverValue,
    money: t.money,
  }));

  const [cancelled] = await db
    .select({ id: matchFixingBetCancels.fixtureId })
    .from(matchFixingBetCancels)
    .where(eq(matchFixingBetCancels.fixtureId, fixtureId));

  return {
    fixtureId: f.id,
    season: f.season,
    round: f.round,
    playedAt: f.scheduledAt.toISOString(),
    homeClubId: f.homeClubId,
    homeName: names.get(f.homeClubId) ?? "?",
    awayClubId: f.awayClubId,
    awayName: names.get(f.awayClubId) ?? "?",
    score: { home: row.home ?? 0, away: row.away ?? 0 },
    openClaims: claims.filter((c) => c.status === "open").length,
    ownClub: mine.has(f.homeClubId) || mine.has(f.awayClubId),
    suspects,
    bets,
    trades: tradeList,
    claims,
    penalties: penaltyRows.map((p) => toPenalty(p, names.get(p.clubId) ?? "?")),
    betsCancelled: cancelled !== undefined,
    simulation: extras.simulation ?? NO_SIMULATION,
  };
}

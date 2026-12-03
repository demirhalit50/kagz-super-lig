import { simulateYouthMatch, type YouthMatchPlayer, type YouthMatchTeam } from "@kagz/engine";
import {
  YOUTH_BENCH_MAX,
  YOUTH_STARTERS,
  computeStandings,
  type MatchInput,
  type YouthLeague,
  type YouthLineup,
} from "@kagz/shared";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client";
import { activeClub } from "../db/active-clubs";
import { clubs, fixtures, players, youthMatches } from "../db/schema";
import { repairLineup } from "../domain/youth";
import { getSetting } from "../settings/service";
import { currentSeason, seasonClubIds, seasonLotOrder } from "./service";

type FixtureRow = typeof fixtures.$inferSelect;
type PlayerRow = typeof players.$inferSelect;

const toMatchPlayer = (p: PlayerRow): YouthMatchPlayer => ({
  id: p.id,
  position: p.position,
  currentAbility: p.currentAbility,
});

/**
 * PAF maç kadrosu: menajerin kaydettiği kadro (artık oynayamayanlar düşülerek); yoksa ya da 11'i
 * tamamlamıyorsa sunucu en iyileri seçer (bir kaleci + en güçlü saha oyuncuları, sonra yedekler).
 */
export function youthMatchTeam(available: readonly PlayerRow[], saved: YouthLineup | null) {
  const byId = new Map(available.map((p) => [p.id, p]));
  const lineup = repairLineup(saved, new Set(byId.keys()));
  if (lineup) {
    return {
      starters: lineup.starters.map((id) => toMatchPlayer(byId.get(id)!)),
      bench: lineup.bench.map((id) => toMatchPlayer(byId.get(id)!)),
    };
  }
  const best = [...available].sort(
    (a, b) => b.currentAbility - a.currentAbility || (a.id < b.id ? -1 : 1),
  );
  const keeper = best.find((p) => p.position === "GK");
  const outfield = best.filter((p) => p.id !== keeper?.id);
  const starters = [...(keeper ? [keeper] : []), ...outfield].slice(0, YOUTH_STARTERS);
  const chosen = new Set(starters.map((p) => p.id));
  return {
    starters: starters.map(toMatchPlayer),
    bench: best
      .filter((p) => !chosen.has(p.id))
      .slice(0, YOUTH_BENCH_MAX)
      .map(toMatchPlayer),
  } satisfies YouthMatchTeam;
}

/**
 * A takım maçı kesinleşince PAF maçını oynatır (GAME_DESIGN › PAF ligi: aynı gün, aynı eşleşme).
 * A takımın maç kadrosuna yazılan PAF oyuncusu o hafta PAF maçında oynayamaz. Sonuç maçın
 * tohumundan türetilir (yeniden hesaplanabilir); maç yeniden oynatılırsa ilk sonuç geçerli kalır.
 */
export async function playYouthMatch(
  tx: Db,
  fixture: FixtureRow,
  input: MatchInput,
  at: Date,
): Promise<void> {
  const [already] = await tx
    .select({ id: youthMatches.fixtureId })
    .from(youthMatches)
    .where(eq(youthMatches.fixtureId, fixture.id));
  if (already) return;

  const clubIds = [fixture.homeClubId, fixture.awayClubId];
  const withFirstTeam = new Set([...input.home.players, ...input.away.players].map((p) => p.id));
  const youth = await tx
    .select()
    .from(players)
    .where(and(inArray(players.clubId, clubIds), eq(players.squad, "paf")))
    .orderBy(asc(players.id));
  const lineups = new Map(
    (
      await tx
        .select({ id: clubs.id, lineup: clubs.youthLineup })
        .from(clubs)
        .where(inArray(clubs.id, clubIds))
    ).map((c) => [c.id, c.lineup]),
  );
  const teamOf = (clubId: string) =>
    youthMatchTeam(
      youth.filter((p) => p.clubId === clubId && !withFirstTeam.has(p.id)),
      lineups.get(clubId) ?? null,
    );
  const result = simulateYouthMatch(
    teamOf(fixture.homeClubId),
    teamOf(fixture.awayClubId),
    `kagz-youth-match:${fixture.seed}`,
    await getSetting(tx, "youth.match"),
  );
  const byId = new Map(youth.map((p) => [p.id, p]));
  await tx.insert(youthMatches).values({
    fixtureId: fixture.id,
    homeScore: result.score.home,
    awayScore: result.score.away,
    scorers: result.scorers.map((s) => {
      const p = byId.get(s.playerId)!;
      return {
        playerId: p.id,
        name: `${p.firstName} ${p.lastName}`,
        clubId: s.side === "home" ? fixture.homeClubId : fixture.awayClubId,
        minute: s.minute,
      };
    }),
    minutes: result.minutes,
    playedAt: at,
  });
}

/** PAF ligi: içinde bulunulan sezonun puan tablosu ve son oynanan haftanın sonuçları. */
export async function youthLeague(db: Db): Promise<YouthLeague> {
  const season = await currentSeason(db);
  let clubIds = await seasonClubIds(db, season);
  if (clubIds.length === 0) {
    clubIds = (await db.select({ id: clubs.id }).from(clubs).where(activeClub())).map((c) => c.id);
  }
  const rows = await db
    .select({ fixture: fixtures, match: youthMatches })
    .from(youthMatches)
    .innerJoin(fixtures, eq(fixtures.id, youthMatches.fixtureId))
    .where(eq(fixtures.season, season))
    .orderBy(desc(fixtures.round), asc(fixtures.scheduledAt), asc(fixtures.id));
  const played = rows.map(({ fixture, match }) => ({
    homeClubId: fixture.homeClubId,
    awayClubId: fixture.awayClubId,
    round: fixture.round,
    scheduledAt: fixture.scheduledAt.toISOString(),
    status: "played" as const,
    score: { home: match.homeScore, away: match.awayScore },
  }));
  const round = rows[0]?.fixture.round ?? null;
  return {
    season,
    rows: computeStandings(await seasonLotOrder(db, season, clubIds), played),
    lastRound:
      round === null
        ? null
        : {
            round,
            results: rows
              .filter((r) => r.fixture.round === round)
              .map(({ fixture, match }) => ({
                homeClubId: fixture.homeClubId,
                awayClubId: fixture.awayClubId,
                score: { home: match.homeScore, away: match.awayScore },
                scorers: match.scorers,
              })),
          },
  };
}

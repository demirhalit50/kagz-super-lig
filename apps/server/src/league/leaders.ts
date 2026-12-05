import {
  countGoalsAndAssists,
  rankLeaders,
  type Division,
  type LeaderEntry,
  type SeasonLeaders,
} from "@kagz/shared";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client";
import { fixtures, matchEvents, matches, players } from "../db/schema";

/**
 * Gol ve asist krallığı (GAME_DESIGN › Gol ve asist krallığı): sezonun oynanmış, hükmen olmayan lig
 * maçları (iki ligde istenen ligin maçları). Sayım shared `countGoalsAndAssists` ile (kendi kalesine
 * gol kimsenin golü değil); oynanan maç = puan aldığı (`matches.ratings`) ya da gol / asist yaptığı
 * maç. Oyuncunun
 * kulübü şu anki kulübüdür.
 */
export async function seasonLeaders(
  db: Db,
  season: number,
  division: Division | null,
): Promise<SeasonLeaders> {
  const played = await db
    .select({ id: fixtures.id, ratings: matches.ratings })
    .from(fixtures)
    .innerJoin(matches, eq(matches.fixtureId, fixtures.id))
    .where(
      and(
        eq(fixtures.season, season),
        eq(fixtures.competition, "league"),
        eq(fixtures.status, "played"),
        eq(fixtures.forfeit, false),
        ...(division ? [eq(fixtures.division, division)] : []),
      ),
    );
  const empty = { season, division, scorers: [], assists: [] };
  if (played.length === 0) return empty;

  // Oynadığı maçlar: puan aldığı ya da gol / asist yaptığı maçlar (sonradan giren yedek puan
  // listesinde olmayabilir).
  const appeared = new Map<string, Set<string>>(
    played.map((f) => [
      f.id,
      new Set([...(f.ratings?.home ?? []), ...(f.ratings?.away ?? [])].map((r) => r.playerId)),
    ]),
  );

  const events = await db
    .select({
      fixtureId: matchEvents.fixtureId,
      type: matchEvents.type,
      playerId: matchEvents.playerId,
      targetPlayerId: matchEvents.targetPlayerId,
    })
    .from(matchEvents)
    .where(
      and(
        inArray(
          matchEvents.fixtureId,
          played.map((f) => f.id),
        ),
        inArray(matchEvents.type, ["goal", "ownGoal"]),
      ),
    )
    .orderBy(asc(matchEvents.fixtureId), asc(matchEvents.seq));
  const byFixture = new Map<string, typeof events>();
  for (const e of events) {
    const list = byFixture.get(e.fixtureId) ?? [];
    list.push(e);
    byFixture.set(e.fixtureId, list);
  }
  const goals = new Map<string, number>();
  const assists = new Map<string, number>();
  const add = (into: Map<string, number>, from: Map<string, number>) => {
    for (const [id, n] of from) into.set(id, (into.get(id) ?? 0) + n);
  };
  for (const [fixtureId, list] of byFixture) {
    const counted = countGoalsAndAssists(list);
    add(goals, counted.goals);
    add(assists, counted.assists);
    const seen = appeared.get(fixtureId);
    for (const id of [...counted.goals.keys(), ...counted.assists.keys()]) seen?.add(id);
  }
  const appearances = new Map<string, number>();
  for (const seen of appeared.values()) {
    for (const id of seen) appearances.set(id, (appearances.get(id) ?? 0) + 1);
  }

  const ids = [...new Set([...goals.keys(), ...assists.keys()])];
  if (ids.length === 0) return empty;
  const rows = await db
    .select({
      id: players.id,
      firstName: players.firstName,
      lastName: players.lastName,
      clubId: players.clubId,
    })
    .from(players)
    .where(inArray(players.id, ids));
  const info = new Map(rows.map((p) => [p.id, p]));
  const list = (counts: Map<string, number>): LeaderEntry[] =>
    rankLeaders(
      [...counts].flatMap(([playerId, value]) => {
        const p = info.get(playerId);
        if (!p) return [];
        return [
          {
            playerId,
            name: `${p.firstName} ${p.lastName}`,
            clubId: p.clubId,
            value,
            matches: appearances.get(playerId) ?? 0,
          },
        ];
      }),
    );
  return { season, division, scorers: list(goals), assists: list(assists) };
}

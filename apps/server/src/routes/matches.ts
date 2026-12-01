import { FRAME_INTERVAL_SECONDS, contract, type Fixture, type MatchEvent } from "@kagz/shared";
import { and, asc, eq, or, type SQL } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { fixtures, matchEvents, matches } from "../db/schema";
import { notFound } from "../http/errors";
import { registerRoute } from "../http/route";
import { currentSeason } from "../league/service";

type FixtureRow = typeof fixtures.$inferSelect;
type MatchRow = typeof matches.$inferSelect;

/** Fikstür satırı → API. Seed burada YOKTUR (yalnızca hash'i). */
export function toFixture(
  f: FixtureRow,
  m: Pick<MatchRow, "homeScore" | "awayScore"> | null,
): Fixture {
  return {
    id: f.id,
    season: f.season,
    round: f.round,
    homeClubId: f.homeClubId,
    awayClubId: f.awayClubId,
    scheduledAt: f.scheduledAt.toISOString(),
    status: f.status,
    seedHash: f.seedHash,
    score: m ? { home: m.homeScore, away: m.awayScore } : null,
  };
}

export function matchRoutes(app: FastifyInstance, { db }: AppDeps) {
  registerRoute(app, contract.listFixtures, async ({ query }) => {
    // Varsayılan: içinde bulunulan sezon (eski sezonların maçları karışmasın).
    const filters: SQL[] = [eq(fixtures.season, query.season ?? (await currentSeason(db)))];
    if (query.round) filters.push(eq(fixtures.round, query.round));
    if (query.clubId) {
      filters.push(
        or(eq(fixtures.homeClubId, query.clubId), eq(fixtures.awayClubId, query.clubId))!,
      );
    }
    const rows = await db
      .select({
        fixture: fixtures,
        homeScore: matches.homeScore,
        awayScore: matches.awayScore,
      })
      .from(fixtures)
      .leftJoin(matches, eq(matches.fixtureId, fixtures.id))
      .where(and(...filters))
      .orderBy(asc(fixtures.round), asc(fixtures.scheduledAt));
    return rows.map((r) =>
      toFixture(
        r.fixture,
        r.homeScore === null || r.awayScore === null
          ? null
          : { homeScore: r.homeScore, awayScore: r.awayScore },
      ),
    );
  });

  registerRoute(app, contract.getMatch, async ({ params }) => {
    const [fixture] = await db.select().from(fixtures).where(eq(fixtures.id, params.fixtureId));
    if (!fixture) throw notFound("Maç");
    const [match] = await db
      .select({
        homeScore: matches.homeScore,
        awayScore: matches.awayScore,
        stats: matches.stats,
        lineups: matches.lineups,
        ratings: matches.ratings,
        playerOfTheMatchId: matches.playerOfTheMatchId,
      })
      .from(matches)
      .where(eq(matches.fixtureId, fixture.id));
    const played = fixture.status === "played" && match;
    const events: MatchEvent[] = played
      ? (
          await db
            .select()
            .from(matchEvents)
            .where(eq(matchEvents.fixtureId, fixture.id))
            .orderBy(asc(matchEvents.seq))
        ).map((e) => ({
          seq: e.seq,
          t: e.t,
          minute: e.minute,
          type: e.type as MatchEvent["type"],
          side: e.side as MatchEvent["side"],
          playerId: e.playerId,
          targetPlayerId: e.targetPlayerId,
          zone: e.zone,
          xg: e.xg,
          ...(e.difficulty !== null ? { difficulty: e.difficulty } : {}),
          snapshot: e.snapshot,
        }))
      : [];
    return {
      fixture: toFixture(fixture, played ? match : null),
      // Reveal: seed yalnızca maç oynandıktan sonra açıklanır.
      seed: played ? fixture.seed : null,
      stats: played ? match.stats : null,
      lineups: played ? match.lineups : null,
      events,
      // Puanlar motor 0.6.0+ ile oynanan maçlarda var; yoksa web "puanlar henüz yok" der.
      ...(played && match.ratings
        ? { ratings: match.ratings, playerOfTheMatchId: match.playerOfTheMatchId }
        : {}),
    };
  });

  registerRoute(app, contract.getMatchReplay, async ({ params }) => {
    const [row] = await db
      .select({ positions: matches.positions, condition: matches.condition })
      .from(matches)
      .where(eq(matches.fixtureId, params.fixtureId));
    if (!row) throw notFound("Maç tekrarı");
    return {
      fixtureId: params.fixtureId,
      frameInterval: FRAME_INTERVAL_SECONDS,
      frames: row.positions,
      ...(row.condition ? { condition: row.condition } : {}),
    };
  });
}

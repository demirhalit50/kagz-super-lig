import {
  FRAME_INTERVAL_SECONDS,
  MatchInputSchema,
  contract,
  shotPowers,
  type Fixture,
  type MatchEvent,
} from "@kagz/shared";
import { and, asc, eq, or, type SQL } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { fixtures, matchEvents, matchInputs, matches } from "../db/schema";
import { HttpError, notFound } from "../http/errors";
import { registerRoute } from "../http/route";
import { currentSeason } from "../league/service";
import { leagueOnly } from "../league/competition";
import { matchPreview } from "../league/match-preview";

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
    inputHash: f.inputHash,
    competition: f.competition,
    ...(f.division ? { division: f.division } : {}),
    // Canlı maçın sonucu kayıtlıdır ama yayın bitene (`played`) kadar hiçbir yanıta girmez.
    score: m && f.status === "played" ? { home: m.homeScore, away: m.awayScore } : null,
    ...(f.forfeit ? { forfeit: true } : {}),
  };
}

/** `match_events` satırı → sözleşmedeki olay. */
export function toMatchEvent(e: typeof matchEvents.$inferSelect): MatchEvent {
  return {
    seq: e.seq,
    t: e.t,
    minute: e.minute,
    ...(e.added !== null ? { added: e.added } : {}),
    type: e.type as MatchEvent["type"],
    side: e.side as MatchEvent["side"],
    playerId: e.playerId,
    targetPlayerId: e.targetPlayerId,
    zone: e.zone,
    xg: e.xg,
    ...(e.difficulty !== null ? { difficulty: e.difficulty } : {}),
    ...(e.shotKind !== null ? { shotKind: e.shotKind } : {}),
    ...(e.woodwork !== null ? { woodwork: e.woodwork } : {}),
    snapshot: e.snapshot,
  };
}

export function matchRoutes(app: FastifyInstance, { db }: AppDeps) {
  registerRoute(app, contract.listFixtures, async ({ query }) => {
    // Varsayılan: içinde bulunulan sezon (eski sezonların maçları karışmasın) ve yalnızca lig
    // maçları: kupa maçları kupa ucundadır (`getCup`); admin maç yönetimi `competition` ile ister.
    const filters: SQL[] = [
      eq(fixtures.season, query.season ?? (await currentSeason(db))),
      query.competition ? eq(fixtures.competition, query.competition) : leagueOnly(),
    ];
    if (query.round) filters.push(eq(fixtures.round, query.round));
    if (query.division) filters.push(eq(fixtures.division, query.division));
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

  // Maç önü: iki takımın muhtemel dizilimi (herkese açık; hesap `league/match-preview.ts`'te).
  registerRoute(app, contract.getMatchPreview, async ({ params }) =>
    matchPreview(db, params.fixtureId),
  );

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
        penaltiesHome: matches.penaltiesHome,
        penaltiesAway: matches.penaltiesAway,
        shootout: matches.shootout,
      })
      .from(matches)
      .where(eq(matches.fixtureId, fixture.id));
    // Hükmen maç oynanmadı: yalnızca skor; olay, istatistik, kadro, puan ve seed yok.
    const played = fixture.status === "played" && !fixture.forfeit && match;
    const events: MatchEvent[] = played
      ? (
          await db
            .select()
            .from(matchEvents)
            .where(eq(matchEvents.fixtureId, fixture.id))
            .orderBy(asc(matchEvents.seq))
        ).map(toMatchEvent)
      : [];
    // Maçta giyilen formalar (GAME_DESIGN › Forma tasarımı): kilitte girdiye dondurulur. Formalar
    // gizli değil; girdinin geri kalanı (rakibin taktiği) maç oynanana kadar açıklanmaz.
    const [locked] =
      fixture.status === "scheduled"
        ? []
        : await db
            .select({ input: matchInputs.input })
            .from(matchInputs)
            .where(eq(matchInputs.fixtureId, fixture.id));
    const kits = locked?.input.kits;
    const lineups = match && (played || fixture.status === "live") ? match.lineups : null;
    // Şut hızı gösterimi: maç kadrosundakilerin herkese açık özelliklerinden vuruş gücü.
    const squad = new Set(
      lineups &&
        [
          ...lineups.home,
          ...lineups.away,
          ...(lineups.bench?.home ?? []),
          ...(lineups.bench?.away ?? []),
        ].map((p) => p.playerId),
    );
    const players = [...(locked?.input.home.players ?? []), ...(locked?.input.away.players ?? [])];
    return {
      fixture: toFixture(fixture, fixture.status === "played" && match ? match : null),
      ...(kits ? { kits } : {}),
      ...(lineups && players.length
        ? { shotPowers: shotPowers(players.filter((p) => squad.has(p.id))) }
        : {}),
      // Reveal: seed yalnızca maç oynandıktan sonra açıklanır.
      seed: played ? fixture.seed : null,
      stats: played ? match.stats : null,
      // Canlı maçta kadrolar görünür (sahadaki numaralar ve anlatım için); sonuç sızdırmaz.
      lineups,
      events,
      // Puanlar motor 0.6.0+ ile oynanan maçlarda var; yoksa web "puanlar henüz yok" der.
      ...(played && match.ratings
        ? { ratings: match.ratings, playerOfTheMatchId: match.playerOfTheMatchId }
        : {}),
      ...(played && match.penaltiesHome !== null && match.penaltiesAway !== null
        ? {
            shootout: {
              score: { home: match.penaltiesHome, away: match.penaltiesAway },
              kicks: match.shootout ?? [],
            },
          }
        : {}),
    };
  });

  /**
   * Doğrulama paketi (commit-reveal). Yalnızca oynanmış maçta: girdi rakibin taktiğini içerir,
   * maçtan önce açıklanmaz. Yanıt şemadan geçtiği için girdide gizli oyuncu değeri bulunamaz.
   */
  registerRoute(app, contract.getMatchVerification, async ({ params }) => {
    const [fixture] = await db.select().from(fixtures).where(eq(fixtures.id, params.fixtureId));
    if (!fixture) throw notFound("Maç");
    const [match] = await db
      .select({
        homeScore: matches.homeScore,
        awayScore: matches.awayScore,
        stats: matches.stats,
        engineInput: matches.engineInput,
        engineVersion: matches.engineVersion,
        liveOrders: matches.liveOrders,
      })
      .from(matches)
      .where(eq(matches.fixtureId, fixture.id));
    if (fixture.status !== "played" || !match) {
      throw new HttpError(409, "match_not_played", "Girdi ve seed maç oynandıktan sonra açıklanır");
    }
    if (fixture.forfeit) {
      throw new HttpError(409, "match_not_played", "Hükmen maç oynanmadı; doğrulanacak girdi yok");
    }
    const [locked] = await db
      .select({ input: matchInputs.input })
      .from(matchInputs)
      .where(eq(matchInputs.fixtureId, fixture.id));
    // Girdi taahhüdünden önce oynanmış maçlarda girdi maç kaydından okunur (özeti yoktur).
    const { seed: _seed, ...legacy } = match.engineInput;
    return {
      fixtureId: fixture.id,
      seed: fixture.seed,
      seedHash: fixture.seedHash,
      inputHash: fixture.inputHash,
      engineVersion: match.engineVersion,
      input: MatchInputSchema.parse(locked?.input ?? legacy),
      score: { home: match.homeScore, away: match.awayScore },
      stats: match.stats,
      // Canlı taktik emirleri (maç bunlarla oynandı); emirsiz maçta alan yok.
      ...(match.liveOrders.length > 0 ? { liveOrders: match.liveOrders } : {}),
    };
  });

  registerRoute(app, contract.getMatchReplay, async ({ params }) => {
    const [row] = await db
      .select({
        status: fixtures.status,
        forfeit: fixtures.forfeit,
        positions: matches.positions,
        condition: matches.condition,
      })
      .from(matches)
      .innerJoin(fixtures, eq(fixtures.id, matches.fixtureId))
      .where(eq(matches.fixtureId, params.fixtureId));
    // Hükmen maç oynanmadı: tekrarı yok.
    if (!row || row.forfeit) throw notFound("Maç tekrarı");
    if (row.status === "live") {
      throw new HttpError(409, "match_live", "Maç canlı yayında; tekrar yayın bitince açılır");
    }
    return {
      fixtureId: params.fixtureId,
      frameInterval: FRAME_INTERVAL_SECONDS,
      frames: row.positions,
      ...(row.condition ? { condition: row.condition } : {}),
    };
  });
}

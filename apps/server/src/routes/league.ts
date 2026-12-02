import { computeStandings, contract } from "@kagz/shared";
import { and, asc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { clubs, fixtures, matches } from "../db/schema";
import { notFound } from "../http/errors";
import { registerRoute } from "../http/route";
import { currentSeason, seasonClubIds, seasonLotOrder } from "../league/service";
import { toFixture } from "./matches";
import { leagueOnly } from "../league/competition";

export function leagueRoutes(app: FastifyInstance, { db }: AppDeps) {
  /**
   * Puan tablosu (herkese açık). Hesap shared'daki `computeStandings` ile yapılır (web mock'uyla
   * aynı sonuç): puan, averaj, atılan gol, ikili maçlar; hâlâ eşitse sezonun kura sırası.
   * Sezon henüz başlamadıysa (fikstür yok) bütün kulüpler sıfır puanla listelenir.
   */
  registerRoute(app, contract.getStandings, async ({ query }) => {
    const current = await currentSeason(db);
    const season = query.season ?? current;
    let clubIds = await seasonClubIds(db, season);
    if (clubIds.length === 0) {
      if (season !== current) throw notFound("Sezon");
      clubIds = (await db.select({ id: clubs.id }).from(clubs)).map((c) => c.id);
    }
    const rows = await db
      .select({
        fixture: fixtures,
        homeScore: matches.homeScore,
        awayScore: matches.awayScore,
      })
      .from(fixtures)
      .leftJoin(matches, eq(matches.fixtureId, fixtures.id))
      .where(and(eq(fixtures.season, season), leagueOnly()))
      .orderBy(asc(fixtures.round), asc(fixtures.scheduledAt));
    const played = rows.map((r) =>
      toFixture(
        r.fixture,
        r.homeScore === null || r.awayScore === null
          ? null
          : { homeScore: r.homeScore, awayScore: r.awayScore },
      ),
    );
    return {
      season,
      rows: computeStandings(await seasonLotOrder(db, season, clubIds), played),
    };
  });
}

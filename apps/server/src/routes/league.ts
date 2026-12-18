import { computeStandings, contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { activeClub } from "../db/active-clubs";
import { clubs } from "../db/schema";
import { notFound } from "../http/errors";
import { registerRoute } from "../http/route";
import { seasonState } from "../league/contracts";
import { divisionMapOf, divisionTable, leagueStructure } from "../league/divisions";
import { seasonLeaders } from "../league/leaders";
import { currentSeason, seasonClubIds, seasonLotOrder } from "../league/service";
import { playerValues, squadValues } from "../league/squad-values";
import { recentTransfers } from "../league/transfers";

export function leagueRoutes(app: FastifyInstance, { db }: AppDeps) {
  /**
   * Puan tablosu (herkese açık). Hesap shared'daki `computeStandings` ile yapılır (web mock'uyla
   * aynı sonuç): puan; eşitlikte ikili averaj (aralarındaki maçlar bittiyse), genel averaj,
   * atılan gol; hâlâ eşitse sezonun kura sırası.
   * Sezon henüz başlamadıysa (fikstür yok) bütün kulüpler sıfır puanla listelenir.
   */
  registerRoute(app, contract.getStandings, async ({ query }) => {
    const current = await currentSeason(db);
    const season = query.season ?? current;
    const map = await divisionMapOf(db, season);
    if (!map) {
      const clubIds = await seasonClubIds(db, season);
      if (clubIds.length === 0) {
        if (season !== current) throw notFound("Sezon");
        // Sezon henüz başlamadı: bütün kulüpler sıfır puanla.
        const all = (await db.select({ id: clubs.id }).from(clubs).where(activeClub())).map(
          (c) => c.id,
        );
        return { season, rows: computeStandings(await seasonLotOrder(db, season, all), []) };
      }
      return { season, rows: await divisionTable(db, season, null, query.throughRound) };
    }
    // İki lig: istenen lig (verilmezse Süper Lig).
    const division = query.division ?? "super";
    return {
      season,
      division,
      rows: await divisionTable(db, season, division, query.throughRound),
    };
  });

  /**
   * Gol ve asist krallığı (herkese açık): sezonun lig maçları; iki ligde istenen lig (verilmezse
   * Süper Lig). Sezon yoksa 404.
   */
  registerRoute(app, contract.getSeasonLeaders, async ({ query }) => {
    const current = await currentSeason(db);
    const season = query.season ?? current;
    const map = await divisionMapOf(db, season);
    if (!map && season !== current && (await seasonClubIds(db, season)).length === 0) {
      throw notFound("Sezon");
    }
    return seasonLeaders(db, season, map ? (query.division ?? "super") : null);
  });

  /**
   * Oyuncu ve kadro değerleri (herkese açık; GAME_DESIGN › Oyuncu ve kadro değerleri): ligdeki
   * bütün kulüpler, kadro değerine göre sıralı.
   */
  registerRoute(app, contract.getSquadValues, () => squadValues(db));

  /**
   * Oyuncu değer sıralaması (herkese açık): ligdeki bütün oyuncular değere göre; sayfalı, mevkiye
   * ve kulübe göre süzülür.
   */
  registerRoute(app, contract.getPlayerValues, ({ query }) => playerValues(db, query));

  /**
   * Son transferler (herkese açık): açık artırmada alınanlar, takaslar, doğrudan satışlar ve
   * kiralamalar; en yeniden eskiye, sayfalı, kulübe göre süzülür.
   */
  registerRoute(app, contract.getTransfers, ({ query }) => recentTransfers(db, query));

  /**
   * Sezonun lig yapısı: tek lig ya da iki lig, düşme kuralları, play-off. Güncel sezon iptal
   * edildiyse ve yeni sezon başlamadıysa `paused` (ara dönem; GAME_DESIGN › Ligi iptal et).
   */
  registerRoute(app, contract.getLeagueStructure, async ({ query }) => {
    const structure = await leagueStructure(db, query.season);
    const state = await seasonState(db);
    return state.paused && structure.season === state.season
      ? { ...structure, paused: true as const }
      : structure;
  });
}

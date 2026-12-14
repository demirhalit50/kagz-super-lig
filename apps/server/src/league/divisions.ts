import {
  computeStandings,
  divisionMoves,
  nextSeasonDivisions,
  type Division,
  type DivisionMap,
  type DivisionRules,
  type LeagueStructure,
  type Score,
  type SeasonPlan,
  type StandingRow,
} from "@kagz/shared";
import cronParser from "cron-parser";
import { and, eq, lte, max, sql } from "drizzle-orm";
import type { EngineConfig } from "@kagz/engine";
import type { Db } from "../db/client";
import { activeClub } from "../db/active-clubs";
import { clubs, fixtures, matches, seasonDivisions, seasons } from "../db/schema";
import { generateMatchSeed, hashSeed } from "../domain/commit-reveal";
import { drawOrder } from "../domain/fixture-draw";
import { getSetting } from "../settings/service";
import { leagueOnly, realSeason } from "./competition";
import { seasonCancelled, unfinished } from "./fixture-status";
import { reusableFrom } from "./season-reuse";
import { seasonDeductions } from "./point-deductions";

/**
 * İki lig ve düşme-çıkma (GAME_DESIGN › Lig yapısı; shared `divisions.ts`). Varsayılan tek lig:
 * `season_divisions`'ta satır yoksa sezon tek lig oynanır ve bütün hesaplar eskisi gibidir.
 * İki ligde her lig kendi kulüpleriyle çift devreli oynar; tablolar, sıralar ve bilet geliri lige
 * göredir. Lig maçları bitince Süper Lig'in sondan bir üstü ile 1. Lig'in bir altı tek maçlık
 * play-off oynar (tarafsız saha, uzatma ve penaltı).
 */

export async function divisionRules(db: Db): Promise<DivisionRules> {
  return {
    directSpots: await getSetting(db, "league.relegationSpots"),
    playoff: await getSetting(db, "league.playoff"),
    firstIncomeFactor: await getSetting(db, "league.firstDivisionIncomeFactor"),
  };
}

/** Sezonun lig dağılımı; tek lig oynanıyorsa null. */
export async function divisionMapOf(db: Db, season: number): Promise<Map<string, Division> | null> {
  const rows = await db
    .select({ clubId: seasonDivisions.clubId, division: seasonDivisions.division })
    .from(seasonDivisions)
    .where(eq(seasonDivisions.season, season));
  return rows.length > 0 ? new Map(rows.map((r) => [r.clubId, r.division])) : null;
}

/** 1. Lig kulübünün gelir çarpanı (Süper Lig ve tek lig 1). */
export async function incomeFactor(db: Db, season: number, clubId: string): Promise<number> {
  const map = await divisionMapOf(db, season);
  return map?.get(clubId) === "first"
    ? await getSetting(db, "league.firstDivisionIncomeFactor")
    : 1;
}

/**
 * Bir ligin (ya da tek ligin) puan tablosu: o ligin oynanmış lig maçlarından, `maxRound`'a kadar;
 * eşitlikte sezonun kura sırası.
 */
export async function divisionTable(
  db: Db,
  season: number,
  division: Division | null,
  maxRound = Number.MAX_SAFE_INTEGER,
  /**
   * Canlı tablo (`live/round.ts`): maç id → skor (o skorla oynanmış sayılır) ya da null
   * (oynanmamış sayılır).
   */
  override?: ReadonlyMap<string, Score | null>,
): Promise<StandingRow[]> {
  const rows = await db
    .select({ fixture: fixtures, homeScore: matches.homeScore, awayScore: matches.awayScore })
    .from(fixtures)
    .leftJoin(matches, eq(matches.fixtureId, fixtures.id))
    .where(
      and(
        eq(fixtures.season, season),
        leagueOnly(),
        division === null ? undefined : eq(fixtures.division, division),
        // Sınırsızken koşul yok (çok büyük sayı veritabanının tam sayı aralığını aşar).
        Number.isSafeInteger(maxRound) && maxRound < 1_000_000
          ? lte(fixtures.round, maxRound)
          : undefined,
      ),
    );
  const [seasonRow] = await db.select().from(seasons).where(eq(seasons.season, season));
  const clubIds = [...new Set(rows.flatMap((r) => [r.fixture.homeClubId, r.fixture.awayClubId]))];
  return computeStandings(
    drawOrder(clubIds, seasonRow?.drawSeed ?? `legacy:${season}`),
    rows.map((r) => {
      const base = {
        homeClubId: r.fixture.homeClubId,
        awayClubId: r.fixture.awayClubId,
        round: r.fixture.round,
        scheduledAt: r.fixture.scheduledAt.toISOString(),
      };
      const live = override?.get(r.fixture.id);
      if (live !== undefined) {
        return {
          ...base,
          status: live ? ("played" as const) : ("scheduled" as const),
          score: live,
        };
      }
      return {
        ...base,
        status: r.fixture.status,
        score:
          r.homeScore === null || r.awayScore === null
            ? null
            : { home: r.homeScore, away: r.awayScore },
      };
    }),
    // Kredi borcu puan cezaları (GAME_DESIGN › Kredi).
    await seasonDeductions(db, season, maxRound),
  );
}

/**
 * Genel sıra (1 = Süper Lig lideri): iki ligde önce Süper Lig, sonra 1. Lig (GAME_DESIGN › Lig
 * yapısı › Ortak olanlar). Kupada "ligde daha altta" bu sıraya göredir.
 */
export async function generalPositions(db: Db, season: number): Promise<Map<string, number>> {
  const standings = await generalStandings(db, season);
  return new Map([...standings].map(([clubId, row]) => [clubId, row.position]));
}

/** Genel sıra ve oynanan lig maçı sayısı (kupa ateşi sıraya ancak maç oynandıysa bakar). */
export async function generalStandings(
  db: Db,
  season: number,
): Promise<Map<string, { position: number; played: number }>> {
  const map = await divisionMapOf(db, season);
  if (!map) {
    return new Map(
      (await divisionTable(db, season, null)).map((r) => [
        r.clubId,
        { position: r.position, played: r.played },
      ]),
    );
  }
  const top = await divisionTable(db, season, "super");
  const bottom = await divisionTable(db, season, "first");
  return new Map([
    ...top.map((r) => [r.clubId, { position: r.position, played: r.played }] as const),
    ...bottom.map(
      (r) => [r.clubId, { position: top.length + r.position, played: r.played }] as const,
    ),
  ]);
}

const PLAYOFF_ROUND = 1;

/** Sezonun play-off maçı (varsa). */
async function playoffFixture(db: Db, season: number) {
  const [row] = await db
    .select({ fixture: fixtures, match: matches })
    .from(fixtures)
    .leftJoin(matches, eq(matches.fixtureId, fixtures.id))
    .where(and(eq(fixtures.season, season), eq(fixtures.competition, "playoff")));
  return row ?? null;
}

function winnerOf(row: NonNullable<Awaited<ReturnType<typeof playoffFixture>>>): string | null {
  const { fixture, match } = row;
  if (fixture.status !== "played" || !match) return null;
  if (match.homeScore !== match.awayScore) {
    return match.homeScore > match.awayScore ? fixture.homeClubId : fixture.awayClubId;
  }
  if (match.penaltiesHome !== null && match.penaltiesAway !== null) {
    return match.penaltiesHome > match.penaltiesAway ? fixture.homeClubId : fixture.awayClubId;
  }
  return null;
}

async function leagueFinished(db: Db, season: number): Promise<boolean> {
  const [row] = await db
    .select({
      open: sql<number>`count(*) filter (where ${unfinished()})::int`,
      n: sql<number>`count(*)::int`,
    })
    .from(fixtures)
    .where(and(eq(fixtures.season, season), leagueOnly()));
  return (row?.n ?? 0) > 0 && row?.open === 0;
}

/** Sezonun lig yapısı (shared `LeagueStructure`). */
export async function leagueStructure(db: Db, season?: number): Promise<LeagueStructure> {
  const target =
    season ??
    (
      await db
        .select({ season: max(fixtures.season) })
        .from(fixtures)
        .where(realSeason())
    )[0]?.season ??
    1;
  const rules = await divisionRules(db);
  const map = await divisionMapOf(db, target);
  if (!map) {
    const ids = [
      ...new Set(
        (
          await db
            .select({ home: fixtures.homeClubId, away: fixtures.awayClubId })
            .from(fixtures)
            .where(and(eq(fixtures.season, target), leagueOnly()))
        ).flatMap((r) => [r.home, r.away]),
      ),
    ];
    const clubIds =
      ids.length > 0
        ? ids
        : (await db.select({ id: clubs.id }).from(clubs).where(activeClub())).map((c) => c.id);
    return {
      season: target,
      divisions: [{ division: "super", clubIds }],
      rules,
      playoff: null,
    };
  }
  const of = (d: Division) => [...map].filter(([, v]) => v === d).map(([id]) => id);
  let playoff: LeagueStructure["playoff"] = null;
  if (await leagueFinished(db, target)) {
    const superOrder = (await divisionTable(db, target, "super")).map((r) => r.clubId);
    const firstOrder = (await divisionTable(db, target, "first")).map((r) => r.clubId);
    const moves = divisionMoves(superOrder, firstOrder, rules);
    if (moves.playoff) {
      const row = await playoffFixture(db, target);
      playoff = {
        fixtureId: row?.fixture.id ?? null,
        superClubId: moves.playoff.superClubId,
        firstClubId: moves.playoff.firstClubId,
        winnerClubId: row ? winnerOf(row) : null,
      };
    }
  }
  return {
    season: target,
    divisions: [
      { division: "super", clubIds: of("super") },
      { division: "first", clubIds: of("first") },
    ],
    rules,
    playoff,
  };
}

/**
 * Maç günü işi: iki ligli sezonda lig maçları bitince play-off maçını kurar (bir kez). Maç, kilit
 * süresi tanınarak sonraki lig maç gününe konur. Kurulan maçın kimliğini döner.
 */
export async function scheduleDuePlayoff(db: Db, now: Date): Promise<string | null> {
  const [last] = await db
    .select({ season: max(fixtures.season) })
    .from(fixtures)
    .where(realSeason());
  const season = last?.season;
  if (season == null || !(await divisionMapOf(db, season))) return null;
  if (!(await leagueFinished(db, season)) || (await playoffFixture(db, season))) return null;
  // İptal edilen ligde küme düşme ve play-off olmaz.
  if (await seasonCancelled(db, season)) return null;
  const rules = await divisionRules(db);
  const superOrder = (await divisionTable(db, season, "super")).map((r) => r.clubId);
  const firstOrder = (await divisionTable(db, season, "first")).map((r) => r.clubId);
  const pair = divisionMoves(superOrder, firstOrder, rules).playoff;
  if (!pair) return null;

  const [lastMatch] = await db
    .select({ at: max(fixtures.scheduledAt) })
    .from(fixtures)
    .where(and(eq(fixtures.season, season), leagueOnly()));
  const lockMinutes = await getSetting(db, "league.tacticLockMinutes");
  const earliest = new Date(
    Math.max(lastMatch?.at?.getTime() ?? 0, now.getTime() + (lockMinutes + 60) * 60_000),
  );
  const scheduledAt = cronParser
    .parseExpression(await getSetting(db, "league.matchdayCron"), {
      currentDate: earliest,
      tz: await getSetting(db, "league.timezone"),
    })
    .next()
    .toDate();
  const seed = generateMatchSeed();
  const inserted = await db
    .insert(fixtures)
    .values({
      season,
      round: PLAYOFF_ROUND,
      competition: "playoff",
      homeClubId: pair.superClubId,
      awayClubId: pair.firstClubId,
      scheduledAt,
      seed,
      seedHash: hashSeed(seed),
    })
    .onConflictDoNothing()
    .returning({ id: fixtures.id });
  return inserted[0]?.id ?? null;
}

/** Kilitte: play-off maçının motor ayarları (tarafsız saha, uzatma ve penaltı). */
export async function playoffMatchConfig(db: Db): Promise<Partial<EngineConfig>> {
  return {
    extraTimeSeconds: (await getSetting(db, "cup.extraTimeMinutes")) * 60,
    penaltyShootout: true,
    homeAdvantage: 0,
  };
}

/**
 * Yeni sezon formunun önerisi: içinde bulunulan sezon iki ligse düşme-çıkma ve play-off sonucu
 * (lig iptal edildiyse herkes ligini korur), tek ligse puan tablosunun üst yarısı Süper Lig'e. Lige
 * yeni giren kulüpler 1. Lig'e.
 */
export async function seasonPlan(db: Db): Promise<SeasonPlan> {
  const [last] = await db
    .select({ season: max(fixtures.season) })
    .from(fixtures)
    .where(realSeason());
  const current = last?.season ?? null;
  const all = (await db.select({ id: clubs.id }).from(clubs).where(activeClub())).map((c) => c.id);
  // Sezon numarası ve bot sayısı seçimi (GAME_DESIGN › Yeni sezonun numarası).
  const choices = {
    reusableFrom: await reusableFrom(db),
    clubCount: all.length,
    maxClubs: await getSetting(db, "league.maxClubs"),
  };
  const suggested: DivisionMap = {};
  if (current === null) {
    // Hiç sezon yok: kulüp sırası belirsiz; ilk yarı Süper Lig.
    all.forEach((id, i) => (suggested[id] = i < Math.ceil(all.length / 2) ? "super" : "first"));
    return { season: 1, suggested, basis: "standings", ...choices };
  }
  const map = await divisionMapOf(db, current);
  if (map && (await seasonCancelled(db, current))) {
    // İptal edilen ligde düşme-çıkma yok: herkes ligini korur (GAME_DESIGN › Ligi iptal et).
    for (const [id, division] of map) suggested[id] = division;
  } else if (map) {
    const rules = await divisionRules(db);
    const superOrder = (await divisionTable(db, current, "super")).map((r) => r.clubId);
    const firstOrder = (await divisionTable(db, current, "first")).map((r) => r.clubId);
    const row = await playoffFixture(db, current);
    Object.assign(
      suggested,
      nextSeasonDivisions(superOrder, firstOrder, rules, row ? winnerOf(row) : null),
    );
  } else {
    const order = (await divisionTable(db, current, null)).map((r) => r.clubId);
    const top = Math.ceil(order.length / 2);
    order.forEach((id, i) => (suggested[id] = i < top ? "super" : "first"));
  }
  for (const id of all) if (!(id in suggested)) suggested[id] = "first";
  for (const id of Object.keys(suggested)) if (!all.includes(id)) delete suggested[id];
  return { season: current + 1, suggested, basis: map ? "moves" : "standings", ...choices };
}

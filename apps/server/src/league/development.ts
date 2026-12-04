import {
  Rng,
  developPlayer,
  minutesPlayed,
  type DevelopmentRules,
  type PlayingTime,
} from "@kagz/engine";
import { and, asc, eq, inArray, isNotNull, lte, sql } from "drizzle-orm";
import { inActiveClub } from "../db/active-clubs";
import type { Db } from "../db/client";
import {
  clubs,
  developmentRuns,
  fixtures,
  matchEvents,
  matches,
  playerHistory,
  players,
  youthMatches,
} from "../db/schema";
import { developmentMultipliers } from "../domain/coach-effects";
import { secretSeed } from "../domain/secret-seed";
import { getSetting } from "../settings/service";
import { coachAttributesByClub, coachDevelopmentRules } from "./coach-effects";
import { currentSeason } from "./service";
import { leagueOnly } from "./competition";
import { unfinished } from "./fixture-status";

/** Süre faktörü (S) kaç maça bakar: GAME_DESIGN "son 4 hafta". */
const MINUTES_WINDOW = 4;
const HISTORY_BATCH = 200;

/** Gelişim sayıları (`settings` › `development.*`, `training.*`). */
export async function developmentRules(db: Db): Promise<DevelopmentRules> {
  return {
    ageBase: {
      young: await getSetting(db, "development.ageBase.young"),
      mid: await getSetting(db, "development.ageBase.mid"),
      late: await getSetting(db, "development.ageBase.late"),
    },
    focusMultiplier: await getSetting(db, "training.focusMultiplier"),
    otherMultiplier: await getSetting(db, "training.otherMultiplier"),
    minutesFactor: {
      regular: 1,
      partial: await getSetting(db, "development.minutes.partialFactor"),
      none: await getSetting(db, "development.minutes.noneFactor"),
    },
    personality: {
      ambitious: await getSetting(db, "development.personality.ambitious"),
      professional: await getSetting(db, "development.personality.professional"),
      mediaDarling: await getSetting(db, "development.personality.mediaDarling"),
      lazy: await getSetting(db, "development.personality.lazy"),
    },
    noise: await getSetting(db, "development.noise"),
    secondaryShare: await getSetting(db, "development.secondaryShare"),
  };
}

/** Oynanan dakikaların oranından oynama durumu (S faktörünün girdisi). */
export function playingTime(minutes: number, available: number, regularShare: number): PlayingTime {
  if (minutes <= 0 || available <= 0) return "none";
  return minutes / available >= regularShare ? "regular" : "partial";
}

/**
 * Kulüplerin son `MINUTES_WINDOW` maçında (bu sezon, `week`'e kadar) oyuncu başına oynanan dakika
 * ve kulübün oynadığı maç sayısı. Hükmen maç sayılmaz: oynanmadı, kimse dakika almadı.
 */
export async function recentMinutes(tx: Db, season: number, week: number, window = MINUTES_WINDOW) {
  const played = await tx
    .select({ id: fixtures.id, home: fixtures.homeClubId, away: fixtures.awayClubId })
    .from(fixtures)
    .where(
      and(
        eq(fixtures.season, season),
        leagueOnly(),
        eq(fixtures.status, "played"),
        eq(fixtures.forfeit, false),
        lte(fixtures.round, week),
      ),
    )
    .orderBy(sql`${fixtures.round} desc`, sql`${fixtures.scheduledAt} desc`);
  const matchesOf = new Map<string, string[]>();
  for (const f of played) {
    for (const clubId of [f.home, f.away]) {
      const list = matchesOf.get(clubId) ?? [];
      if (list.length < window) list.push(f.id);
      matchesOf.set(clubId, list);
    }
  }
  const needed = [...new Set([...matchesOf.values()].flat())];
  const minutesIn = new Map<string, Record<string, number>>();
  /** PAF maçı da oynanmış fikstürler. */
  const withYouth = new Set<string>();
  if (needed.length > 0) {
    const lineups = await tx
      .select({ fixtureId: matches.fixtureId, lineups: matches.lineups })
      .from(matches)
      .where(inArray(matches.fixtureId, needed));
    const events = await tx
      .select({
        fixtureId: matchEvents.fixtureId,
        type: matchEvents.type,
        minute: matchEvents.minute,
        side: matchEvents.side,
        playerId: matchEvents.playerId,
        targetPlayerId: matchEvents.targetPlayerId,
      })
      .from(matchEvents)
      .where(
        and(
          inArray(matchEvents.fixtureId, needed),
          inArray(matchEvents.type, ["substitution", "redCard"]),
        ),
      )
      .orderBy(asc(matchEvents.fixtureId), asc(matchEvents.seq));
    for (const m of lineups) {
      minutesIn.set(
        m.fixtureId,
        minutesPlayed(
          events.filter((e) => e.fixtureId === m.fixtureId) as Parameters<typeof minutesPlayed>[0],
          m.lineups,
        ),
      );
    }
    // PAF maçlarındaki dakikalar da sayılır (GAME_DESIGN: "A takımda ya da PAF'ta düzenli oynayan").
    const youth = await tx
      .select({ fixtureId: youthMatches.fixtureId, minutes: youthMatches.minutes })
      .from(youthMatches)
      .where(inArray(youthMatches.fixtureId, needed));
    for (const m of youth) {
      withYouth.add(m.fixtureId);
      const merged = { ...(minutesIn.get(m.fixtureId) ?? {}) };
      for (const [playerId, played] of Object.entries(m.minutes)) {
        merged[playerId] = (merged[playerId] ?? 0) + played;
      }
      minutesIn.set(m.fixtureId, merged);
    }
  }
  return {
    /** Oyuncunun, kulübünün son maçlarında oynadığı toplam dakika. */
    minutes: (clubId: string, playerId: string) =>
      (matchesOf.get(clubId) ?? []).reduce(
        (sum, id) => sum + (minutesIn.get(id)?.[playerId] ?? 0),
        0,
      ),
    /** Kulübün bakılan maçlarındaki toplam süre (dakika). */
    available: (clubId: string) => (matchesOf.get(clubId)?.length ?? 0) * 90,
    /** Kulübün bakılan maçlarında PAF maçı oynanmış mı? (Oynanmadıysa PAF süresi ölçülemez.) */
    hasYouthMatches: (clubId: string) =>
      (matchesOf.get(clubId) ?? []).some((id) => withYouth.has(id)),
  };
}

/** Aynı anda iki işçi aynı haftayı işlemesin (transaction boyunca tutulan danışma kilidi). */
export const DEVELOPMENT_LOCK = 7_210_003;

/**
 * Bir haftanın gelişimini uygular (GAME_DESIGN › Gelişim; formül motorda, `developPlayer`).
 * Kulübü olan her oyuncu (A takım ve PAF) için: yaş tabanı, GK, kulübün antrenman odağı, son
 * maçlardaki süre ve küçük bir sapma. Sonuç oyuncuya ve `player_history`'ye yazılır.
 *
 * Aynı hafta ikinci kez çağrılırsa hiçbir şey yapmaz (`development_runs`). Sapma, sezon + hafta +
 * oyuncudan türetilen tohumla üretilir: aynı hafta aynı girdiyle her zaman aynı sonucu verir.
 *
 * @returns Gelişimi hesaplanan oyuncu sayısı; hafta daha önce işlendiyse null.
 */
export async function runWeeklyDevelopment(
  db: Db,
  season: number,
  week: number,
  now = new Date(),
): Promise<number | null> {
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await tx.execute(sql`select pg_advisory_xact_lock(${DEVELOPMENT_LOCK})`);
    const [done] = await tx
      .select({ week: developmentRuns.week })
      .from(developmentRuns)
      .where(and(eq(developmentRuns.season, season), eq(developmentRuns.week, week)));
    if (done) return null;

    const rules = await developmentRules(tx);
    const regularShare = await getSetting(tx, "development.minutes.regularShare");
    const recent = await recentMinutes(tx, season, week);
    const focusOf = new Map(
      (
        await tx
          .select({ id: clubs.id, focus: clubs.trainingFocus, youth: clubs.youthTrainingFocus })
          .from(clubs)
      ).map((c) => [c.id, c]),
    );
    // T: kulübün antrenörünün antrenman özellikleri (antrenörsüz nötr).
    const coachOf = await coachAttributesByClub(tx);
    const coachRules = await coachDevelopmentRules(tx);
    const rows = await tx
      .select()
      .from(players)
      // Çöp kutusundaki kulübün oyuncuları donar (gelişmez).
      .where(and(isNotNull(players.clubId), inActiveClub(tx)))
      .orderBy(asc(players.id));

    const history: (typeof playerHistory.$inferInsert)[] = [];
    for (const row of rows) {
      const clubId = row.clubId!;
      const first = row.squad === "first";
      const result = developPlayer(
        {
          age: row.age,
          position: row.position,
          attributes: row.attributes,
          progress: row.attributeProgress,
          potential: row.potential,
          growthRate: row.growthRate,
          personality: row.personality,
        },
        {
          // PAF'ın kendi antrenman odağı vardır (Halit kararı). Süre: A takım ve PAF maçlarındaki
          // dakikaların toplamı; PAF maçı henüz oynanmadıysa PAF oyuncusu düzenli oynuyor sayılır.
          focus: (first ? focusOf.get(clubId)?.focus : focusOf.get(clubId)?.youth) ?? "balanced",
          playingTime:
            first || recent.hasYouthMatches(clubId)
              ? playingTime(recent.minutes(clubId, row.id), recent.available(clubId), regularShare)
              : "regular",
          coach: developmentMultipliers(coachOf.get(clubId) ?? null, row.age, coachRules),
        },
        rules,
        new Rng(secretSeed(`kagz-development:${season}:${week}:${row.id}`)),
      );
      await tx
        .update(players)
        .set({
          attributes: result.attributes,
          attributeProgress: result.progress,
          currentAbility: result.currentAbility,
          // MY hiçbir zaman PO'yu geçmez; eski verideki tutarsızlığa karşı PO da en az MY olur.
          potential: Math.max(row.potential, result.currentAbility),
          updatedAt: now,
        })
        .where(eq(players.id, row.id));
      history.push({
        playerId: row.id,
        season,
        week,
        currentAbility: result.currentAbility,
        attributes: result.attributes,
      });
    }
    for (let i = 0; i < history.length; i += HISTORY_BATCH) {
      await tx.insert(playerHistory).values(history.slice(i, i + HISTORY_BATCH));
    }
    await tx.insert(developmentRuns).values({ season, week, players: rows.length, ranAt: now });
    return rows.length;
  });
}

/**
 * İçinde bulunulan sezonda bütün maçları oynanmış ama gelişimi henüz hesaplanmamış haftaları sırayla
 * işler (maç günü işi her çalışmada çağırır). Ertelenen maçı olan hafta, o maç oynanınca işlenir.
 *
 * @returns İşlenen haftalar.
 */
export async function runDueDevelopment(db: Db, now = new Date()): Promise<number[]> {
  const season = await currentSeason(db);
  const rounds = await db
    .select({
      round: fixtures.round,
      open: sql<number>`count(*) filter (where ${unfinished()})::int`,
    })
    .from(fixtures)
    .where(and(eq(fixtures.season, season), leagueOnly()))
    .groupBy(fixtures.round)
    .orderBy(asc(fixtures.round));
  const complete = rounds.filter((r) => r.open === 0).map((r) => r.round);
  if (complete.length === 0) return [];
  const ran = new Set(
    (
      await db
        .select({ week: developmentRuns.week })
        .from(developmentRuns)
        .where(eq(developmentRuns.season, season))
    ).map((r) => r.week),
  );
  const done: number[] = [];
  for (const week of complete) {
    if (ran.has(week)) continue;
    if ((await runWeeklyDevelopment(db, season, week, now)) !== null) done.push(week);
  }
  return done;
}

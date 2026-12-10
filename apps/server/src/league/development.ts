import {
  Rng,
  developPlayer,
  minutesPlayed,
  type DevelopmentRules,
  type PlayingTime,
} from "@kagz/engine";
import {
  attributeDiff,
  visibleAttributes,
  type Attributes,
  type MatchRatings,
  type TrainingRates,
  type TrainingReport,
  type TrainingReportEntry,
} from "@kagz/shared";
import { and, asc, desc, eq, inArray, isNotNull, lte, sql } from "drizzle-orm";
import { inActiveClub } from "../db/active-clubs";
import type { Db } from "../db/client";
import {
  clubs,
  developmentDays,
  developmentRuns,
  fixtures,
  matchEvents,
  matches,
  playerHistory,
  players,
  youthMatches,
} from "../db/schema";
import { developmentMultipliers } from "../domain/coach-effects";
import { daysBetween, localDay, localHour } from "../domain/local-time";
import { secretSeed } from "../domain/secret-seed";
import { getSetting } from "../settings/service";
import { runAttributeTrainingDay } from "./attribute-training";
import { coachAttributesByClub, coachDevelopmentRules } from "./coach-effects";
import { currentSeason } from "./service";
import { leagueOnly } from "./competition";
import { unfinished } from "./fixture-status";
import { isInjured } from "../domain/discipline";

/** Süre faktörü (S) kaç maça bakar: GAME_DESIGN "son 4 hafta". */
const MINUTES_WINDOW = 4;
const HISTORY_BATCH = 200;

/** Antrenman odağının çarpanları (ekranda çalışma oranı olarak; A takım ve PAF aynı). */
export async function trainingRates(db: Db): Promise<TrainingRates> {
  return {
    focus: await getSetting(db, "training.focusMultiplier"),
    other: await getSetting(db, "training.otherMultiplier"),
  };
}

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
      standard: await getSetting(db, "development.personality.standard"),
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
 * Kulüplerin son `MINUTES_WINDOW` maçında (bu sezon, `week`'e kadar; null ise bütün oynanmışlar)
 * oyuncu başına oynanan dakika ve kulübün oynadığı maç sayısı. Hükmen maç sayılmaz: oynanmadı,
 * kimse dakika almadı.
 */
export async function recentMinutes(
  tx: Db,
  season: number,
  week: number | null,
  window = MINUTES_WINDOW,
) {
  const played = await tx
    .select({ id: fixtures.id, home: fixtures.homeClubId, away: fixtures.awayClubId })
    .from(fixtures)
    .where(
      and(
        eq(fixtures.season, season),
        leagueOnly(),
        eq(fixtures.status, "played"),
        eq(fixtures.forfeit, false),
        week === null ? undefined : lte(fixtures.round, week),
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
  /** Fikstür → oyuncu → maç puanı (motor 0.6.0+; eski maçta yok). */
  const ratingsIn = new Map<string, Map<string, number>>();
  /** PAF maçı da oynanmış fikstürler. */
  const withYouth = new Set<string>();
  if (needed.length > 0) {
    const lineups = await tx
      .select({ fixtureId: matches.fixtureId, lineups: matches.lineups, ratings: matches.ratings })
      .from(matches)
      .where(inArray(matches.fixtureId, needed));
    for (const m of lineups) {
      const r = m.ratings as MatchRatings | null;
      if (!r) continue;
      ratingsIn.set(
        m.fixtureId,
        new Map([...r.home, ...r.away].map((x) => [x.playerId, x.rating])),
      );
    }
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
    /** Oyuncunun, kulübünün son maçlarında aldığı maç puanları (puanlı maçlar). */
    ratings: (clubId: string, playerId: string): number[] =>
      (matchesOf.get(clubId) ?? []).flatMap((id) => {
        const r = ratingsIn.get(id)?.get(playerId);
        return r === undefined ? [] : [r];
      }),
    /** Kulübün bakılan maçlarında PAF maçı oynanmış mı? (Oynanmadıysa PAF süresi ölçülemez.) */
    hasYouthMatches: (clubId: string) =>
      (matchesOf.get(clubId) ?? []).some((id) => withYouth.has(id)),
  };
}

/** Maç puanı çarpanı ayarı (`settings` › `development.ratingEffect`). */
export interface RatingEffect {
  neutral: number;
  perPoint: number;
  min: number;
  max: number;
}

/**
 * Maç puanı çarpanı (GAME_DESIGN › Günlük gelişim): kulübün son 4 lig maçında aldığı puanların
 * ortalaması `neutral`'dan her 1 puan yukarıda `perPoint` kadar hızlı, aşağıda o kadar yavaş;
 * `min`–`max` arası. Puanı olmayan (oynamayan, PAF) 1.
 */
export function ratingFactor(ratings: readonly number[], rules: RatingEffect): number {
  if (ratings.length === 0) return 1;
  const average = ratings.reduce((sum, r) => sum + r, 0) / ratings.length;
  return Math.min(rules.max, Math.max(rules.min, 1 + (average - rules.neutral) * rules.perPoint));
}

/** Aynı anda iki işçi aynı adımı işlemesin (transaction boyunca tutulan danışma kilidi). */
export const DEVELOPMENT_LOCK = 7_210_003;

interface DevelopmentStep {
  season: number;
  /** Kayıtlara yazılan lig haftası (haftalıkta işlenen hafta, günlükte tamamlanmış son hafta). */
  week: number;
  /** Günlük gelişimin günü; haftalıkta null. */
  day: string | null;
  /** Bir haftalık gelişimin ne kadarı (haftalıkta 1). */
  scale: number;
  /** Sapma tohumunun anahtarı: aynı adım aynı girdiyle her zaman aynı sonucu verir. */
  seed: string;
  /** Son maçlar bu haftaya kadar sayılır; null: bütün oynanmış maçlar (günlük gelişim). */
  upToWeek: number | null;
  /** Günlük antrenman: sakat oyuncu atlanır (haftalık ve sezon sonu kalanında herkes işlenir). */
  skipInjured?: boolean;
}

/**
 * Bir gelişim adımını uygular (GAME_DESIGN › Gelişim; formül motorda, `developPlayer`). Kulübü
 * olan her oyuncu (A takım ve PAF) için: yaş tabanı, GK, kulübün antrenman odağı, son maçlardaki
 * süre, maç puanı, antrenör ve küçük bir sapma; hepsi adımın payıyla (`scale`). Sonuç oyuncuya ve
 * `player_history`'ye yazılır. Kilidi ve tekrar kontrolünü çağıran yapar.
 *
 * @returns Gelişimi hesaplanan oyuncu sayısı.
 */
async function developStep(tx: Db, step: DevelopmentStep, now: Date): Promise<number> {
  const rules = await developmentRules(tx);
  const regularShare = await getSetting(tx, "development.minutes.regularShare");
  const ratingEffect = await getSetting(tx, "development.ratingEffect");
  const recent = await recentMinutes(tx, step.season, step.upToWeek);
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
  let developed = 0;
  for (const row of rows) {
    // Sakat oyuncu antrenman yapmaz: o günün gelişimi işlenmez (Halit kararı, 2026-12-06).
    if (step.skipInjured && isInjured(row.injuredUntil, now)) continue;
    developed++;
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
        form: ratingFactor(recent.ratings(clubId, row.id), ratingEffect),
        scale: step.scale,
      },
      rules,
      new Rng(secretSeed(`kagz-development:${step.seed}:${row.id}`)),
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
      season: step.season,
      week: step.week,
      day: step.day,
      currentAbility: result.currentAbility,
      // Kayıt görünen değerleri tutar (tam puan + ara puan): rapor ve gelişim okları ekrandaki
      // sayıların farkını gösterir.
      attributes: visibleAttributes(result.attributes, result.progress),
    });
  }
  for (let i = 0; i < history.length; i += HISTORY_BATCH) {
    await tx.insert(playerHistory).values(history.slice(i, i + HISTORY_BATCH));
  }
  return developed;
}

/**
 * Bir haftanın gelişimini tam hafta olarak uygular (günlük gelişimden önceki düzen; testler ve
 * eski sezonlar). Aynı hafta ikinci kez çağrılırsa hiçbir şey yapmaz (`development_runs`).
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
    const count = await developStep(
      tx,
      { season, week, day: null, scale: 1, seed: `${season}:${week}`, upToWeek: week },
      now,
    );
    await tx.insert(developmentRuns).values({ season, week, players: count, ranAt: now });
    return count;
  });
}

/** Sezonun gelişim durumu: kaç lig haftası var, kaçı gelişim olarak işlendi, takvim. */
async function seasonProgress(tx: Db, season: number, timeZone: string) {
  const rounds = await tx
    .select({
      round: fixtures.round,
      open: sql<number>`count(*) filter (where ${unfinished()})::int`,
      first: sql<Date>`min(${fixtures.scheduledAt})`,
      last: sql<Date>`max(${fixtures.scheduledAt})`,
    })
    .from(fixtures)
    .where(and(eq(fixtures.season, season), leagueOnly()))
    .groupBy(fixtures.round)
    .orderBy(asc(fixtures.round));
  if (rounds.length === 0) return null;
  const [weekly] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(developmentRuns)
    .where(eq(developmentRuns.season, season));
  const [daily] = await tx
    .select({ sum: sql<number>`coalesce(sum(${developmentDays.scale}), 0)::float8` })
    .from(developmentDays)
    .where(eq(developmentDays.season, season));
  const times = rounds.flatMap((r) => [new Date(r.first).getTime(), new Date(r.last).getTime()]);
  return {
    /** Gelişime sayılan lig haftası sayısı (sezonun toplam haftalık gelişimi). */
    weeks: rounds.length,
    /** Şimdiye kadar işlenen: tam haftalar + günlerin payları. */
    credited: (weekly?.n ?? 0) + (daily?.sum ?? 0),
    /** Bütün maçları bitmiş son lig haftası (yoksa 0). */
    lastCompleteWeek: rounds.filter((r) => r.open === 0).reduce((m, r) => Math.max(m, r.round), 0),
    firstDay: localDay(new Date(Math.min(...times)), timeZone),
    lastDay: localDay(new Date(Math.max(...times)), timeZone),
  };
}

/** Kalan haftalık gelişim bu kadar küçükse bitti sayılır (kayan nokta artığı). */
const EPSILON = 1e-6;

/**
 * Günlük gelişim (GAME_DESIGN › Günlük gelişim): sezonun ilk maç gününden sonraki her gün, lig
 * saatiyle `development.dailyHour`'da bir kez işlenir. Sezonun henüz işlenmemiş haftalık gelişimi
 * kalan günlere (bugünden son maç gününe kadar) eşit bölünür: takvim değişse, sunucu bir gün
 * çalışmasa da sezonun toplam gelişimi aynı kalır. Aynı gün ikinci kez çağrılırsa hiçbir şey
 * yapmaz (`development_days`).
 *
 * @returns Gelişimi hesaplanan oyuncu sayısı; bugün işlenmeyecekse ya da işlendiyse null.
 */
export async function runDailyDevelopment(
  db: Db,
  season: number,
  now = new Date(),
): Promise<number | null> {
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await tx.execute(sql`select pg_advisory_xact_lock(${DEVELOPMENT_LOCK})`);
    const timeZone = await getSetting(tx, "league.timezone");
    if (localHour(now, timeZone) < (await getSetting(tx, "development.dailyHour"))) return null;
    const day = localDay(now, timeZone);
    const [done] = await tx
      .select({ day: developmentDays.day })
      .from(developmentDays)
      .where(and(eq(developmentDays.season, season), eq(developmentDays.day, day)));
    if (done) return null;
    const progress = await seasonProgress(tx, season, timeZone);
    // Sezon ilk maç gününden sonra başlar; hafta kalmadıysa (sezon bitti) bir şey yapılmaz.
    if (!progress || day <= progress.firstDay) return null;
    const remaining = progress.weeks - progress.credited;
    if (remaining <= EPSILON) return null;
    const daysLeft = Math.max(1, daysBetween(day, progress.lastDay) + 1);
    const scale = remaining / daysLeft;
    // Özellik antrenmanı önce: biten antrenmanın artışı günün kaydına (ve rapora) girsin.
    await runAttributeTrainingDay(tx, day, now);
    const count = await developStep(
      tx,
      {
        season,
        week: progress.lastCompleteWeek,
        day,
        scale,
        seed: `${season}:${day}`,
        upToWeek: null,
        skipInjured: true,
      },
      now,
    );
    await tx.insert(developmentDays).values({ season, day, scale, players: count, ranAt: now });
    return count;
  });
}

/**
 * Sezon kapanırken kalan gelişim (son gün çalışmadıysa ya da maçlar günlük saatten önce bittiyse):
 * işlenmemiş haftalık gelişim tek adımda uygulanır. Bugünün kaydı varsa payı ona eklenir.
 *
 * @returns Gelişimi hesaplanan oyuncu sayısı; kalan yoksa 0.
 */
export async function runRemainingDevelopment(
  tx: Db,
  season: number,
  now = new Date(),
): Promise<number> {
  await tx.execute(sql`select pg_advisory_xact_lock(${DEVELOPMENT_LOCK})`);
  const timeZone = await getSetting(tx, "league.timezone");
  const progress = await seasonProgress(tx, season, timeZone);
  if (!progress) return 0;
  const remaining = progress.weeks - progress.credited;
  if (remaining <= EPSILON) return 0;
  const day = localDay(now, timeZone);
  const count = await developStep(
    tx,
    {
      season,
      week: progress.lastCompleteWeek,
      day,
      scale: remaining,
      seed: `${season}:${day}:final`,
      upToWeek: null,
    },
    now,
  );
  await tx
    .insert(developmentDays)
    .values({ season, day, scale: remaining, players: count, ranAt: now })
    .onConflictDoUpdate({
      target: [developmentDays.season, developmentDays.day],
      set: { scale: sql`${developmentDays.scale} + ${remaining}`, ranAt: now },
    });
  return count;
}

/**
 * Maç günü işi her çalışmada çağırır: içinde bulunulan sezonun bugünkü günlük gelişimi henüz
 * işlenmediyse ve saati geldiyse işler.
 *
 * @returns İşlenen gün (YYYY-MM-DD) ya da boş liste.
 */
export async function runDueDevelopment(db: Db, now = new Date()): Promise<string[]> {
  const season = await currentSeason(db);
  const developed = await runDailyDevelopment(db, season, now);
  // Sezon dışında (ilk maç gününden önce, sezon arası) yalnızca özellik antrenmanı işler.
  await runDueAttributeTraining(db, now);
  if (developed === null) return [];
  return [localDay(now, await getSetting(db, "league.timezone"))];
}

/**
 * Özellik antrenmanı her gün, lig saatiyle `development.dailyHour`'da bir kez işler (kullanıcı
 * isteği, 2026-12-09: sezon başlamadan da ilerler). Günlük gelişim o gün zaten işlediyse bir şey
 * yapmaz.
 *
 * @returns İşlendiyse gün (YYYY-MM-DD), değilse null.
 */
export async function runDueAttributeTraining(db: Db, now = new Date()): Promise<string | null> {
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await tx.execute(sql`select pg_advisory_xact_lock(${DEVELOPMENT_LOCK})`);
    const timeZone = await getSetting(tx, "league.timezone");
    if (localHour(now, timeZone) < (await getSetting(tx, "development.dailyHour"))) return null;
    const day = localDay(now, timeZone);
    return (await runAttributeTrainingDay(tx, day, now)) ? day : null;
  });
}

/**
 * Günlük antrenman raporu (GAME_DESIGN › Günlük gelişim): kulübün oyuncularının son günlük
 * gelişimdeki görünen değişimi. O günün son kaydı, o günden önceki son kayıtla karşılaştırılır.
 */
export async function trainingReport(db: Db, clubId: string): Promise<TrainingReport> {
  const season = await currentSeason(db);
  const [last] = await db
    .select({ day: developmentDays.day })
    .from(developmentDays)
    .where(eq(developmentDays.season, season))
    .orderBy(desc(developmentDays.day))
    .limit(1);
  if (!last) return { clubId, day: null, trained: 0, players: [] };
  const roster = await db
    .select({
      id: players.id,
      firstName: players.firstName,
      lastName: players.lastName,
      position: players.position,
      squad: players.squad,
      currentAbility: players.currentAbility,
    })
    .from(players)
    .where(eq(players.clubId, clubId));
  if (roster.length === 0) return { clubId, day: last.day, trained: 0, players: [] };
  const ids = sql.join(
    roster.map((p) => sql`${p.id}::uuid`),
    sql`, `,
  );
  const rows = await db.execute<{
    player_id: string;
    attributes: Attributes;
    current_ability: number;
    prev_attributes: Attributes | null;
    prev_ability: number | null;
  }>(sql`
    with today as (
      select player_id, max(id) as last_id, min(id) as first_id
      from player_history
      where season = ${season} and day = ${last.day} and player_id in (${ids})
      group by player_id
    )
    select t.player_id, h.attributes, h.current_ability,
           p.attributes as prev_attributes, p.current_ability as prev_ability
    from today t
    join player_history h on h.id = t.last_id
    left join lateral (
      select x.attributes, x.current_ability from player_history x
      where x.player_id = t.player_id and x.id < t.first_id
      order by x.id desc limit 1
    ) p on true
  `);
  const byId = new Map(roster.map((p) => [p.id, p]));
  const entries: TrainingReportEntry[] = [];
  for (const r of rows) {
    const p = byId.get(r.player_id);
    if (!p || !r.prev_attributes || r.prev_ability === null) continue;
    const changes = attributeDiff(r.attributes, r.prev_attributes);
    const abilityChange = r.current_ability - r.prev_ability;
    if (abilityChange === 0 && Object.keys(changes).length === 0) continue;
    entries.push({
      playerId: p.id,
      firstName: p.firstName,
      lastName: p.lastName,
      position: p.position,
      squad: p.squad,
      currentAbility: p.currentAbility,
      abilityChange,
      changes,
    });
  }
  entries.sort(
    (a, b) =>
      b.abilityChange - a.abilityChange ||
      Object.values(b.changes).reduce((s, v) => s + v, 0) -
        Object.values(a.changes).reduce((s, v) => s + v, 0) ||
      a.lastName.localeCompare(b.lastName, "tr"),
  );
  return { clubId, day: last.day, trained: rows.length, players: entries };
}

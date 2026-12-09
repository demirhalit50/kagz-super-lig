import { createHash } from "node:crypto";
import { type Division, cupBracket, cupSchedule } from "@kagz/shared";
import cronParser from "cron-parser";
import { and, eq, gte, inArray, lt, max, ne, sql } from "drizzle-orm";
import { activeClub } from "../db/active-clubs";
import type { Db } from "../db/client";
import { clubs, cupRounds, cupTies, fixtures, seasons } from "../db/schema";
import { generateMatchSeed, hashSeed } from "../domain/commit-reveal";
import { type LateJoinPlan, type Leg, type UpcomingRound, planLateJoin } from "../domain/late-join";
import { HttpError } from "../http/errors";
import { getSetting } from "../settings/service";
import { leagueOnly } from "./competition";
import { nextCupSlot, scheduleCup } from "./cup";

/**
 * Sezon ortasında bekleyen kulüpleri lige alma (GAME_DESIGN › Admin paneli › Bekleyen kulüpleri
 * lige al). Takvimin kendisi saf planlayıcıdadır (`domain/late-join.ts`); burada veritabanından
 * okunur ve plan uygulanır.
 *
 * - Oynanmış, kilitlenmiş, iptal edilmiş ve kilidine yaklaşmış (`league.tacticLockMinutes` + 1 saat)
 *   maçlar yerinde kalır; sınırdan sonraki maçların numarası bunlardan sonra başlar (iptal edilmiş
 *   ileri tarihli maç gününde kalır, numarası değişir).
 * - Var olan maçlar silinmez: yeni kulübe yer açmak için kayan maç aynı maçtır (tohumu, iddiaları
 *   ve bağlı kayıtları kalır), yalnızca günü değişir.
 * - Hafta numaraları tarihe göre yeniden verilir: her maç günü (ek günler dahil) bir haftadır.
 * - Ek maç günü adayları `league.catchUpCron`: devre arasına ve bir kupa gününe
 *   `league.catchUpClashHours` saatten yakın olanlara konmaz.
 * - Kupa: 1. turun hiçbir maçı kilitlenmediyse kura bütün kulüplerle yeniden çekilir; yoksa yeni
 *   kulüp bu sezon kupaya giremez.
 */

export type LateJoinCup = "redraw" | "excluded" | "none";

export interface LateJoinPreview {
  /** Yerinde kalan son hafta (oynanmış ya da kilidine yaklaşmış). */
  playedRounds: number;
  extraMatchdays: number;
  extendedMatchdays: number;
  added: number;
  moved: number;
  previousEndsAt: Date;
  endsAt: Date;
  cup: LateJoinCup;
}

interface Prepared {
  preview: LateJoinPreview;
  plan: LateJoinPlan;
  earliest: Date;
  division: Division | null;
  /** Sezonun hafta günleri, hafta sırasıyla (kupa takvimi bunlara bağlıdır). */
  roundDates: Date[];
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** Devre arası: maç günleri arası bundan uzunsa o aralığa ek gün konmaz. */
const BREAK_GAP_MS = 8 * DAY_MS;
/** Yeniden numaralandırırken benzersizlik kuralına takılmamak için geçici hafta numarası. */
const TEMP_ROUND = 100_000;

function occurrences(cron: string, timezone: string, from: Date, until: Date, limit = 400) {
  const iterator = cronParser.parseExpression(cron, { currentDate: from, tz: timezone });
  const out: Date[] = [];
  while (out.length < limit) {
    const next = iterator.next().toDate();
    if (next.getTime() >= until.getTime()) break;
    out.push(next);
  }
  return out;
}

/**
 * Planı hesaplar, hiçbir şey yazmaz (önizleme de bunu kullanır). 409 `season_started`: ligin kalan
 * maçı yok (bekleyenler yeni sezonda girer).
 */
export async function prepareLateJoin(
  tx: Db,
  season: number,
  joining: readonly string[],
  divisions: Map<string, Division> | null,
  now: Date,
): Promise<Prepared> {
  const rows = await tx
    .select({
      id: fixtures.id,
      round: fixtures.round,
      home: fixtures.homeClubId,
      away: fixtures.awayClubId,
      at: fixtures.scheduledAt,
      status: fixtures.status,
      division: fixtures.division,
    })
    .from(fixtures)
    .where(and(eq(fixtures.season, season), leagueOnly()));
  const lockMinutes = await getSetting(tx, "league.tacticLockMinutes");
  let earliest = now.getTime() + (lockMinutes + 60) * 60_000;
  // Kilitli, yayındaki ve oynanmış maçlardan sonra (iptal edilen ileri tarihli maç sınır değildir).
  for (const row of rows) {
    if (["locked", "live", "played"].includes(row.status)) {
      earliest = Math.max(earliest, row.at.getTime() + 60_000);
    }
  }
  const movable = (row: (typeof rows)[number]) =>
    row.status === "scheduled" && row.at.getTime() >= earliest;
  if (!rows.some(movable)) {
    throw new HttpError(
      409,
      "season_started",
      "Ligin kalan maçı yok; bekleyen kulüpler yeni sezonda girer",
    );
  }

  const division: Division | null = divisions ? "first" : null;
  const inDivision = rows.filter((row) => (division ? row.division === division : true));
  const active = new Set(
    (await tx.select({ id: clubs.id }).from(clubs).where(activeClub())).map((c) => c.id),
  );
  const members = [
    ...new Set([...inDivision.flatMap((row) => [row.home, row.away]), ...joining]),
  ].filter((id) => active.has(id));

  const leg = (row: (typeof rows)[number]): Leg => ({ home: row.home, away: row.away, id: row.id });
  const ahead = (row: (typeof rows)[number]) => row.at.getTime() >= earliest;
  // İleri tarihli iptal edilmiş maç gününde kalır ve o gün iki kulübünü meşgul tutar.
  const upcomingByDate = new Map<number, Leg[]>();
  for (const row of inDivision.filter(ahead)) {
    const key = row.at.getTime();
    const l = movable(row) ? leg(row) : { ...leg(row), fixed: true };
    upcomingByDate.set(key, [...(upcomingByDate.get(key) ?? []), l]);
  }
  const upcoming: UpcomingRound[] = [...upcomingByDate.entries()]
    .sort(([a], [b]) => a - b)
    .map(([at, legs]) => ({ at: new Date(at), legs }));

  // Sezonun hafta günleri (bütün ligler): devre arası ve kupa takvimi bunlardan.
  const firstOfRound = new Map<number, number>();
  for (const row of rows) {
    const t = row.at.getTime();
    firstOfRound.set(row.round, Math.min(firstOfRound.get(row.round) ?? t, t));
  }
  const roundDates = [...firstOfRound.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, t]) => new Date(t));
  const leagueDays = [...new Set(rows.map((row) => row.at.getTime()))].sort((a, b) => a - b);
  const lastRegular = leagueDays.at(-1)!;
  const breaks: [number, number][] = [];
  for (let i = 1; i < leagueDays.length; i++) {
    if (leagueDays[i]! - leagueDays[i - 1]! > BREAK_GAP_MS) {
      breaks.push([leagueDays[i - 1]!, leagueDays[i]!]);
    }
  }

  const { cup, cupDates } = await cupPlan(tx, season, joining, roundDates, now);
  const clashMs = (await getSetting(tx, "league.catchUpClashHours")) * HOUR_MS;
  const timezone = await getSetting(tx, "league.timezone");
  const catchUpCron = await getSetting(tx, "league.catchUpCron");
  const usable = (at: Date) => {
    const t = at.getTime();
    return (
      t >= earliest &&
      !leagueDays.includes(t) &&
      !breaks.some(([a, b]) => t > a && t < b) &&
      !cupDates.some((c) => Math.abs(c.getTime() - t) < clashMs)
    );
  };
  const catchUpDates = occurrences(
    catchUpCron,
    timezone,
    new Date(earliest - 1),
    new Date(lastRegular),
  ).filter(usable);
  const extensionDates = [
    ...occurrences(
      catchUpCron,
      timezone,
      new Date(lastRegular),
      new Date(lastRegular + 365 * DAY_MS),
      200,
    ),
    ...occurrences(
      await getSetting(tx, "league.matchdayCron"),
      timezone,
      new Date(lastRegular),
      new Date(lastRegular + 365 * DAY_MS),
      200,
    ),
  ]
    .filter(usable)
    .sort((a, b) => a.getTime() - b.getTime())
    .filter((d, i, all) => i === 0 || d.getTime() !== all[i - 1]!.getTime());

  const [seasonRow] = await tx
    .select({ drawSeed: seasons.drawSeed })
    .from(seasons)
    .where(eq(seasons.season, season));
  const playedRounds = rows
    .filter((row) => !ahead(row))
    .reduce((m, row) => Math.max(m, row.round), 0);
  const seed = createHash("sha256")
    .update(
      [
        "kagz-late-join:v1",
        seasonRow?.drawSeed ?? `legacy:${season}`,
        [...joining].sort().join(","),
        playedRounds,
      ].join("|"),
    )
    .digest("hex");

  const plan = planLateJoin({
    clubs: members,
    played: inDivision.filter((row) => !ahead(row)).map(leg),
    upcoming,
    catchUpDates,
    extensionDates,
    seed,
  });
  const endsAt = Math.max(lastRegular, plan.rounds.at(-1)?.at.getTime() ?? 0);
  return {
    plan,
    earliest: new Date(earliest),
    division,
    roundDates,
    preview: {
      playedRounds,
      extraMatchdays: plan.extraMatchdays,
      extendedMatchdays: plan.extendedMatchdays,
      added: plan.added,
      moved: plan.moved,
      previousEndsAt: new Date(lastRegular),
      endsAt: new Date(endsAt),
      cup,
    },
  };
}

/**
 * Kupa kararı ve ek günlerin kaçınacağı kupa günleri. 1. turun bir maçı kilitlendiyse (oynandıysa,
 * iptal edildiyse) yeni kulüp bu sezon kupaya giremez; değilse kura bütün kulüplerle yeniden
 * çekilecektir ve günleri `scheduleCup`'ın vereceği günlerdir.
 */
async function cupPlan(
  tx: Db,
  season: number,
  joining: readonly string[],
  roundDates: readonly Date[],
  now: Date,
): Promise<{ cup: LateJoinCup; cupDates: Date[] }> {
  const rounds = await tx
    .select({ at: cupRounds.scheduledAt })
    .from(cupRounds)
    .where(eq(cupRounds.season, season));
  if (rounds.length === 0) return { cup: "none", cupDates: [] };
  const cupFixtures = await tx
    .select({ at: fixtures.scheduledAt, status: fixtures.status })
    .from(fixtures)
    .where(and(eq(fixtures.season, season), eq(fixtures.competition, "cup")));
  const started = cupFixtures.some((f) => f.status !== "scheduled");
  const existing = [...rounds.map((r) => r.at), ...cupFixtures.map((f) => f.at)];
  if (started || !(await getSetting(tx, "cup.enabled"))) {
    return { cup: "excluded", cupDates: existing };
  }
  const teams = (await cupEntrants(tx, season)).length + joining.length;
  if (teams < 2 || teams > 64) return { cup: "excluded", cupDates: existing };
  const after = cupSchedule(roundDates.length, cupBracket(teams).rounds.length);
  const lockMinutes = await getSetting(tx, "league.tacticLockMinutes");
  const soonest = new Date(now.getTime() + (lockMinutes + 60) * 60_000);
  const cupDates: Date[] = [];
  for (const [i, a] of after.entries()) {
    let at = await nextCupSlot(tx, roundDates[Math.min(a, roundDates.length) - 1]!);
    // 1. turun günü geçtiyse kura bir sonraki kupa gününe kayar (`drawRound`).
    if (i === 0 && at.getTime() < soonest.getTime()) at = await nextCupSlot(tx, soonest);
    cupDates.push(at);
  }
  return { cup: "redraw", cupDates };
}

/** Sezonun kupa kurasına giren kulüpler: sezonda oynayan etkin kulüpler. */
async function cupEntrants(tx: Db, season: number): Promise<string[]> {
  const rows = await tx
    .select({ home: fixtures.homeClubId, away: fixtures.awayClubId })
    .from(fixtures)
    .where(and(eq(fixtures.season, season), leagueOnly()));
  const active = new Set(
    (await tx.select({ id: clubs.id }).from(clubs).where(activeClub())).map((c) => c.id),
  );
  return [...new Set(rows.flatMap((r) => [r.home, r.away]))].filter((id) => active.has(id));
}

/**
 * Planı uygular: kayan maçların günü değişir, yeni maçlar eklenir, kalan maçların hafta numaraları
 * tarihe göre yeniden verilir, kupa (gerekiyorsa) yeniden çekilir. Lig ve kupa kilidi çağıranda.
 */
export async function applyLateJoin(
  tx: Db,
  season: number,
  joining: readonly string[],
  prepared: Prepared,
  now: Date,
): Promise<void> {
  const { plan, earliest, division, roundDates, preview } = prepared;
  // Kupaya girenler yeni maçlar eklenmeden önce okunur.
  const entrants = preview.cup === "redraw" ? await cupEntrants(tx, season) : [];

  // Sınırdan sonraki bütün lig maçları (iptal edilmiş ileri tarihli maçlar dahil: hafta numarası
  // çakışmasın) yeniden numaralanır.
  const renumbered = and(
    eq(fixtures.season, season),
    leagueOnly(),
    gte(fixtures.scheduledAt, earliest),
  );
  await tx
    .update(fixtures)
    .set({ round: sql`${fixtures.round} + ${TEMP_ROUND}` })
    .where(renumbered);

  let temp = TEMP_ROUND * 2;
  for (const round of plan.rounds) {
    const moved = round.legs.filter((leg) => leg.id !== undefined).map((leg) => leg.id!);
    if (moved.length > 0) {
      await tx
        .update(fixtures)
        .set({ scheduledAt: round.at })
        .where(and(inArray(fixtures.id, moved), ne(fixtures.scheduledAt, round.at)));
    }
    const fresh = round.legs.filter((leg) => leg.id === undefined);
    if (fresh.length > 0) {
      await tx.insert(fixtures).values(
        fresh.map((leg) => {
          const matchSeed = generateMatchSeed();
          return {
            season,
            round: temp++,
            division,
            homeClubId: leg.home,
            awayClubId: leg.away,
            scheduledAt: round.at,
            seed: matchSeed,
            seedHash: hashSeed(matchSeed),
          };
        }),
      );
    }
  }

  // Hafta numaraları: yerinde kalanlardan sonra, her maç günü bir hafta.
  const [fixed] = await tx
    .select({ round: max(fixtures.round) })
    .from(fixtures)
    .where(and(eq(fixtures.season, season), leagueOnly(), lt(fixtures.round, TEMP_ROUND)));
  const base = fixed?.round ?? 0;
  const pending = await tx
    .select({ id: fixtures.id, at: fixtures.scheduledAt })
    .from(fixtures)
    .where(renumbered);
  const days = [...new Set(pending.map((p) => p.at.getTime()))].sort((a, b) => a - b);
  const roundOf = (t: number) => base + days.indexOf(t) + 1;
  for (const day of days) {
    await tx
      .update(fixtures)
      .set({ round: roundOf(day) })
      .where(
        inArray(
          fixtures.id,
          pending.filter((p) => p.at.getTime() === day).map((p) => p.id),
        ),
      );
  }

  // Kupa turlarının "X. haftadan sonra" bilgisi yeni numaralara çevrilir.
  const newRound = (oldRound: number) => {
    const date = roundDates[oldRound - 1];
    if (!date || date.getTime() < earliest.getTime()) return oldRound;
    const t = date.getTime();
    return days.includes(t) ? roundOf(t) : oldRound;
  };
  if (preview.cup === "redraw") {
    await tx.delete(cupTies).where(eq(cupTies.season, season));
    await tx
      .delete(fixtures)
      .where(and(eq(fixtures.season, season), eq(fixtures.competition, "cup")));
    await tx.delete(cupRounds).where(eq(cupRounds.season, season));
    await scheduleCup(tx, season, [...entrants, ...joining], roundDates, now);
  }
  const cupRows = await tx
    .select({ position: cupRounds.position, after: cupRounds.afterLeagueRound })
    .from(cupRounds)
    .where(eq(cupRounds.season, season));
  for (const row of cupRows) {
    const next = newRound(row.after);
    if (next !== row.after) {
      await tx
        .update(cupRounds)
        .set({ afterLeagueRound: next })
        .where(and(eq(cupRounds.season, season), eq(cupRounds.position, row.position)));
    }
  }
}

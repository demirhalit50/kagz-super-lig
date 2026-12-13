import { and, eq, inArray } from "drizzle-orm";
import cronParser from "cron-parser";
import { writeAudit } from "../audit/audit";
import type { Db } from "../db/client";
import { cupRounds, cupTies, fixtures } from "../db/schema";
import type { User } from "@kagz/shared";
import { HttpError } from "../http/errors";
import { getSetting } from "../settings/service";
import { rescheduleWinterWindow } from "./auction";
import { leagueOnly, official } from "./competition";
import { nextCupSlot } from "./cup";
import { lockRunningSeason } from "./match-controls";

/**
 * Kalan lig maçlarını bugünkü takvime taşır (GAME_DESIGN › Lig ve sezon yapısı › Oyun haftası;
 * Halit kararı, 2026-12-13: sezon ortasında haftada birden haftada üç maç gününe geçiş).
 *
 * - Oynanmış, kilitli, yayındaki maçlar ve kilidine `league.tacticLockMinutes` + 1 saatten az kalmış
 *   maçlar yerinde kalır. Kalan her maç günü (o günün bütün maçları, iki ligde ikisi de) sırayla
 *   `league.matchdayCron`'un bir sonraki anına kayar; maçlar aynı maçtır (tohumu, iddiaları,
 *   kaydedilmiş taktikleri kalır), hafta numarası değişmez.
 * - Devre arası korunur: ikinci yarının ilk maç günü, ilk yarının son maç gününden en az
 *   `league.midSeasonBreakDays` gün sonradır.
 * - Henüz başlamamış kupa turları yeni lig haftasından sonraki ilk kupa anına (`cup.matchCron`)
 *   kayar; kurası çekilmiş turun maçları da. Henüz açılmamış kış transfer dönemi yeni devre arasına.
 * - Aynı güne düşen dostluk maçı taşınmaz; önizlemede sayısı yazar.
 */

type Actor = Pick<User, "id" | "email"> | null;

const DAY_MS = 86_400_000;
/** Yaz saati geçişinde bir gün 23 saat sürebilir. */
const DST_SLACK_MS = 2 * 3_600_000;
/** Dostluk maçı resmi maça bundan yakın olamaz (GAME_DESIGN › Dostluk maçı). */
const FRIENDLY_GAP_MS = 2 * 3_600_000;

export interface ReschedulePlan {
  /** Yerinde kalan maç günü sayısı. */
  keptMatchdays: number;
  /** Günü değişen maç günü ve maç sayısı. */
  movedMatchdays: number;
  moved: number;
  previousEndsAt: Date;
  endsAt: Date;
  cupRoundsMoved: number;
  /** Yeni lig günlerine 2 saatten yakın dostluk maçı (taşınmaz). */
  friendlyClashes: number;
  /** Eski gün → yeni gün (ms). */
  mapping: Map<number, number>;
  /** Bütün lig günleri yeni haliyle, sırayla (kupa ve kış dönemi bunlara bağlı). */
  dates: Date[];
  cupMoves: { position: number; at: Date }[];
}

/** Planı hesaplar, hiçbir şey yazmaz. 409 `nothing_to_move`: taşınacak lig maçı yok. */
export async function planReschedule(tx: Db, season: number, now: Date): Promise<ReschedulePlan> {
  const rows = await tx
    .select({
      id: fixtures.id,
      at: fixtures.scheduledAt,
      status: fixtures.status,
      home: fixtures.homeClubId,
      away: fixtures.awayClubId,
    })
    .from(fixtures)
    .where(and(eq(fixtures.season, season), leagueOnly()));
  const lockMinutes = await getSetting(tx, "league.tacticLockMinutes");
  let earliest = now.getTime() + (lockMinutes + 60) * 60_000;
  for (const r of rows) {
    if (["locked", "live", "played"].includes(r.status)) {
      earliest = Math.max(earliest, r.at.getTime() + 60_000);
    }
  }
  const days = [...new Set(rows.map((r) => r.at.getTime()))].sort((a, b) => a - b);
  const kept = days.filter((t) => t < earliest);
  const ahead = days.filter((t) => t >= earliest);
  if (ahead.length === 0) {
    throw new HttpError(409, "nothing_to_move", "Ligin taşınacak maçı yok");
  }

  const timezone = await getSetting(tx, "league.timezone");
  const breakDays = await getSetting(tx, "league.midSeasonBreakDays");
  // Devre arası: ilk yarının son günü `floor(n/2) - 1` (kış dönemiyle aynı hesap).
  const secondHalfStart = Math.floor(days.length / 2);
  const iterator = cronParser.parseExpression(await getSetting(tx, "league.matchdayCron"), {
    currentDate: new Date(Math.max(earliest, (kept.at(-1) ?? 0) + 60_000) - 1000),
    tz: timezone,
  });
  const next: number[] = [...kept];
  while (next.length < days.length) {
    const t = iterator.next().toDate().getTime();
    const prev = next.at(-1);
    if (next.length === secondHalfStart && prev !== undefined && next.length > 0) {
      if (t - prev < breakDays * DAY_MS - DST_SLACK_MS) continue;
    }
    next.push(t);
  }
  const mapping = new Map<number, number>();
  ahead.forEach((t, i) => mapping.set(t, next[kept.length + i]!));
  const changed = [...mapping].filter(([a, b]) => a !== b);
  const changedDays = new Set(changed.map(([a]) => a));
  const dates = next.map((t) => new Date(t));

  // Kupa: henüz hiçbir maçı başlamamış turlar yeni haftasından sonraki kupa anına.
  const rounds = await tx.select().from(cupRounds).where(eq(cupRounds.season, season));
  const cupFixtures = await tx
    .select({ position: cupTies.position, status: fixtures.status })
    .from(cupTies)
    .innerJoin(fixtures, eq(fixtures.id, cupTies.fixtureId))
    .where(eq(cupTies.season, season));
  const cupMoves: { position: number; at: Date }[] = [];
  let floor = 0;
  for (const round of [...rounds].sort((a, b) => a.position - b.position)) {
    const started = cupFixtures.some(
      (f) => f.position === round.position && f.status !== "scheduled",
    );
    const leagueDay = dates[Math.min(round.afterLeagueRound, dates.length) - 1];
    if (started || !leagueDay || round.scheduledAt.getTime() < earliest) {
      floor = Math.max(floor, round.scheduledAt.getTime());
      continue;
    }
    let at = await nextCupSlot(tx, new Date(Math.max(leagueDay.getTime(), floor, earliest)));
    if (at.getTime() <= floor) at = await nextCupSlot(tx, new Date(floor));
    floor = at.getTime();
    if (at.getTime() !== round.scheduledAt.getTime())
      cupMoves.push({ position: round.position, at });
  }

  // Yeni günlere 2 saatten yakın dostluk maçı (aynı kulüple).
  const friendlies = await tx
    .select({
      at: fixtures.scheduledAt,
      home: fixtures.homeClubId,
      away: fixtures.awayClubId,
    })
    .from(fixtures)
    .where(
      and(
        eq(fixtures.status, "scheduled"),
        inArray(fixtures.competition, ["friendly", "tournament"]),
      ),
    );
  const clubsOn = new Map<number, Set<string>>();
  for (const r of rows) {
    const t = mapping.get(r.at.getTime());
    if (t === undefined || !changedDays.has(r.at.getTime())) continue;
    const set = clubsOn.get(t) ?? new Set<string>();
    set.add(r.home).add(r.away);
    clubsOn.set(t, set);
  }
  const friendlyClashes = friendlies.filter((f) =>
    [...clubsOn].some(
      ([t, set]) =>
        Math.abs(f.at.getTime() - t) < FRIENDLY_GAP_MS && (set.has(f.home) || set.has(f.away)),
    ),
  ).length;

  return {
    keptMatchdays: kept.length,
    movedMatchdays: changed.length,
    moved: rows.filter((r) => changedDays.has(r.at.getTime())).length,
    previousEndsAt: new Date(days.at(-1)!),
    endsAt: dates.at(-1)!,
    cupRoundsMoved: cupMoves.length,
    friendlyClashes,
    mapping,
    dates,
    cupMoves,
  };
}

export interface RescheduleSummary {
  season: number;
  keptMatchdays: number;
  movedMatchdays: number;
  moved: number;
  previousEndsAt: string;
  endsAt: string;
  cupRoundsMoved: number;
  friendlyClashes: number;
}

function summarize(season: number, p: ReschedulePlan): RescheduleSummary {
  return {
    season,
    keptMatchdays: p.keptMatchdays,
    movedMatchdays: p.movedMatchdays,
    moved: p.moved,
    previousEndsAt: p.previousEndsAt.toISOString(),
    endsAt: p.endsAt.toISOString(),
    cupRoundsMoved: p.cupRoundsMoved,
    friendlyClashes: p.friendlyClashes,
  };
}

/** Önizleme: ne değişeceği (hiçbir şey yazmaz). */
export async function previewReschedule(
  db: Db,
  season: number,
  now: Date,
): Promise<RescheduleSummary> {
  return summarize(season, await planReschedule(db, season, now));
}

/** Kalan maçları taşır, işlem kaydına yazar. */
export async function rescheduleSeason(
  db: Db,
  opts: { season: number; reason: string },
  actor: Actor,
  now: Date,
): Promise<RescheduleSummary> {
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await lockRunningSeason(tx, opts.season, "taşınamaz");
    const plan = await planReschedule(tx, opts.season, now);
    if (plan.movedMatchdays === 0 && plan.cupRoundsMoved === 0) {
      throw new HttpError(409, "nothing_to_move", "Kalan maçlar zaten bugünkü takvimde");
    }
    for (const [from, to] of plan.mapping) {
      if (from === to) continue;
      await tx
        .update(fixtures)
        .set({ scheduledAt: new Date(to) })
        .where(
          and(
            eq(fixtures.season, opts.season),
            leagueOnly(),
            eq(fixtures.scheduledAt, new Date(from)),
            inArray(fixtures.status, ["scheduled", "cancelled"]),
          ),
        );
    }
    for (const move of plan.cupMoves) {
      await tx
        .update(cupRounds)
        .set({ scheduledAt: move.at })
        .where(and(eq(cupRounds.season, opts.season), eq(cupRounds.position, move.position)));
      const ties = await tx
        .select({ fixtureId: cupTies.fixtureId })
        .from(cupTies)
        .where(and(eq(cupTies.season, opts.season), eq(cupTies.position, move.position)));
      if (ties.length > 0) {
        await tx
          .update(fixtures)
          .set({ scheduledAt: move.at })
          .where(
            and(
              inArray(
                fixtures.id,
                ties.map((t) => t.fixtureId),
              ),
              eq(fixtures.status, "scheduled"),
              official(),
            ),
          );
      }
    }
    await rescheduleWinterWindow(tx, opts.season, plan.dates);
    const summary = summarize(opts.season, plan);
    await writeAudit(tx, {
      actor,
      action: "season.reschedule",
      target: String(opts.season),
      before: { endsAt: summary.previousEndsAt },
      after: { ...summary, reason: opts.reason },
    });
    return summary;
  });
}

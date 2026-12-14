import { z } from "zod";
import { IdSchema } from "./common";
import { DivisionSchema } from "./divisions";
import { liveMatchTime, LivePhaseSchema, type LivePhase, type SpeedChange } from "./live";
import { CompetitionSchema, ScoreSchema, type MatchEvent, type Score } from "./match";
import { matchClock, matchPeriods } from "./match-clock";
import { StandingRowSchema, type StandingRow } from "./standings";

/**
 * Canlı maç ekranında diğer maçlar ve canlı puan durumu (GAME_DESIGN › Maç izleme kuralları ›
 * Diğer maçlar ve canlı puan durumu; kullanıcı isteği, 2026-12-14).
 *
 * - **Maçlar:** izlenen maçla aynı yarışmanın (lig maçında aynı ligin) şu an canlı maçları ve
 *   izlenen maçla aynı anda başlayıp bitmiş olanlar. Her maçın skoru **kendi ortak saatiyle**
 *   açılmış gollerdir (o maçı izleyen seyircinin gördüğü); saatin ilerisi hiçbir zaman gönderilmez.
 * - **Canlı puan durumu:** yalnızca lig maçında, izlenen maçın liginin tablosu. Başlamış canlı maçlar
 *   o anki skoruyla bitmiş sayılır; `previousPosition` bu maçlar (ve aynı anda başlayıp bitenler)
 *   oynanmadan önceki sıradır.
 *
 * Uç: `GET /matches/:fixtureId/live/round` (lig üyelerine açık; maç canlı değilse 409
 * `match_not_live`). Ekran birkaç saniyede bir yeniler.
 */

/** Canlı maçın ekrandaki dakikası (`formatMatchMinute` ile yazılır: "67'", "45+2'"). */
export const LiveRoundClockSchema = z
  .object({
    minute: z.number().int().min(0).max(200),
    added: z.number().int().min(1).max(60).optional(),
  })
  .strict();
export type LiveRoundClock = z.infer<typeof LiveRoundClockSchema>;

export const LiveRoundMatchSchema = z
  .object({
    fixtureId: IdSchema,
    homeClubId: IdSchema,
    awayClubId: IdSchema,
    /**
     * `waiting`: henüz başlamadı (skor 0-0); `live`: sürüyor; `finished`: saat sona vardı ya da
     * sonuç kesinleşti (skor son skor).
     */
    phase: LivePhaseSchema,
    /** Yalnızca `live` iken: o anki dakika. */
    clock: LiveRoundClockSchema.optional(),
    score: ScoreSchema,
  })
  .strict();
export type LiveRoundMatch = z.infer<typeof LiveRoundMatchSchema>;

export const LiveStandingRowSchema = StandingRowSchema.extend({
  /** Bu maçlar oynanmadan önceki sıra (ok: yükseldi / düştü). */
  previousPosition: z.number().int().min(1),
  /** Kulübün maçı şu an sürüyor. */
  live: z.boolean(),
}).strict();
export type LiveStandingRow = z.infer<typeof LiveStandingRowSchema>;

export const LiveRoundSchema = z
  .object({
    /** İzlenen maç. */
    fixtureId: IdSchema,
    competition: CompetitionSchema,
    /** İzlenen maç önce, sonra fikstür sırasıyla. */
    matches: z.array(LiveRoundMatchSchema).max(64),
    /** Yalnızca lig maçında: izlenen maçın liginin canlı tablosu. */
    standings: z
      .object({
        /** İki lig varken tablonun ligi. */
        division: DivisionSchema.optional(),
        rows: z.array(LiveStandingRowSchema),
      })
      .strict()
      .optional(),
  })
  .strict();
export type LiveRound = z.infer<typeof LiveRoundSchema>;

/**
 * Bir canlı maçın şu anki evresi, dakikası ve skoru (ortak saatle; sunucu ve mock aynı hesabı
 * kullanır). `events` maçın olaylarıdır (en az goller, `addedTime` ve `halfTime`); yalnızca saatin
 * vardığı olaylar kullanılır.
 */
export function liveRoundState(a: {
  startedAtMs: number;
  nowMs: number;
  speedChanges: readonly SpeedChange[];
  endMatchSeconds: number;
  events: readonly Pick<MatchEvent, "type" | "t" | "side" | "added">[];
}): { phase: LivePhase; clock?: LiveRoundClock; score: Score } {
  if (a.nowMs < a.startedAtMs) return { phase: "waiting", score: { home: 0, away: 0 } };
  const goals = a.events.filter((e) => e.type === "goal");
  const time = liveMatchTime(
    { speedChanges: [...a.speedChanges], endMatchSeconds: a.endMatchSeconds },
    a.nowMs - a.startedAtMs,
    goals.map((g) => g.t),
  );
  const shown = goals.filter((g) => g.t <= time.matchSeconds);
  const score = {
    home: shown.filter((g) => g.side === "home").length,
    away: shown.filter((g) => g.side === "away").length,
  };
  if (time.finished) return { phase: "finished", score };
  const periods = matchPeriods(a.events.filter((e) => e.t <= time.matchSeconds));
  const { minute, added } = matchClock(time.matchSeconds, periods);
  return { phase: "live", clock: added ? { minute, added } : { minute }, score };
}

/**
 * Canlı tabloyu süsler: her satıra maçlardan önceki sırası ve maçının sürüp sürmediği eklenir.
 * `before` bu maçlar oynanmadan önceki tablo, `now` canlı skorlarla hesaplanan tablodur.
 */
export function liveStandingRows(
  before: readonly StandingRow[],
  now: readonly StandingRow[],
  liveClubIds: ReadonlySet<string>,
): LiveStandingRow[] {
  const previous = new Map(before.map((r) => [r.clubId, r.position]));
  return now.map((r) => ({
    ...r,
    previousPosition: previous.get(r.clubId) ?? r.position,
    live: liveClubIds.has(r.clubId),
  }));
}

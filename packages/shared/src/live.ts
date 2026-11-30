import { z } from "zod";
import { IdSchema, IsoDateTimeSchema } from "./common";
import { MatchEventSchema, PositionFrameSchema, ScoreSchema, SideSchema } from "./match";

/**
 * Ortak canlı izleme (GAME_DESIGN > Maç izleme kuralları).
 *
 * Maç günü işi maçı önceden simüle eder; canlı yayın sonucu yalnızca **ortak bir saatle açar**.
 * Sunucu her maç için bir "oda" tutar. Saat, herkesin aynı fonksiyonla (`liveMatchTime`) hesapladığı
 * bir zaman çizelgesidir: başlama anı + hız değişiklikleri; gol duraklamaları formülün içindedir.
 * Böylece iki menajer (ve seyirciler) aynı anı görür.
 *
 * Taşıma: sunucudan istemciye SSE (`GET /api/matches/:fixtureId/live`, `text/event-stream`, her
 * mesaj `data:` satırında bir `LiveMessage` JSON'u); istemciden sunucuya `liveSpeed` POST ucu.
 * Seyirci (maçın menajeri olmayan lig üyesi) izler ama hızı değiştiremez (Halit kararı).
 */

/** 1x hızda maçın gerçek süresi (dakika). Bir yarı 15 dakika. */
export const MATCH_WATCH_MINUTES = 30;
/** 1x'te gerçek saniye başına maç saniyesi (90 dk / 30 dk = 3). */
export const BASE_PLAYBACK_RATE = 90 / MATCH_WATCH_MINUTES;
/** Her golde oynatmanın duracağı gerçek süre (ms); GAME_DESIGN: "yaklaşık 2 saniye". */
export const GOAL_PAUSE_MS = 2000;
/**
 * Sunucunun saatin ne kadar ilerisindeki olayları ve konumları önceden göndereceği (maç saniyesi).
 * Akıcı çizim ve gol duraklamasını önceden bilmek için; sonucu bundan fazla açmaz.
 */
export const LIVE_LOOKAHEAD_MATCH_SECONDS = 30;

export const LiveSpeedSchema = z.union([z.literal(1), z.literal(2)]);
export type LiveSpeed = z.infer<typeof LiveSpeedSchema>;

/** Hız değişikliği: başlangıçtan `realMs` sonra hız `speed` oldu. */
export const SpeedChangeSchema = z
  .object({ realMs: z.number().int().min(0), speed: LiveSpeedSchema })
  .strict();
export type SpeedChange = z.infer<typeof SpeedChangeSchema>;

export const LiveClockSchema = z
  .object({
    /** Maçın gerçek başlama anı (fikstür saati). */
    startedAt: IsoDateTimeSchema,
    /** realMs'e göre artan sırada. Boşsa maç baştan sona 1x. */
    speedChanges: z.array(SpeedChangeSchema),
    /** Maçın son olayının maç saati (saniye); saat burada durur. */
    endMatchSeconds: z.number().min(0),
  })
  .strict();
export type LiveClock = z.infer<typeof LiveClockSchema>;

export const LivePhaseSchema = z.enum(["waiting", "live", "finished"]);
export type LivePhase = z.infer<typeof LivePhaseSchema>;

/** İzleyenin odadaki rolü. Yalnızca `home`/`away` hız isteyebilir. */
export const LiveRoleSchema = z.enum(["home", "away", "spectator"]);
export type LiveRole = z.infer<typeof LiveRoleSchema>;

export const SpeedRequestSchema = z
  .object({
    by: SideSchema,
    speed: z.literal(2),
    /** Süresi `settings` › `live.speedRequestTtlSeconds` (varsayılan 30) ile belirlenir. */
    expiresAt: IsoDateTimeSchema,
  })
  .strict();
export type SpeedRequest = z.infer<typeof SpeedRequestSchema>;

export const LiveStateSchema = z
  .object({
    fixtureId: IdSchema,
    phase: LivePhaseSchema,
    /** Sunucunun mesajı yazdığı an; istemci kendi saatiyle farkı (offset) buradan bulur. */
    serverNow: IsoDateTimeSchema,
    clock: LiveClockSchema,
    /** Şu anki hız (son hız değişikliği; yoksa 1). */
    speed: LiveSpeedSchema,
    /** Bekleyen 2x isteği. */
    speedRequest: SpeedRequestSchema.nullable(),
    /** Menajerler şu an odada mı? */
    connected: z.object({ home: z.boolean(), away: z.boolean() }).strict(),
    /** Bu bağlantının rolü. */
    role: LiveRoleSchema,
    /** O ana kadarki skor (yalnızca açılmış olaylardan). */
    score: ScoreSchema,
  })
  .strict();
export type LiveState = z.infer<typeof LiveStateSchema>;

/**
 * Sunucudan gelen canlı mesajlar.
 * - `state`: bağlanınca ilk mesaj; sonra her değişiklikte (hız, istek, bağlantı, faz).
 * - `events`: yeni açılan olaylar (seq sırasıyla, öncekilerin devamı).
 * - `frames`: yeni açılan konum örnekleri; `from` dizideki ilk örneğin sırası.
 * Maç bitince (`phase: "finished"`) tam rapor ve tekrar normal uçlardan alınır.
 */
export const LiveMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("state"), state: LiveStateSchema }).strict(),
  z.object({ type: z.literal("events"), events: z.array(MatchEventSchema) }).strict(),
  z
    .object({
      type: z.literal("frames"),
      from: z.number().int().min(0),
      frames: z.array(PositionFrameSchema),
    })
    .strict(),
]);
export type LiveMessage = z.infer<typeof LiveMessageSchema>;

/** SSE akışının yolu (`/api` önekine göre). */
export const liveStreamPath = (fixtureId: string) =>
  `/matches/${encodeURIComponent(fixtureId)}/live`;

export const LiveSpeedActionSchema = z.enum(["request", "accept", "decline", "reset"]);
export type LiveSpeedAction = z.infer<typeof LiveSpeedActionSchema>;

/**
 * Hız işlemi kuralları (sunucu uygular; hatalar 409 `speed_conflict`, seyirciye 403):
 * - `request`: hız 1 ve bekleyen istek yokken 2x ister.
 * - `accept` / `decline`: yalnızca isteği yapmayan taraf; kabulde hız hemen 2 olur.
 * - `reset`: her iki taraf da her an; hız 1'e döner, bekleyen istek düşer.
 */
export const LiveSpeedBodySchema = z.object({ action: LiveSpeedActionSchema }).strict();

export interface LiveTime {
  /** Maç saati (saniye), `endMatchSeconds` ile sınırlı. */
  matchSeconds: number;
  /** Şu an bir gol duraklamasında mı? */
  goalPause: boolean;
  /** Saat sona ulaştı mı? */
  finished: boolean;
}

/**
 * Ortak saat: başlangıçtan `realMs` sonra maçın kaçıncı saniyesinde olunduğu.
 * Sunucu ve istemci aynı fonksiyonu kullanır. `goals` gol olaylarının maç saatleridir (artan);
 * saat her gole varınca `GOAL_PAUSE_MS` durur. İstemci yalnızca açılmış golleri bilir; lookahead
 * sayesinde yaklaşan gol saat ona varmadan gelmiş olur.
 */
export function liveMatchTime(
  clock: Pick<LiveClock, "speedChanges" | "endMatchSeconds">,
  realMs: number,
  goals: readonly number[],
): LiveTime {
  const end = clock.endMatchSeconds;
  let real = 0;
  let match = 0;
  let speed: LiveSpeed = 1;
  let change = 0;
  let goal = 0;
  let pauseEnd = -1;
  const target = Math.max(0, realMs);

  for (;;) {
    while (change < clock.speedChanges.length && clock.speedChanges[change]!.realMs <= real) {
      speed = clock.speedChanges[change]!.speed;
      change++;
    }
    if (pauseEnd > real) {
      if (target < pauseEnd) return { matchSeconds: match, goalPause: true, finished: false };
      real = pauseEnd;
      continue;
    }
    while (goal < goals.length && goals[goal]! < match) goal++;
    if (match >= end) return { matchSeconds: end, goalPause: false, finished: true };

    const rate = (BASE_PLAYBACK_RATE * speed) / 1000; // maç saniyesi / gerçek ms
    const nextChange = clock.speedChanges[change]?.realMs ?? Infinity;
    const nextGoal = goals[goal];
    const stopAt = Math.min(nextGoal ?? Infinity, end);
    const realToStop = (stopAt - match) / rate;
    const step = Math.min(target - real, nextChange - real, realToStop);

    match += step * rate;
    real += step;
    if (real >= target && step !== realToStop) {
      return { matchSeconds: match, goalPause: false, finished: false };
    }
    if (step === realToStop) {
      match = stopAt;
      if (nextGoal !== undefined && stopAt === nextGoal && nextGoal <= end) {
        goal++;
        pauseEnd = real + GOAL_PAUSE_MS;
        if (real >= target) return { matchSeconds: match, goalPause: true, finished: false };
      }
    }
  }
}

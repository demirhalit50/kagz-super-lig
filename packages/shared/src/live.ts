import { z } from "zod";
import { IdSchema, IsoDateTimeSchema } from "./common";
import {
  MatchEventSchema,
  PositionFrameSchema,
  ScoreSchema,
  ShootoutKickSchema,
  SideSchema,
  ConditionSampleSchema,
  type ShootoutKick,
} from "./match";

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

/** Hız birimi: 2x ve üstünde gerçek saniye başına maç saniyesi = bu × hız. */
export const BASE_PLAYBACK_RATE = 3;
/**
 * 1x'in gerçek payı: hareketler daha net görünsün diye 1x yayın 0,9 hızda oynar (Burak isteği,
 * 2026-12-28); ekranda yine "1x" yazar. Öteki hızlar değişmez.
 */
export const NORMAL_SPEED_FACTOR = 0.9;
/** Bu hızda gerçek saniye başına maç saniyesi: 1x'te 2,7, 2x'te 6. */
export function playbackRate(speed: number): number {
  return BASE_PLAYBACK_RATE * (speed === 1 ? NORMAL_SPEED_FACTOR : speed);
}
/** Seçilen hızda 90 dakikanın gerçek süresi (dakika): 1x'te yaklaşık 33, 2x'te 15. */
export function watchMinutes(speed: number): number {
  return 90 / playbackRate(speed);
}
/** Her golde oynatmanın duracağı gerçek süre (ms); GAME_DESIGN: "yaklaşık 2 saniye". */
export const GOAL_PAUSE_MS = 2000;
/**
 * Sunucunun saatin ne kadar ilerisindeki olayları ve konumları önceden göndereceği (maç saniyesi),
 * en az. Akıcı çizim ve gol duraklamasını önceden bilmek için; sonucu bundan fazla açmaz. Hızlı
 * yayında süre hıza göre uzar: bkz. `liveLookaheadSeconds`.
 */
export const LIVE_LOOKAHEAD_MATCH_SECONDS = 30;
/**
 * Hızlı yayında önden gönderilen süre, gerçek zamanda en az bu kadar (saniye) olur: sunucu saati
 * yarım saniyede bir ilerletir; 60x'te yarım saniyede 90 maç saniyesi geçer.
 */
export const LIVE_LOOKAHEAD_REAL_SECONDS = 2;

/**
 * Yayın hızları. 1x ve 2x menajerlerin isteğiyle; hepsi adminin maç günü hızıyla seçilebilir
 * (GAME_DESIGN › Maç izleme kuralları › Admin'in maç günü hızı; seçenekler `settings` ›
 * `live.adminSpeeds`).
 */
export const LIVE_SPEEDS = [1, 2, 3, 5, 15, 30, 60] as const;
export const LiveSpeedSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(5),
  z.literal(15),
  z.literal(30),
  z.literal(60),
]);
export type LiveSpeed = z.infer<typeof LiveSpeedSchema>;

/**
 * Bu hızda saatin ne kadar ilerisinin önden gönderileceği (maç saniyesi): en az
 * `LIVE_LOOKAHEAD_MATCH_SECONDS`, gerçek zamanda en az `LIVE_LOOKAHEAD_REAL_SECONDS`.
 * 1x–5x: 30, 15x: 90, 30x: 180, 60x: 360.
 */
export function liveLookaheadSeconds(speed: LiveSpeed): number {
  return Math.max(LIVE_LOOKAHEAD_MATCH_SECONDS, playbackRate(speed) * LIVE_LOOKAHEAD_REAL_SECONDS);
}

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
    /**
     * Adminin bu maçın günü için seçtiği hız (Hamıbıra kararı, 2026-12-04). 1x dışındaysa günün
     * bütün maçları bu hızda oynar ve menajer hız işlemleri kapalıdır (409 `speed_locked`); ekranda
     * "Bugünkü maçlar 5x" gibi gösterilir. Sunucu her zaman gönderir.
     */
    adminSpeed: LiveSpeedSchema.optional(),
    /** Menajerler şu an odada mı? */
    connected: z.object({ home: z.boolean(), away: z.boolean() }).strict(),
    /** Bu bağlantının rolü. */
    role: LiveRoleSchema,
    /** O ana kadarki skor (yalnızca açılmış olaylardan). */
    score: ScoreSchema,
    /**
     * Penaltı atışları: yalnızca maç penaltılara gidip saat son düdüğe varınca gelir (önce boş).
     * Sırası gelen atış eklenir; kalan atışlar ve sayıları açıklanmaz. Zamanlama `shootoutView`.
     */
    shootout: z.array(ShootoutKickSchema).optional(),
  })
  .strict();
export type LiveState = z.infer<typeof LiveStateSchema>;

/**
 * Sunucudan gelen canlı mesajlar.
 * - `state`: bağlanınca ilk mesaj; sonra her değişiklikte (hız, istek, bağlantı, faz).
 * - `events`: yeni açılan olaylar (seq sırasıyla, öncekilerin devamı).
 * - `frames`: yeni açılan konum örnekleri; `from` dizideki ilk örneğin sırası.
 * - `condition`: yeni açılan dakikaların kondisyon örnekleri (dakika sırasıyla, öncekilerin devamı;
 *   Halit, 2026-12-06). İsteğe bağlı: sunucu göndermezse canlıda kondisyon görünmez.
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
  z.object({ type: z.literal("condition"), samples: z.array(ConditionSampleSchema) }).strict(),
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
 * Adminin maç günü hızı 1x dışındaysa hiçbiri yapılamaz: 409 `speed_locked`.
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
  const { matchSeconds, goalPause, finished } = runClock(clock, realMs, goals);
  return { matchSeconds, goalPause, finished };
}

/** Saatin son düdüğe vardığı an (başlangıçtan gerçek ms); penaltı atışları buradan başlar. */
export function liveEndMs(
  clock: Pick<LiveClock, "speedChanges" | "endMatchSeconds">,
  goals: readonly number[],
): number {
  return runClock(clock, Infinity, goals).real;
}

function runClock(
  clock: Pick<LiveClock, "speedChanges" | "endMatchSeconds">,
  realMs: number,
  goals: readonly number[],
): LiveTime & { real: number } {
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
      if (target < pauseEnd) return { matchSeconds: match, goalPause: true, finished: false, real };
      real = pauseEnd;
      continue;
    }
    while (goal < goals.length && goals[goal]! < match) goal++;
    if (match >= end) return { matchSeconds: end, goalPause: false, finished: true, real };

    const rate = playbackRate(speed) / 1000; // maç saniyesi / gerçek ms
    const nextChange = clock.speedChanges[change]?.realMs ?? Infinity;
    const nextGoal = goals[goal];
    const stopAt = Math.min(nextGoal ?? Infinity, end);
    const realToStop = (stopAt - match) / rate;
    const step = Math.min(target - real, nextChange - real, realToStop);

    match += step * rate;
    real += step;
    if (real >= target && step !== realToStop) {
      return { matchSeconds: match, goalPause: false, finished: false, real };
    }
    if (step === realToStop) {
      match = stopAt;
      if (nextGoal !== undefined && stopAt === nextGoal && nextGoal <= end) {
        goal++;
        pauseEnd = real + GOAL_PAUSE_MS;
        if (real >= target) return { matchSeconds: match, goalPause: true, finished: false, real };
      }
    }
  }
}

/** Başlangıçtan `realMs` sonraki hız (o ana kadarki son hız değişikliği; yoksa 1). */
export function liveSpeedAt(changes: readonly SpeedChange[], realMs: number): LiveSpeed {
  let speed: LiveSpeed = 1;
  for (const change of changes) {
    if (change.realMs > realMs) break;
    speed = change.speed;
  }
  return speed;
}

/**
 * Başlangıçtan `realMs` sonra yayının o ana kadar önden gönderdiği en ileri an (maç saniyesi;
 * maç sonunu geçebilir):
 * her an için saat + o anki hızın önden gönderme süresi (`liveLookaheadSeconds`), bunların en
 * büyüğü. Hız düşse de daha önce gönderilmiş kısım geri alınmaz. Sunucu akışta bu ana kadar
 * gönderir; canlı taktik ve canlı iddia da buna göre hesaplanır (gönderilmiş an değişmesin, oran
 * önden bilinen golü içersin). Başlamadan önce başlangıçtaki hız geçerlidir.
 */
export function liveRevealedSeconds(
  clock: Pick<LiveClock, "speedChanges" | "endMatchSeconds">,
  realMs: number,
  goals: readonly number[],
): number {
  const target = Math.max(0, realMs);
  let revealed = 0;
  let speed: LiveSpeed = 1;
  for (const change of clock.speedChanges) {
    if (change.realMs > target) break;
    // Hız değişmeden hemen önce ulaşılan an (saat süreklidir; değişiklik anında aynıdır).
    const at = liveMatchTime(clock, change.realMs, goals).matchSeconds;
    revealed = Math.max(revealed, at + liveLookaheadSeconds(speed));
    speed = change.speed;
  }
  const now = liveMatchTime(clock, target, goals).matchSeconds;
  return Math.max(revealed, now + liveLookaheadSeconds(speed));
}

/**
 * Penaltı atışlarının yayını (Halit isteği, 2026-12-29): son düdükten sonra kısa bir giriş, atışlar
 * tek tek, sonda sonuç. Süreler gerçek zamandır; 5x ve üstünde atış yarı sürer.
 */
export const SHOOTOUT_INTRO_MS = 4000;
export const SHOOTOUT_OUTRO_MS = 5000;
/** Atış, sırası gelmeden bu kadar önce gönderilir (ağ gecikmesi sahneyi bölmesin). */
const SHOOTOUT_LEAD_MS = 1000;
/** Atış süresinin bu payında top kaleye varır; sonuç ekranda ancak o zaman yazar. */
export const SHOOTOUT_HIT = 0.6;

export const shootoutKickMs = (speed: LiveSpeed): number => (speed >= 5 ? 2500 : 5000);

/** Atışların toplam yayın süresi; bu bitmeden maç kesinleşmez. Atış yoksa 0. */
export function shootoutDurationMs(kicks: number, speed: LiveSpeed): number {
  return kicks === 0 ? 0 : SHOOTOUT_INTRO_MS + kicks * shootoutKickMs(speed) + SHOOTOUT_OUTRO_MS;
}

/** Son düdükten `elapsedMs` sonra izleyiciye gönderilmiş atış sayısı. */
export function shootoutRevealed(elapsedMs: number, speed: LiveSpeed, total: number): number {
  const started =
    Math.floor((elapsedMs - SHOOTOUT_INTRO_MS + SHOOTOUT_LEAD_MS) / shootoutKickMs(speed)) + 1;
  return Math.min(total, Math.max(0, started));
}

export interface ShootoutView {
  /** Sonucu ekranda görünen atışlar. */
  shown: ShootoutKick[];
  /** Şu an kullanılan atış (girişte ve atışlar bitince null) ve ne kadarı geçti (0–1). */
  current: ShootoutKick | null;
  progress: number;
}

/** Son düdükten `elapsedMs` sonra ekranda ne olduğu; `kicks` o ana kadar bilinen atışlar. */
export function shootoutView(
  kicks: readonly ShootoutKick[],
  elapsedMs: number,
  speed: LiveSpeed,
): ShootoutView {
  const at = (elapsedMs - SHOOTOUT_INTRO_MS) / shootoutKickMs(speed);
  const index = Math.floor(at);
  if (index < 0) return { shown: [], current: null, progress: 0 };
  const current = kicks[index] ?? null;
  const progress = current ? at - index : 0;
  return {
    shown: kicks.slice(0, index + (progress >= SHOOTOUT_HIT ? 1 : 0)),
    current,
    progress,
  };
}

/** Atışların skoru. */
export function shootoutScore(kicks: readonly ShootoutKick[]): { home: number; away: number } {
  const goals = (side: "home" | "away") => kicks.filter((k) => k.side === side && k.scored).length;
  return { home: goals("home"), away: goals("away") };
}

/** Kazanan belli olduysa tarafı: ilk 5 atışta yetişilemiyorsa, sonra atışlar eşitken fark varsa. */
export function shootoutWinner(kicks: readonly ShootoutKick[]): "home" | "away" | null {
  const score = shootoutScore(kicks);
  const taken = (side: "home" | "away") => kicks.filter((k) => k.side === side).length;
  const [home, away] = [taken("home"), taken("away")];
  const total = Math.max(5, home, away);
  if (score.home > score.away + total - away) return "home";
  if (score.away > score.home + total - home) return "away";
  return null;
}

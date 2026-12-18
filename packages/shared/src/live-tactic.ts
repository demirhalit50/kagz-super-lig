import { z } from "zod";
import { IdSchema } from "./common";
import { FORMATION_LAYOUTS, POSITION_ROLES } from "./formation";
import { LIVE_LOOKAHEAD_MATCH_SECONDS, liveLookaheadSeconds, type LiveSpeed } from "./live";
import { SideSchema, type ConditionSample, type MatchEvent, type Side } from "./match";
import { HALF_SECONDS, matchPeriods } from "./match-clock";
import {
  FormationSchema,
  LineupSlotSchema,
  MAX_SUBSTITUTIONS,
  PlayerInstructionSchema,
  TeamInstructionsSchema,
  type Formation,
  type LineupSlot,
  type PlayerInstruction,
  type Tactic,
  type TeamInstructions,
} from "./tactic";

/**
 * Canlı taktik değişikliği (GAME_DESIGN › Maç ekranı › Canlı taktik değişikliği).
 *
 * Maç önceden simüle edilmiştir. Menajer yayın sırasında bir değişiklik gönderince sunucu onu bir
 * "emre" çevirir (devreye gireceği dakika + değişiklik) ve maçı aynı seed ile o ana kadarki bütün
 * emirlerle baştan yeniden oynatır. Motor deterministik olduğu için emrin dakikasından önceki her
 * şey birebir aynı kalır; yayında gösterilmiş hiçbir an değişmez. Emirler maç bitince doğrulama
 * paketinde açıklanır.
 */

/**
 * Maç başına değişiklik penceresi (devre arası saymaz). `settings` › `live.tacticWindows`.
 * 0 = sınırsız (kullanıcı kararı, 2026-12-10): değişiklik sayısı sınırlanmaz, yalnızca bir önceki
 * devreye girmeden yenisi yapılamaz. Oyuncu değişikliği hakkı (`MAX_SUBSTITUTIONS`) ayrıdır.
 */
export const DEFAULT_LIVE_TACTIC_WINDOWS = 0;
/**
 * Değişikliğin kaydedildiği andan devreye girmesine kadar en az kaç maç saniyesi geçer
 * (`settings` › `live.tacticLeadSeconds`). Canlı yayının önden gönderdiği süreden
 * (`LIVE_LOOKAHEAD_MATCH_SECONDS`) ve görsel hareketin ileriye bakışından uzun olmalı.
 */
export const DEFAULT_LIVE_TACTIC_LEAD_SECONDS = 90;
/** Devre arası: emrin dakikası ilk yarının sonu (45) ise ikinci yarı başında devreye girer. */
export const HALF_TIME_MINUTE = 45;

/**
 * Devreye girme dakikası: `matchSeconds + lead` sonrasındaki ilk dakika başı (`matchSeconds` geçen
 * süre). Emrin dakikası **oyun saatidir** (GAME_DESIGN › Uzatma dakikaları): ilk yarıda 1–44; ilk
 * yarının sonuna (eklenen süre dahil, `firstHalfEnd`) denk gelen emir 45'tir ve devre arasında
 * uygulanır; ikinci yarıda ekrandaki saatin dakikasıdır (46 = 46:00) ve 90'dan sonra durmadan sayar
 * (ikinci yarının eklenen süresi, kupada ardından uzatma). Motor emri oyun saati `minute × 60`
 * olduğunda uygular (geçen tam dakika; ekranda bir sonraki dakika görünür).
 * `firstHalfEnd`: ilk yarının bittiği an (shared `matchPeriods`); verilmezse eklenen süre yok.
 */
export function liveOrderMinute(
  matchSeconds: number,
  leadSeconds: number,
  firstHalfEnd: number = HALF_SECONDS,
): number {
  const at = matchSeconds + leadSeconds;
  const minute = Math.ceil(at / 60);
  if (minute < HALF_TIME_MINUTE) return minute;
  if (at <= firstHalfEnd) return HALF_TIME_MINUTE;
  return Math.ceil((at - (firstHalfEnd - HALF_SECONDS)) / 60);
}

/**
 * Hızlı yayında devreye girme süresi (Hamıbıra kararı, 2026-12-04). Yayın hızlıyken saatin daha
 * ilerisi önden gönderilir (`liveLookaheadSeconds`); gönderilmiş an değişmesin diye süre, önden
 * gönderilen kısmın 30 saniyeyi aştığı kadar, işlem payı olarak da o hızdaki önden gönderme
 * süresinin 30'u aştığı kadar uzar. 1x–5x'te ayar aynen geçerlidir; varsayılan 90 ile 15x'te 210,
 * 30x'te 390, 60x'te 750 maç saniyesi (gerçek zamanda yaklaşık 4–5 saniye).
 * `aheadSeconds`: önden gönderilmiş en ileri an − saat (shared `liveRevealedSeconds`).
 */
export function liveTacticLeadSeconds(
  leadSeconds: number,
  aheadSeconds: number,
  speed: LiveSpeed,
): number {
  const extra = (s: number) => Math.max(0, s - LIVE_LOOKAHEAD_MATCH_SECONDS);
  return leadSeconds + extra(aheadSeconds) + extra(liveLookaheadSeconds(speed));
}

export const LiveSubstitutionSchema = z
  .object({
    /** Çıkacak oyuncu (sahada). */
    outPlayerId: IdSchema,
    /** Girecek oyuncu (oyuna girmemiş yedek). */
    inPlayerId: IdSchema,
  })
  .strict();
export type LiveSubstitution = z.infer<typeof LiveSubstitutionSchema>;

/**
 * Yeni diziliş: formasyon ve (bu değişikliğin oyuncu değişikliklerinden sonra) sahadaki
 * oyuncuların yuvası ve rolü. Kırmızı kart görenler yazılmaz; kaleci 0. yuvada kalır.
 */
export const LiveShapeSchema = z
  .object({
    formation: FormationSchema,
    lineup: z
      .array(LineupSlotSchema)
      .min(1)
      .max(11)
      .refine(
        (l) => new Set(l.map((s) => s.slot)).size === l.length,
        "Her yuva bir kez kullanılmalı",
      )
      .refine(
        (l) => new Set(l.map((s) => s.playerId)).size === l.length,
        "Bir oyuncu iki yuvada olamaz",
      ),
  })
  .strict();
export type LiveShape = z.infer<typeof LiveShapeSchema>;

/**
 * Menajerin gönderdiği değişiklik. En az bir alan dolu olmalı. Verilen alan öncekinin yerine geçer
 * (talimatlar ve oyuncu talimatları bütün olarak); verilmeyen değişmez.
 */
const LiveTacticChangeBase = z
  .object({
    substitutions: z.array(LiveSubstitutionSchema).min(1).max(MAX_SUBSTITUTIONS).optional(),
    shape: LiveShapeSchema.optional(),
    instructions: TeamInstructionsSchema.optional(),
    /** Sahadaki oyuncuların talimatları (kaleci hariç, en fazla 1 serbest dolaş). */
    playerInstructions: z.array(PlayerInstructionSchema).max(10).optional(),
  })
  .strict()
  .refine(
    (c) =>
      c.substitutions !== undefined ||
      c.shape !== undefined ||
      c.instructions !== undefined ||
      c.playerInstructions !== undefined,
    "Değişiklik boş",
  );
export type LiveTacticChange = z.infer<typeof LiveTacticChangeBase>;
/** Tip adıyla dışa açılır: sözleşmenin çıkarılan tipi çok büyümesin. */
export const LiveTacticChangeSchema = LiveTacticChangeBase as unknown as z.ZodType<
  LiveTacticChange,
  z.input<typeof LiveTacticChangeBase>
>;

/**
 * Motora giden emir; maç bitince doğrulama paketinde açıklanır. İki tür: menajerin değişikliği
 * (`change`) ya da sunucunun yazdığı izleme durumu (`managerWatching`, Halit kararı 2026-12-06:
 * menajer canlı yayını izlerken antrenör otomatik değişiklik ve senaryo geçişi yapmaz). İzleme
 * emri değişiklik hakkı (pencere) saymaz.
 */
const LiveTacticOrderBase = z
  .object({
    side: SideSchema,
    /**
     * Devreye girdiği an: oyun saati `minute × 60` saniye (bkz. `liveOrderMinute`,
     * `liveOrderTime`). 45 = devre arası.
     */
    minute: z.number().int().min(1).max(130),
    change: LiveTacticChangeBase.optional(),
    /** Yeni formasyonun alışma kaybı (0–0,5; sunucu antrenöre göre hesaplar). Yoksa kayıp yok. */
    unfamiliarity: z.number().min(0).max(0.5).optional(),
    /** Bu dakikadan sonra menajer izliyor mu. */
    managerWatching: z.boolean().optional(),
  })
  .strict()
  .refine(
    (o) => (o.change === undefined) !== (o.managerWatching === undefined),
    "Emir ya değişiklik ya izleme durumu olmalı",
  );
export type LiveTacticOrder = z.infer<typeof LiveTacticOrderBase>;
export const LiveTacticOrderSchema = LiveTacticOrderBase as unknown as z.ZodType<
  LiveTacticOrder,
  z.input<typeof LiveTacticOrderBase>
>;

/**
 * Menajerin canlı taktik durumu (`getLiveTactic`). Sahadaki oyuncular, yedekler ve atılanlar o ana
 * kadar yayında görünen oyuncu değişikliklerinden ve devreye girmiş emirlerden hesaplanır.
 */
const LiveTacticStatusBase = z
  .object({
    fixtureId: IdSchema,
    side: SideSchema,
    /** Şu an değişiklik gönderilebilir mi; değilse neden. */
    open: z.boolean(),
    closedReason: z.enum(["notLive", "pending", "noWindows", "tooLate"]).nullable(),
    /** Şimdi gönderilirse devreye gireceği dakika (bkz. `liveOrderMinute`). */
    nextMinute: z.number().int().min(1),
    /** Kullanılan ve toplam pencere; `total` null ise sınırsız. */
    windows: z
      .object({ used: z.number().int().min(0), total: z.number().int().min(1).nullable() })
      .strict(),
    /** Devre arası değişikliği yapıldı mı (pencere saymaz; pencere sınırlıysa bir kez). */
    halfTimeUsed: z.boolean(),
    /** Yapılan oyuncu değişikliği (otomatik olanlar dahil) ve maç başına hak. */
    substitutions: z
      .object({ used: z.number().int().min(0), max: z.number().int().min(0) })
      .strict(),
    /** Gönderilmiş ama henüz devreye girmemiş değişiklik. */
    pending: LiveTacticOrderBase.nullable(),
    /** Devreye girmiş değişiklikler (sırayla). */
    applied: z.array(LiveTacticOrderBase),
    formation: FormationSchema,
    /** Sahadaki oyuncular (yuva ve rol). */
    lineup: z.array(LineupSlotSchema).max(11),
    /** Oyuna girebilecek yedekler. */
    bench: z.array(IdSchema),
    /** Kırmızı kart görenler. */
    sentOff: z.array(IdSchema),
    instructions: TeamInstructionsSchema,
    playerInstructions: z.array(PlayerInstructionSchema),
    /**
     * Kendi oyuncularının şu anki kondisyonu (oyuncu kimliği → 0–100; bkz. `liveConditionAt`):
     * sahadakiler yayında gösterilen dakikadaki değer, yedekler maça giriş kondisyonu. Oyuncu
     * değişikliği panelinde yorulanı görmek için. Eski sunucu göndermez.
     */
    condition: z.record(IdSchema, z.number().int().min(0).max(100)).optional(),
    /**
     * Kendi oyuncularının o ana kadarki maç puanı (oyuncu kimliği → 1–10): yalnızca yayında
     * gösterilen olaylardan, "Puanlar" panelindeki canlı puanla aynı hesap (motor `liveRatings`).
     * En az 10 dakika oynayanın puanı vardır; ötekiler listede yoktur. Taktik penceresinde kimin
     * iyi, kimin kötü oynadığını görmek için. Eski sunucu göndermez.
     */
    rating: z.record(IdSchema, z.number().min(1).max(10)).optional(),
    /**
     * İkinci yarının eklenen süresi (dakika), 90:00'da duyurulduktan sonra. Kupa uzatmasında emir
     * dakikası 90'dan sonra durmadan saydığı için ekrandaki dakika bununla bulunur
     * (`liveOrderClockMinute`). Duyurulmadıysa ya da eski sunucuda yok.
     */
    secondHalfAdded: z.number().int().min(0).optional(),
  })
  .strict();
export type LiveTacticStatus = z.infer<typeof LiveTacticStatusBase>;
export const LiveTacticStatusSchema = LiveTacticStatusBase as unknown as z.ZodType<
  LiveTacticStatus,
  z.input<typeof LiveTacticStatusBase>
>;

// --- Ortak hesaplar (sunucu ve web mock'u aynı kuralı kullanır) ---

/**
 * Emrin devreye girdiği an (geçen süre, saniye; motor emri bu andan sonraki ilk dakika kontrolünde
 * uygular). İlk yarıda `minute × 60`; devre arası emri (45) ilk yarının bittiği anda; ikinci
 * yarıda ilk yarının eklenen süresi kadar ileride.
 */
export function liveOrderTime(
  o: Pick<LiveTacticOrder, "minute">,
  firstHalfEnd: number = HALF_SECONDS,
): number {
  if (o.minute < HALF_TIME_MINUTE) return o.minute * 60;
  return o.minute * 60 + (firstHalfEnd - HALF_SECONDS);
}

/**
 * İlk yarının bittiği an, maçın olaylarından (`liveOrderMinute` ve `liveOrderTime` için). Henüz
 * belli değilse (olaylarda yok) eklenen süre yok sayılır.
 */
export function liveFirstHalfEnd(
  events: readonly Pick<MatchEvent, "type" | "t" | "added">[],
): number {
  return matchPeriods(events).firstHalfEnd ?? HALF_SECONDS;
}

/**
 * İkinci yarının eklenen süresi (dakika), yalnızca `now` anına kadar duyurulduysa (gelecek
 * sızmaz). Maçtaki ikinci `addedTime` olayı.
 */
export function liveSecondHalfAdded(
  events: readonly Pick<MatchEvent, "type" | "t" | "added">[],
  now: number,
): number | null {
  const announced = events.filter((e) => e.type === "addedTime" && e.t <= now);
  return announced.length >= 2 ? (announced[1]!.added ?? 0) : null;
}

/**
 * Emir dakikasının ekranda görüneceği dakika: `minute × 60` anında başlayan dakika. Normal sürede
 * `minute + 1`; ikinci yarının eklenen süresinde 90 ve eklenen dakika ("90+2" → `{90, 2}`); kupa
 * uzatmasında (emir dakikası 90 + eklenen süreyi geçince) uzatmanın dakikası (91, 92…).
 */
export function liveOrderClockMinute(
  minute: number,
  secondHalfAdded: number | null | undefined,
): { minute: number; added?: number } {
  if (minute < 90) return { minute: minute + 1 };
  if (secondHalfAdded != null && minute >= 90 + secondHalfAdded) {
    return { minute: minute - secondHalfAdded + 1 };
  }
  return { minute: 90, added: minute - 89 };
}

/** Takımın bir andaki hali (menajerin gördüğü). */
export interface LiveTeamNow {
  formation: Formation;
  lineup: LineupSlot[];
  bench: string[];
  sentOff: string[];
  subsUsed: number;
  instructions: TeamInstructions;
  playerInstructions: PlayerInstruction[];
}

/**
 * Takımın `now` (maç saniyesi) anındaki hali: maç öncesi taktik, devreye girmiş emirler (diziliş
 * ve talimatlar) ve o ana kadarki olaylar (oyuncu değişiklikleri, kırmızı kartlar) zaman sırasıyla.
 * Senaryoların formasyon ve talimatları burada görünmez (menajerin kendi verdiği taktik esas).
 */
export function liveTeamAt(
  tactic: Tactic,
  side: Side,
  orders: readonly LiveTacticOrder[],
  events: readonly MatchEvent[],
  now: number,
): LiveTeamNow {
  let formation = tactic.formation;
  let lineup: LineupSlot[] = tactic.lineup.map((s) => ({ ...s }));
  let instructions = tactic.instructions;
  let personal = tactic.playerInstructions ?? [];
  const usedBench = new Set<string>();
  const sentOff: string[] = [];
  let subsUsed = 0;

  const firstHalfEnd = liveFirstHalfEnd(events);
  type Step = { t: number; order?: LiveTacticOrder; event?: MatchEvent };
  const steps: Step[] = [
    ...orders
      .filter((o) => o.side === side && o.change && liveOrderTime(o, firstHalfEnd) <= now)
      .map((order) => ({ t: liveOrderTime(order, firstHalfEnd), order })),
    ...events
      .filter((e) => e.side === side && e.t <= now)
      .filter((e) => e.type === "substitution" || e.type === "redCard")
      .map((event) => ({ t: event.t, event })),
  ];
  // Aynı anda emir önce: emrin dizilişi değişiklikten sonraki kadroyu zaten içerir.
  steps.sort((a, b) => a.t - b.t || (a.order ? -1 : 0) - (b.order ? -1 : 0));
  for (const step of steps) {
    if (step.order) {
      const change = step.order.change!;
      if (change.shape) {
        formation = change.shape.formation;
        lineup = change.shape.lineup.map((s) => ({ ...s }));
      }
      if (change.instructions) instructions = change.instructions;
      if (change.playerInstructions) personal = change.playerInstructions;
      for (const sub of change.substitutions ?? []) usedBench.add(sub.inPlayerId);
      continue;
    }
    const e = step.event!;
    if (e.type === "substitution") {
      subsUsed++;
      if (e.playerId) usedBench.add(e.playerId);
      const slot = lineup.find((s) => s.playerId === e.targetPlayerId);
      if (slot && e.playerId && !lineup.some((s) => s.playerId === e.playerId)) {
        slot.playerId = e.playerId;
      }
    } else if (e.playerId) {
      sentOff.push(e.playerId);
      lineup = lineup.filter((s) => s.playerId !== e.playerId);
    }
  }
  const onPitch = new Set(lineup.map((s) => s.playerId));
  return {
    formation,
    lineup: lineup.sort((a, b) => a.slot - b.slot),
    bench: tactic.bench.filter((id) => !usedBench.has(id)),
    sentOff,
    subsUsed,
    instructions,
    playerInstructions: personal.filter((p) => onPitch.has(p.playerId)),
  };
}

/**
 * Değişikliği takımın o anki haline göre denetler; sorun yoksa null, varsa Türkçe açıklama.
 * Motor geçersiz parçaları sessizce yok sayardı; sunucu bunu gönderilirken reddeder.
 */
export function liveTacticProblem(team: LiveTeamNow, change: LiveTacticChange): string | null {
  const onPitch = new Set(team.lineup.map((s) => s.playerId));
  const subs = change.substitutions ?? [];
  if (team.subsUsed + subs.length > MAX_SUBSTITUTIONS) {
    return `Oyuncu değişikliği hakkı yetmiyor (en fazla ${MAX_SUBSTITUTIONS})`;
  }
  const keeper = team.lineup.find((s) => s.slot === 0)?.playerId ?? null;
  let newKeeper = keeper;
  const bench = new Set(team.bench);
  for (const sub of subs) {
    if (!onPitch.has(sub.outPlayerId)) return "Çıkan oyuncu sahada değil";
    if (!bench.has(sub.inPlayerId)) return "Giren oyuncu yedeklerde değil";
    onPitch.delete(sub.outPlayerId);
    bench.delete(sub.inPlayerId);
    onPitch.add(sub.inPlayerId);
    if (sub.outPlayerId === keeper) newKeeper = sub.inPlayerId;
  }
  if (change.shape) {
    const layout = FORMATION_LAYOUTS[change.shape.formation];
    const ids = change.shape.lineup.map((s) => s.playerId);
    if (ids.length !== onPitch.size || ids.some((id) => !onPitch.has(id))) {
      return "Dizilişte sahadaki oyuncuların hepsi bir kez yer almalı";
    }
    for (const s of change.shape.lineup) {
      const at = layout[s.slot];
      if (!at) return "Formasyonda olmayan yuva";
      if (!POSITION_ROLES[at.position].includes(s.role)) return "Rol bu mevkiye uymuyor";
    }
    const goal = change.shape.lineup.find((s) => s.slot === 0)?.playerId ?? null;
    // Kaleci kalede kalır; kaleci atıldıysa kale yuvası boş kalır (motorla aynı kural).
    if (goal !== newKeeper) return "Kaleci kale yuvasında kalmalı";
  }
  if (change.playerInstructions) {
    const ids = change.playerInstructions.map((p) => p.playerId);
    if (new Set(ids).size !== ids.length) return "Bir oyuncuya iki talimat verilemez";
    if (ids.some((id) => !onPitch.has(id) || id === newKeeper)) {
      return "Talimat yalnızca sahadaki oyunculara verilir (kaleci hariç)";
    }
    if (change.playerInstructions.filter((p) => p.freeRole).length > 1) {
      return "Serbest dolaşan en fazla 1 oyuncu olabilir";
    }
  }
  return null;
}

/**
 * Bir takımın oyuncularının `now` (maç saniyesi) anındaki kondisyonu: oyuncu kimliği → 0–100 tam
 * sayı (`LiveTacticStatus.condition`). Sahadakiler yayında gösterilen son dakika örneğinden okunur:
 * örnekteki sıra maç kadrosundaki ilk 11'in yuva sırasıdır, oyuna giren yedek çıkanın sırasına
 * geçer (motor böyle tutar; formasyon değişince sıra değişmez). Örnekten sonra oyuna giren ve
 * henüz oynamamış yedekler maça giriş kondisyonuyla görünür (yedekte kondisyon düşmez). Oyundan
 * çıkanlar listede yoktur. Gelecek dakikaların örneği kullanılmaz.
 */
export function liveConditionAt(a: {
  side: Side;
  /** Maç kadrosunun ilk 11'i (`MatchLineups[side]`; `slot` örnekteki sıra). */
  starters: readonly { playerId: string; slot: number }[];
  /** Motor girdisindeki oyuncular (ilk 11 ve yedekler); `condition` yoksa 100. */
  players: readonly { id: string; condition?: number }[];
  events: readonly Pick<MatchEvent, "type" | "side" | "t" | "playerId" | "targetPlayerId">[];
  samples: readonly ConditionSample[];
  now: number;
}): Record<string, number> {
  const clamp = (v: number) => Math.round(Math.min(100, Math.max(0, v)));
  const out: Record<string, number> = {};
  for (const p of a.players) out[p.id] = clamp(p.condition ?? 100);
  // Sıradaki oyuncu ve sahaya girdiği an.
  const onPitch: { id: string; since: number }[] = [];
  for (const s of a.starters) onPitch[s.slot] = { id: s.playerId, since: -1 };
  for (const e of a.events) {
    if (e.t > a.now || e.type !== "substitution" || e.side !== a.side) continue;
    const i = onPitch.findIndex((p) => p?.id === e.targetPlayerId);
    if (i < 0 || !e.playerId) continue;
    delete out[onPitch[i]!.id];
    onPitch[i] = { id: e.playerId, since: e.t };
  }
  const minute = Math.floor(a.now / 60);
  let sample: ConditionSample | undefined;
  for (const s of a.samples) {
    if (s.minute > minute) break;
    sample = s;
  }
  if (sample) {
    const values = sample[a.side];
    onPitch.forEach((p, i) => {
      const v = values[i];
      // Örnekle aynı anda ya da sonra girdiyse giriş kondisyonu kalır (örnek çıkanınki olabilir).
      if (p && v !== undefined && p.since < sample.minute * 60) out[p.id] = clamp(v);
    });
  }
  return out;
}

/** Canlı taktik durumunu hesaplar (`getLiveTactic` yanıtı). */
export function liveTacticStatus(a: {
  fixtureId: string;
  side: Side;
  tactic: Tactic;
  orders: readonly LiveTacticOrder[];
  /** Maçın olayları (devre sınırları `matchPeriods` ile buradan bulunur). */
  events: readonly MatchEvent[];
  /** Ortak saatin maç saniyesi (geçen süre). */
  now: number;
  /** Yayın sürüyor mu (başladı, bitmedi). */
  live: boolean;
  /** Maçın son olayının saati (geçen süre; eklenen süre ve uzatma dahil maç sonu). */
  endMatchSeconds: number;
  /** Pencere sayısı; 0 = sınırsız. */
  windows: number;
  leadSeconds: number;
}): LiveTacticStatus {
  // İzleme emirleri (sunucunun yazdığı) değişiklik sayılmaz.
  const mine = a.orders.filter((o) => o.side === a.side && o.change);
  const firstHalfEnd = liveFirstHalfEnd(a.events);
  const time = (o: Pick<LiveTacticOrder, "minute">) => liveOrderTime(o, firstHalfEnd);
  const pending = mine.find((o) => time(o) > a.now) ?? null;
  const applied = mine.filter((o) => time(o) <= a.now);
  const used = mine.filter((o) => o.minute !== HALF_TIME_MINUTE).length;
  const halfTimeUsed = mine.some((o) => o.minute === HALF_TIME_MINUTE);
  const nextMinute = liveOrderMinute(a.now, a.leadSeconds, firstHalfEnd);
  const secondHalfAdded = liveSecondHalfAdded(a.events, a.now);
  const team = liveTeamAt(a.tactic, a.side, a.orders, a.events, a.now);
  // Sınırsızsa (0) yalnızca bekleyen değişiklik yenisini engeller; devre arası da sınırsızdır.
  const limit = a.windows > 0 ? a.windows : null;
  let closedReason: LiveTacticStatus["closedReason"] = null;
  if (!a.live) closedReason = "notLive";
  else if (pending) closedReason = "pending";
  else if (time({ minute: nextMinute }) >= a.endMatchSeconds) closedReason = "tooLate";
  else if (limit !== null && (nextMinute === HALF_TIME_MINUTE ? halfTimeUsed : used >= limit)) {
    closedReason = "noWindows";
  }
  return {
    fixtureId: a.fixtureId,
    side: a.side,
    open: closedReason === null,
    closedReason,
    nextMinute,
    ...(secondHalfAdded !== null ? { secondHalfAdded } : {}),
    windows: { used, total: limit },
    halfTimeUsed,
    substitutions: { used: team.subsUsed, max: MAX_SUBSTITUTIONS },
    pending,
    applied: [...applied],
    formation: team.formation,
    lineup: team.lineup,
    bench: team.bench,
    sentOff: team.sentOff,
    instructions: team.instructions,
    playerInstructions: team.playerInstructions,
  };
}

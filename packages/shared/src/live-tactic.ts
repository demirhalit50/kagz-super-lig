import { z } from "zod";
import { IdSchema } from "./common";
import { SideSchema } from "./match";
import {
  FormationSchema,
  LineupSlotSchema,
  MAX_SUBSTITUTIONS,
  PlayerInstructionSchema,
  TeamInstructionsSchema,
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

/** Maç başına değişiklik penceresi (devre arası saymaz). `settings` › `live.tacticWindows`. */
export const DEFAULT_LIVE_TACTIC_WINDOWS = 3;
/**
 * Değişikliğin kaydedildiği andan devreye girmesine kadar en az kaç maç saniyesi geçer
 * (`settings` › `live.tacticLeadSeconds`). Canlı yayının önden gönderdiği süreden
 * (`LIVE_LOOKAHEAD_MATCH_SECONDS`) ve görsel hareketin ileriye bakışından uzun olmalı.
 */
export const DEFAULT_LIVE_TACTIC_LEAD_SECONDS = 90;
/** Devre arası: emrin dakikası ilk yarının sonu (45) ise ikinci yarı başında devreye girer. */
export const HALF_TIME_MINUTE = 45;

/**
 * Devreye girme dakikası: `matchSeconds + lead` sonrasındaki ilk dakika başı. Motor emri maç saati
 * `minute × 60` olduğunda uygular (geçen tam dakika; ekranda bir sonraki dakika görünür).
 */
export function liveOrderMinute(matchSeconds: number, leadSeconds: number): number {
  return Math.ceil((matchSeconds + leadSeconds) / 60);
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
export const LiveTacticChangeSchema = z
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
export type LiveTacticChange = z.infer<typeof LiveTacticChangeSchema>;

/** Motora giden emir; maç bitince doğrulama paketinde açıklanır. */
export const LiveTacticOrderSchema = z
  .object({
    side: SideSchema,
    /** Devreye girdiği an: maç saati `minute × 60` saniye. 45 = devre arası. */
    minute: z.number().int().min(1).max(130),
    change: LiveTacticChangeSchema,
    /** Yeni formasyonun alışma kaybı (0–0,5; sunucu antrenöre göre hesaplar). Yoksa kayıp yok. */
    unfamiliarity: z.number().min(0).max(0.5).optional(),
  })
  .strict();
export type LiveTacticOrder = z.infer<typeof LiveTacticOrderSchema>;

/**
 * Menajerin canlı taktik durumu (`getLiveTactic`). Sahadaki oyuncular, yedekler ve atılanlar o ana
 * kadar yayında görünen oyuncu değişikliklerinden ve devreye girmiş emirlerden hesaplanır.
 */
export const LiveTacticStatusSchema = z
  .object({
    fixtureId: IdSchema,
    side: SideSchema,
    /** Şu an değişiklik gönderilebilir mi; değilse neden. */
    open: z.boolean(),
    closedReason: z.enum(["notLive", "pending", "noWindows", "tooLate"]).nullable(),
    /** Şimdi gönderilirse devreye gireceği dakika (bkz. `liveOrderMinute`). */
    nextMinute: z.number().int().min(1),
    windows: z.object({ used: z.number().int().min(0), total: z.number().int().min(0) }).strict(),
    /** Devre arası değişikliği yapıldı mı (pencere saymaz, bir kez). */
    halfTimeUsed: z.boolean(),
    /** Yapılan oyuncu değişikliği (otomatik olanlar dahil) ve maç başına hak. */
    substitutions: z
      .object({ used: z.number().int().min(0), max: z.number().int().min(0) })
      .strict(),
    /** Gönderilmiş ama henüz devreye girmemiş değişiklik. */
    pending: LiveTacticOrderSchema.nullable(),
    /** Devreye girmiş değişiklikler (sırayla). */
    applied: z.array(LiveTacticOrderSchema),
    formation: FormationSchema,
    /** Sahadaki oyuncular (yuva ve rol). */
    lineup: z.array(LineupSlotSchema).max(11),
    /** Oyuna girebilecek yedekler. */
    bench: z.array(IdSchema),
    /** Kırmızı kart görenler. */
    sentOff: z.array(IdSchema),
    instructions: TeamInstructionsSchema,
    playerInstructions: z.array(PlayerInstructionSchema),
  })
  .strict();
export type LiveTacticStatus = z.infer<typeof LiveTacticStatusSchema>;

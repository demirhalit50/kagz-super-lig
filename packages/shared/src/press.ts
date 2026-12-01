import { z } from "zod";
import { IdSchema, IsoDateTimeSchema } from "./common";

/**
 * Basın toplantısı (GAME_DESIGN › Basın toplantısı). Her lig maçından önce kulübe 3 soru gelir;
 * her soruya sakin, sert ya da trol bir cevap seçilir. Cevaplar taktik kilidine kadar verilebilir
 * ve değiştirilemez. Cevapların puanı toplanır; toplam eşiği geçerse o maç için takımın morali
 * yükselir ya da düşer. Etki yalnızca o maç içindir, bir sonraki maça taşınmaz.
 *
 * Kural (Halit kararı, 2026-12-01; sayılar sunucuda `settings` › `press.*`):
 * - Sakin 0 puan. Sert %70 +1, %30 −1. Trol %50 +1, %50 −1. Sonuç cevap verilince belli olur.
 * - Toplam ≥ +2 → moral yüksek, o maçta tüm oyunculara +0,25; ≤ −2 → moral düşük, −0,25.
 * - Cevaplanmayan soru 0 sayılır. Moral yalnızca kulübün sahibine görünür; spiker cevapları
 *   haberleştirir (haber akışında `interview`).
 */

export const PRESS_TONES = ["calm", "harsh", "troll"] as const;
export const PressToneSchema = z.enum(PRESS_TONES);
export type PressTone = z.infer<typeof PressToneSchema>;
export const PRESS_TONE_LABELS: Record<PressTone, string> = {
  calm: "Sakin",
  harsh: "Sert",
  troll: "Trol",
};

export const PRESS_QUESTIONS_PER_MATCH = 3;

export const MoraleSchema = z.number().int().min(-1).max(1);
export type Morale = z.infer<typeof MoraleSchema>;
export const MORALE_LABELS: Record<string, string> = {
  "1": "Moral yüksek",
  "0": "Moral normal",
  "-1": "Moral düşük",
};
export const moraleLabel = (m: number) => MORALE_LABELS[String(m)] ?? "Moral normal";

export const PressOptionSchema = z
  .object({ tone: PressToneSchema, text: z.string().min(1).max(300) })
  .strict();
export type PressOption = z.infer<typeof PressOptionSchema>;

export const PressAnswerSchema = z
  .object({
    tone: PressToneSchema,
    /** Cevabın puanı: sakin 0, sert ve trol +1 ya da −1. */
    delta: z.number().int().min(-1).max(1),
  })
  .strict();
export type PressAnswer = z.infer<typeof PressAnswerSchema>;

export const PressQuestionSchema = z
  .object({
    id: IdSchema,
    text: z.string().min(1).max(300),
    /** Her tondan bir hazır cevap (sakin, sert, trol sırasıyla). */
    options: z.array(PressOptionSchema).length(PRESS_TONES.length),
    answer: PressAnswerSchema.nullable(),
  })
  .strict();
export type PressQuestion = z.infer<typeof PressQuestionSchema>;

/** Kuralın sayıları (sunucu `settings`'ten okur; ekran açıklamada kullanır). */
export const PressRulesSchema = z
  .object({
    harshSuccessChance: z.number().min(0).max(1),
    trollSuccessChance: z.number().min(0).max(1),
    /** Toplam puan bu değere ulaşınca moral değişir (±). */
    threshold: z.number().int().min(1),
    /** Moral yüksek/düşükken o maçta tüm özelliklere eklenen/çıkarılan değer. */
    effect: z.number().min(0).max(5),
  })
  .strict();
export type PressRules = z.infer<typeof PressRulesSchema>;

export const PressConferenceSchema = z
  .object({
    fixtureId: IdSchema,
    opponentClubId: IdSchema,
    /** Cevaplar bu ana kadar verilebilir (taktik kilidi). */
    deadline: IsoDateTimeSchema,
    open: z.boolean(),
    questions: z.array(PressQuestionSchema).length(PRESS_QUESTIONS_PER_MATCH),
    /** Verilen cevapların puan toplamı. */
    total: z.number().int(),
    morale: MoraleSchema,
    rules: PressRulesSchema,
  })
  .strict();
export type PressConference = z.infer<typeof PressConferenceSchema>;

export const AnswerPressBodySchema = z
  .object({ fixtureId: IdSchema, questionId: IdSchema, tone: PressToneSchema })
  .strict();
export type AnswerPressBody = z.infer<typeof AnswerPressBodySchema>;

/**
 * Cevap hataları: 409 `already_answered` (cevap değiştirilemez), 409 `press_closed` (kilit
 * geçti), 409 `stale_fixture` (soru eski maça ait), 404 `not_found` (soru yok).
 */
export const ANSWER_PRESS_ERROR_CODES = [
  "already_answered",
  "press_closed",
  "stale_fixture",
] as const;

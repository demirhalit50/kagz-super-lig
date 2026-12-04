import { z } from "zod";
import { IdSchema } from "./common";

/**
 * Derbiler (GAME_DESIGN › Derbiler). Her iki kulüp arasında karşılaştıkça biriken bir gerginlik
 * puanı vardır; eşiğe ulaşınca eşleşme otomatik derbi olur. Herkese açıktır.
 *
 * Kural (Halit kararı, 2026-12-01; sayılar sunucuda `settings` › `derby.*`):
 * - Kırmızı kart +3, sarı kart +1, bir farklı ya da berabere maç +2, son 10 dakikada gol +2,
 *   4+ farklı maç +3, basın toplantısında o rakibe sert ya da trol cevap +1 (her biri).
 * - Puan 10'a ulaşınca derbi. Her yeni sezonda puanlar yarıya iner.
 * - Derbide stadyum doluluğu +%15, kart olasılığı ×1,25; spiker daha çok anlatır.
 * - Kavga (kullanıcı isteği, 2026-12-04): maçta çıkan kavga +5 (kartları ayrıca sayılır).
 */

export const TENSION_REASONS = [
  "redCard",
  "yellowCard",
  "closeResult",
  "lateGoal",
  "thrashing",
  "pressRemark",
  "carryOver",
  /** Maçta kavga çıktı (kullanıcı isteği, 2026-12-04). Yalnızca eklendi. */
  "brawl",
] as const;
export const TensionReasonSchema = z.enum(TENSION_REASONS);
export type TensionReason = z.infer<typeof TensionReasonSchema>;
export const TENSION_REASON_LABELS: Record<TensionReason, string> = {
  redCard: "Kırmızı kart",
  yellowCard: "Sarı kart",
  closeResult: "Kıl payı maç",
  lateGoal: "Son dakika golü",
  thrashing: "Farklı skor",
  pressRemark: "Basında laf atma",
  carryOver: "Geçen sezondan (yarısı)",
  brawl: "Kavga",
};

export const TensionEntrySchema = z
  .object({
    /** İlgili maç; geçen sezondan devreden puanda null. */
    fixtureId: IdSchema.nullable(),
    reason: TensionReasonSchema,
    /** Bu kalemin toplam puanı. */
    points: z.number().int(),
    /** Aynı maçta aynı nedenden kaç tane (ör. 3 sarı kart). */
    count: z.number().int().min(1),
  })
  .strict();
export type TensionEntry = z.infer<typeof TensionEntrySchema>;

export const RivalrySchema = z
  .object({
    /** İki kulüp, id'ye göre sıralı. */
    clubIds: z.tuple([IdSchema, IdSchema]),
    tension: z.number().int().min(0),
    derby: z.boolean(),
    /** Son kalemler, en yeniden eskiye (en çok 10). */
    recent: z.array(TensionEntrySchema).max(10),
  })
  .strict();
export type Rivalry = z.infer<typeof RivalrySchema>;

export const DerbyRulesSchema = z
  .object({
    threshold: z.number().int().min(1),
    /** Derbide stadyum doluluğuna eklenen pay (0.15 = +%15). */
    attendanceBonus: z.number().min(0).max(1),
    /** Derbide kart olasılığı çarpanı. */
    cardMultiplier: z.number().min(1).max(3),
  })
  .strict();
export type DerbyRules = z.infer<typeof DerbyRulesSchema>;

/** Puanı 0'dan büyük tüm eşleşmeler (gerginliğe göre azalan). */
export const RivalriesSchema = z
  .object({ rules: DerbyRulesSchema, rivalries: z.array(RivalrySchema) })
  .strict();
export type Rivalries = z.infer<typeof RivalriesSchema>;

/** İki kulübün sıradan bağımsız anahtarı. */
export const rivalryKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

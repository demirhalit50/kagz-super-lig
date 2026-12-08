import { z } from "zod";
import { RevealedTacticSchema } from "./analyst";
import { IdSchema } from "./common";

/**
 * Maç içi danışman (kullanıcı kararı, 2026-12-08; GAME_DESIGN › Analist › Maç içi danışman).
 * Canlı önerinin genişlemesi: antrenör ve analistten iyi olanı (antrenörde Taktik bilgisi,
 * analistte Maç okuma) skor değişince, rakibi okuyunca, devre arasında ve yorgunluk / kartta öneri
 * yapar. Öneriler yalnızca maçın menajerine görünür ve kendiliğinden uygulanmaz.
 *
 * Rakibi okuma maçta görünenden (olaylar) web'de hesaplanır. Analist ayrıca rakibin o an geçerli
 * gizli bilgilerini Gözlem'i kadar görür (maç öncesi rakip kartıyla aynı eşikler); bu bilgi
 * yalnızca bu uçla, yalnızca maçın menajerine ve yalnızca yayınlanmış maç saniyesine kadar gelir.
 */

const Rating = z.number().int().min(1).max(20);

/** Danışmanın kuralları (`settings` › `liveAdvice.rules`; TODO(design): sayılar öneri). */
export const LiveAdviceRulesSchema = z
  .object({
    /** Danışman 20 iken rakibi okuduğu dakika. */
    readMinuteBest: z.number().int().min(1).max(90),
    /** Danışmanın 20'den her eksik puanı okumayı bu kadar dakika geciktirir. */
    readMinutePerPoint: z.number().min(0).max(5),
    /** Bu değerden itibaren somut talimat (altında yalnızca genel söz). */
    concreteFrom: Rating,
    /** Bu değerden itibaren daha cesur öneri ve rakibin tehlikeli kanadı / oyuncusu. */
    boldFrom: Rating,
    /** Kondisyonu bu yüzdenin altına düşen oyuncu için değişiklik önerisi. */
    tiredBelow: z.number().int().min(1).max(99),
    /** Sarı kartlı oyuncu için değişiklik önerisi bu dakikadan itibaren. */
    bookedFrom: z.number().int().min(1).max(120),
  })
  .strict();
export type LiveAdviceRules = z.infer<typeof LiveAdviceRulesSchema>;

/**
 * Analistin rakip hakkında maç içinde gördükleri. `at`: bilginin ait olduğu maç saniyesi (canlı
 * yayında o ana kadar gösterilen en son an; ilerisi hiçbir zaman gelmez). `revealed`: rakibin o
 * an geçerli taktiğinden (asıl taktik + devreye girmiş canlı değişiklikler + o an etkin senaryo)
 * Gözlem eşiklerine göre açılanlar.
 */
export const LiveScoutReportSchema = z
  .object({
    analystId: IdSchema,
    at: z.number().int().min(0),
    revealed: RevealedTacticSchema,
  })
  .strict();
export type LiveScoutReport = z.infer<typeof LiveScoutReportSchema>;

/** Maç içi danışmanın verisi: kurallar ve analist varsa rakip bilgisi (yoksa `null`). */
export const LiveScoutSchema = z
  .object({
    fixtureId: IdSchema,
    rules: LiveAdviceRulesSchema,
    scout: LiveScoutReportSchema.nullable(),
  })
  .strict();
export type LiveScout = z.infer<typeof LiveScoutSchema>;

/** Danışmanın rakibi okuduğu dakika (en erken `readMinuteBest`). */
export function adviceReadMinute(rating: number, rules: LiveAdviceRules): number {
  const r = Math.min(20, Math.max(1, rating));
  return Math.round(rules.readMinuteBest + (20 - r) * rules.readMinutePerPoint);
}

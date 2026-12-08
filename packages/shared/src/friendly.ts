import { z } from "zod";
import { IdSchema, IsoDateTimeSchema } from "./common";
import { FixtureStatusSchema, ScoreSchema } from "./match";

/**
 * Dostluk maçı (Halit kararı, 2026-12-06; GAME_DESIGN › Dostluk maçı).
 *
 * - **Teklif:** Menajer başka bir menajerin kulübüne maç teklif eder ve başlama saatini seçer; karşı
 *   taraf kabul eder ya da reddeder, gönderen kabul edilene kadar geri çeker. Bot kulüple yok.
 * - **Ne zaman:** Her zaman (sezon içinde ve dışında). Başlama saati en erken
 *   `friendly.minLeadMinutes` (10) dakika, en geç `friendly.maxLeadDays` (7) gün sonra; iki
 *   kulübün resmi maçına ya da başka bir dostluk maçına `friendly.clashHours` (2) saatten yakın
 *   olamaz. Teklif `friendly.ttlHours` (24) saat geçerli; bir kulübün en çok `friendly.maxOpen` (3)
 *   açık giden teklifi olur.
 * - **Maç:** Kabul edilince maç takvime girer (fikstür, `competition = "friendly"`); teklif eden ev
 *   sahibidir. Kayıtlı taktiklerle oynanır, canlı yayını herkes izler, canlı taktik değişikliği
 *   yapılır. Sakatlık olmaz.
 * - **Etkisi yok:** Kondisyon düşmez, kart cezası ve sarı kart birikmez, sakat ve cezalı sayacı
 *   ilerlemez; gelir, maaş, gelişim, istatistik, puan tablosu, iddia, müze, haftanın golü, ödüller,
 *   derbi gerginliği ve haber akışı etkilenmez. Ödül yoktur.
 * - **Bahisli dostluk maçı** (GAME_DESIGN › Bahisli dostluk maçı): teklife isteğe bağlı jeton
 *   tutarı (`wager`) konur; gönderenin jetonu teklifte, karşı tarafın jetonu kabulde menajerin
 *   cüzdanından düşer (`friendlyWager`). Kazanan ikisini de alır (`friendlyWagerWin`); berabere,
 *   iptal, hükmen, reddedilen, geri çekilen ya da süresi dolan teklifte herkes kendi jetonunu geri
 *   alır (`friendlyWagerRefund`). Menajer lig haftasında (lig saat dilimi, Pazartesi–Pazar; maçın
 *   haftası) en çok `wager.perWeek` bahisli maç oynar; aynı iki menajer aynı hafta bir kez.
 */

/**
 * - `pending`: karşı tarafın cevabını bekliyor.
 * - `accepted`: kabul edildi; maç takvimde (`fixture`).
 * - `rejected`: karşı taraf reddetti. `withdrawn`: gönderen geri çekti.
 * - `expired`: süresi doldu ya da başlama saatine kabul edilemeyecek kadar az kaldı.
 * - `cancelled`: maç iptal edildi (admin ya da kulüp ligden ayrıldı).
 */
export const FRIENDLY_STATUSES = [
  "pending",
  "accepted",
  "rejected",
  "withdrawn",
  "expired",
  "cancelled",
] as const;
export const FriendlyStatusSchema = z.enum(FRIENDLY_STATUSES);
export type FriendlyStatus = z.infer<typeof FriendlyStatusSchema>;

export const FRIENDLY_STATUS_LABELS: Record<FriendlyStatus, string> = {
  pending: "Bekliyor",
  accepted: "Kabul edildi",
  rejected: "Reddedildi",
  withdrawn: "Geri çekildi",
  expired: "Süresi doldu",
  cancelled: "İptal",
};

/**
 * Bahis: tutar (her taraf için) ve durum. `held` jetonlar düştü, maç bekleniyor (bekleyen teklifte
 * yalnızca gönderenin jetonu düşmüştür); `won` kazanan aldı (`winnerClubId`); `refunded` herkes
 * geri aldı.
 */
export const FRIENDLY_WAGER_STATUSES = ["held", "won", "refunded"] as const;
export const FriendlyWagerSchema = z
  .object({
    amount: z.number().int().positive(),
    status: z.enum(FRIENDLY_WAGER_STATUSES),
    winnerClubId: IdSchema.nullable(),
  })
  .strict();
export type FriendlyWager = z.infer<typeof FriendlyWagerSchema>;

/** Kabul edilen teklifin maçı: durum ve (oynandıysa) skor. */
export const FriendlyFixtureSchema = z
  .object({
    id: IdSchema,
    status: FixtureStatusSchema,
    score: ScoreSchema.nullable(),
  })
  .strict();

export const FriendlySchema = z
  .object({
    id: IdSchema,
    /** Teklif eden (ev sahibi). */
    proposerClubId: IdSchema,
    /** Teklif edilen (deplasman). */
    receiverClubId: IdSchema,
    scheduledAt: IsoDateTimeSchema,
    status: FriendlyStatusSchema,
    /** Teklifin cevap için son anı (bekleyen teklifte anlamlı). */
    expiresAt: IsoDateTimeSchema,
    createdAt: IsoDateTimeSchema,
    /** Kabul edildiyse maç; değilse null. */
    fixture: FriendlyFixtureSchema.nullable(),
    /** Bahisli teklifte jeton; bahissizde gelmez. */
    wager: FriendlyWagerSchema.optional(),
  })
  .strict();
export type Friendly = z.infer<typeof FriendlySchema>;

/** Dostluk maçı kuralları (sunucu `settings` › `friendly.*`); ekran sınırları gösterir. */
export const FriendlyRulesSchema = z
  .object({
    minLeadMinutes: z.number().int().min(0),
    maxLeadDays: z.number().int().min(1),
    clashHours: z.number().min(0),
    ttlHours: z.number().int().min(1),
    maxOpen: z.number().int().min(1),
    /** Bahisli dostluk maçı sınırları (`friendly.wager*`). */
    wager: z
      .object({
        min: z.number().int().min(1),
        max: z.number().int().min(1),
        perWeek: z.number().int().min(0),
      })
      .strict()
      .optional(),
  })
  .strict();
export type FriendlyRules = z.infer<typeof FriendlyRulesSchema>;

/** Kulübün gelen ve giden teklifleri ile maçları (yeniden eskiye) ve kurallar. */
export const ClubFriendliesSchema = z
  .object({
    friendlies: z.array(FriendlySchema),
    rules: FriendlyRulesSchema,
  })
  .strict();
export type ClubFriendlies = z.infer<typeof ClubFriendliesSchema>;

/** Herkese açık liste: kabul edilmiş, yaklaşan, canlı ve son oynanan dostluk maçları. */
export const PublicFriendliesSchema = z.array(FriendlySchema);

export const ProposeFriendlyBodySchema = z
  .object({
    opponentClubId: IdSchema,
    scheduledAt: IsoDateTimeSchema,
    /** Bahisli teklif: her tarafın koyacağı jeton (`rules.wager.min`–`max`). */
    wager: z.number().int().positive().optional(),
  })
  .strict();
export type ProposeFriendlyBody = z.infer<typeof ProposeFriendlyBodySchema>;

export const FRIENDLY_ERROR_CODES = [
  "invalid_opponent",
  "too_soon",
  "too_late",
  "clash",
  "too_many_open",
  "not_pending",
  "no_season",
  "invalid_wager",
  "insufficient_balance",
  "wager_limit",
  "wager_pair_limit",
] as const;
export type FriendlyErrorCode = (typeof FRIENDLY_ERROR_CODES)[number];

export const FRIENDLY_ERROR_MESSAGES: Record<FriendlyErrorCode, string> = {
  invalid_opponent: "Dostluk maçı yalnızca menajeri olan başka bir kulüple oynanır.",
  too_soon: "Maç saati çok yakın.",
  too_late: "Maç saati çok ileride.",
  clash: "Bu saat iki kulüpten birinin başka bir maçına çok yakın.",
  too_many_open: "Açık teklif sınırına ulaştın.",
  not_pending: "Bu teklif artık açık değil.",
  no_season: "Lig henüz başlamadı.",
  invalid_wager: "Bahis tutarı sınırların dışında.",
  insufficient_balance: "Jetonun yetmiyor.",
  wager_limit: "Bu hafta bahisli dostluk maçı sınırına ulaşıldı.",
  wager_pair_limit: "Bu iki menajer bu hafta zaten bahisli oynuyor.",
};

/**
 * Başlama saati kuralı (saf): `now`'dan en az `minLeadMinutes` dakika, en çok `maxLeadDays` gün
 * sonra; başka maçlara (`busy`, iki kulübün resmi ve dostluk maçlarının saatleri) `clashHours`
 * saatten uzak. Uygunsa null, değilse hata kodu.
 */
export function friendlyTimeProblem(
  at: Date,
  now: Date,
  busy: readonly Date[],
  rules: Pick<FriendlyRules, "minLeadMinutes" | "maxLeadDays" | "clashHours">,
): "too_soon" | "too_late" | "clash" | null {
  if (at.getTime() < now.getTime() + rules.minLeadMinutes * 60_000) return "too_soon";
  if (at.getTime() > now.getTime() + rules.maxLeadDays * 86_400_000) return "too_late";
  const gap = rules.clashHours * 3_600_000;
  if (busy.some((b) => Math.abs(b.getTime() - at.getTime()) < gap)) return "clash";
  return null;
}

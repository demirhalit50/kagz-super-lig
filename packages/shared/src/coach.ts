import { z } from "zod";
import { AuctionFinanceSchema, AuctionSchema, MoneySchema } from "./auction";
import { IdSchema, IsoDateTimeSchema } from "./common";

/**
 * Teknik direktör (GAME_DESIGN > Teknik direktör). Her hocanın 6 özelliği vardır (1–20); hocalar
 * 2 güçlü ve 1 zayıf yönle üretilir. Hocalar sezon öncesinde oyuncularla aynı açık artırma
 * kurallarıyla (bloke, %5 artış, son dakika uzatması) kiralanır; sözleşme 1–3 sezon, erken kovmak
 * kalan maaşın yarısına mal olur.
 *
 * Halit kararları (2026-12-01):
 * - Her kulübün hocasının adı, yaşı ve özellikleri **herkese açık**; maaş ve sözleşme yalnızca
 *   kulübün sahibine (`ClubCoach`).
 * - Hocası olan kulüp de havuzdaki bir hocaya teklif verebilir; kazanırsa eski hoca otomatik
 *   kovulur ve tazminatı ödenir (`CoachAuctionState.replaceCost`).
 * - Hocasız kulüpte gelişim çarpanı nötrdür (T = 1,00) ve potansiyel aralığı en geniş görünür.
 *   Sayılar sunucuda `settings`'tedir.
 */

export const COACH_ATTRIBUTES = [
  "tacticalKnowledge",
  "attackingTraining",
  "defensiveTraining",
  "fitnessCoaching",
  "youthDevelopment",
  "playerJudging",
] as const;
export const CoachAttributeKeySchema = z.enum(COACH_ATTRIBUTES);
export type CoachAttributeKey = z.infer<typeof CoachAttributeKeySchema>;

export const COACH_ATTRIBUTE_LABELS: Record<CoachAttributeKey, string> = {
  tacticalKnowledge: "Taktik bilgisi",
  attackingTraining: "Hücum antrenmanı",
  defensiveTraining: "Savunma antrenmanı",
  fitnessCoaching: "Kondisyoner",
  youthDevelopment: "Genç geliştirme",
  playerJudging: "Oyuncu tanıma",
};

/** Her özelliğin neyi etkilediği (GAME_DESIGN tablosu). */
export const COACH_ATTRIBUTE_EFFECTS: Record<CoachAttributeKey, string> = {
  tacticalKnowledge: "Yeni taktiğe ne kadar hızlı alışıldığı",
  attackingTraining: "Teknik özelliklerin gelişim hızı",
  defensiveTraining: "Müdahale, pozisyon alma ve kaleci gelişimi",
  fitnessCoaching: "Fiziksel gelişim, maç arası toparlanma, sakatlık riski",
  youthDevelopment: "21 yaş altı oyuncuların gelişim hızı",
  playerJudging: "Potansiyel aralığının ne kadar dar göründüğü",
};

const CoachRatingSchema = z.number().int().min(1).max(20);
export const CoachAttributesSchema = z
  .object(
    Object.fromEntries(COACH_ATTRIBUTES.map((k) => [k, CoachRatingSchema])) as Record<
      CoachAttributeKey,
      typeof CoachRatingSchema
    >,
  )
  .strict();
export type CoachAttributes = z.infer<typeof CoachAttributesSchema>;

/** Herkese açık hoca bilgisi. */
export const CoachPublicSchema = z
  .object({
    id: IdSchema,
    clubId: IdSchema.nullable(),
    firstName: z.string().min(1),
    lastName: z.string().min(1),
    age: z.number().int().min(25).max(80),
    attributes: CoachAttributesSchema,
  })
  .strict();
export type CoachPublic = z.infer<typeof CoachPublicSchema>;

/** En yüksek iki özellik güçlü, en düşük özellik zayıf yön (eşitlikte tablo sırası). */
export function coachProfile(a: CoachAttributes): {
  strengths: [CoachAttributeKey, CoachAttributeKey];
  weakness: CoachAttributeKey;
} {
  const sorted = [...COACH_ATTRIBUTES].sort((x, y) => a[y] - a[x]);
  return { strengths: [sorted[0]!, sorted[1]!], weakness: sorted[sorted.length - 1]! };
}

/** Kulübün hocası ve sözleşmesi (yalnızca kulübün sahibine). Hoca yoksa `coach: null`. */
export const ClubCoachSchema = z
  .object({
    clubId: IdSchema,
    coach: CoachPublicSchema.nullable(),
    contract: z
      .object({
        /** Sezonluk maaş (€). */
        salary: MoneySchema,
        /** Sözleşmenin bittiği sezon (dahil). */
        untilSeason: z.number().int().min(1),
        seasonsLeft: z.number().int().min(1),
        /** Şimdi kovulursa ödenecek tazminat: kalan maaşın yarısı. */
        fireCost: MoneySchema,
      })
      .strict()
      .nullable(),
  })
  .strict();
export type ClubCoach = z.infer<typeof ClubCoachSchema>;

/** Hoca havuzundaki bir hoca; teklif alanları oyuncu `Lot`'uyla aynı anlamdadır. */
export const CoachLotSchema = z
  .object({
    id: IdSchema,
    coach: CoachPublicSchema,
    salary: MoneySchema,
    contractSeasons: z.number().int().min(1).max(3),
    basePrice: MoneySchema,
    highestBid: MoneySchema.nullable(),
    bidCount: z.number().int().min(0),
    minNextBid: MoneySchema,
    endsAt: IsoDateTimeSchema,
    status: z.enum(["open", "sold", "unsold"]),
    leading: z.boolean(),
    winnerClubId: IdSchema.nullable(),
  })
  .strict();
export type CoachLot = z.infer<typeof CoachLotSchema>;

export const CoachAuctionStateSchema = z
  .object({
    auction: AuctionSchema.nullable(),
    lots: z.array(CoachLotSchema),
    /** Bloke, oyuncu ve hoca tekliflerinin toplamıdır. Kulübü olmayan kullanıcıda null. */
    finance: AuctionFinanceSchema.nullable(),
    /** Bir hoca kazanılırsa mevcut hocanın tazminatı; hoca yoksa null. */
    replaceCost: MoneySchema.nullable(),
    serverTime: IsoDateTimeSchema,
  })
  .strict();
export type CoachAuctionState = z.infer<typeof CoachAuctionStateSchema>;

export const PlaceCoachBidResponseSchema = z
  .object({ lot: CoachLotSchema, finance: AuctionFinanceSchema })
  .strict();

/** Kovma hataları (409): hoca yok, bütçe tazminata yetmiyor. */
export const FIRE_COACH_ERROR_CODES = ["no_coach", "insufficient_funds"] as const;

import { z } from "zod";
import { MoneySchema } from "./auction";
import { IdSchema, IsoDateTimeSchema } from "./common";

/**
 * Antrenör (GAME_DESIGN > Antrenör). Her hocanın 6 özelliği vardır (1–20); hocalar
 * 2 güçlü ve 1 zayıf yönle üretilir. Hoca haftalık aday listesinden doğrudan anlaşmayla tutulur
 * (aşağıda `CoachShortlistSchema`; eski antrenör açık artırması 2026-12-04'te kalktı); sözleşme
 * 1–3 sezon, erken kovmak kalan maaşın yarısına mal olur.
 *
 * Halit kararları (2026-12-01):
 * - Her kulübün hocasının adı, yaşı ve özellikleri **herkese açık**; maaş ve sözleşme yalnızca
 *   kulübün sahibine (`ClubCoach`).
 * - Hocası olan kulüp de yeni bir hocayla anlaşabilir; eski hoca otomatik kovulur ve tazminatı
 *   ödenir (`CoachShortlist.replaceCost`).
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

/** Antrenör sözleşmesi en fazla bu kadar sezon (GAME_DESIGN › Antrenör › Kiralama). */
export const COACH_CONTRACT_SEASONS_MAX = 3;

/**
 * Doğrudan anlaşma (Halit kararı, 2026-12-04; GAME_DESIGN › Antrenör › Doğrudan anlaşma ve
 * antrenör scout'u). Antrenör açık artırması kalkar: kulübün scout'u her hafta yalnızca o kulübe
 * özel bir aday listesi getirir. Adayların genel seviyesi kulübün ilk 11 ortalama MY'sine, sayısı
 * ve kayması kulübün scout ağı tesisine (`ClubFacilities.scoutNetwork`) göre belirlenir. Liste
 * haftada bir, haftanın son maç günü işinden sonra yenilenir; imzalanmayan adaylar listeyle gider.
 * Liste yalnızca kulübün sahibine görünür (403); adaylar başka kulübün listesinde olmaz.
 */
export const CoachCandidateSchema = z
  .object({
    id: IdSchema,
    /** Aday henüz kimsenin değil: `clubId` null. */
    coach: CoachPublicSchema,
    /** Sezonluk maaş (€, `coach.salary`). */
    salary: MoneySchema,
    /** Tek seferlik imza ücreti (€, eski taban fiyat; `coach.basePriceMultiple`). */
    signingFee: MoneySchema,
  })
  .strict();
export type CoachCandidate = z.infer<typeof CoachCandidateSchema>;

export const CoachShortlistSchema = z
  .object({
    clubId: IdSchema,
    candidates: z.array(CoachCandidateSchema),
    /** Listenin bir sonraki yenilenme zamanı (haftanın son maç günü işinden sonra). */
    refreshesAt: IsoDateTimeSchema,
    /** Bu hafta antrenör imzalandı mı (haftada en fazla bir). */
    signedThisWeek: z.boolean(),
    /** İmzalanırsa mevcut antrenörün tazminatı (kovma kuralı); antrenör yoksa null. */
    replaceCost: MoneySchema.nullable(),
    /** Kullanılabilir bütçe (bütçe − açık artırma blokesi). */
    available: MoneySchema,
    serverTime: IsoDateTimeSchema,
  })
  .strict();
export type CoachShortlist = z.infer<typeof CoachShortlistSchema>;

/**
 * İmza: sözleşme süresi (1–3 sezon) seçilir. İmza ücreti ve (varsa) eski antrenörün tazminatı
 * bütçeden hemen düşer; maaş maaş tavanına karşı denetlenir. Yanıt kulübün yeni antrenörüdür.
 * Hatalar: 403 sahibi değil; 404 `candidate_not_found` (aday listede yok ya da liste yenilendi);
 * 409 `SIGN_COACH_ERROR_CODES`. İşlem kaydı yok (oyun işlemi); bütçe hareketlerinin türü
 * ayrıntısı sunucuda.
 */
export const SignCoachBodySchema = z
  .object({ contractSeasons: z.number().int().min(1).max(COACH_CONTRACT_SEASONS_MAX) })
  .strict();
export type SignCoachBody = z.infer<typeof SignCoachBodySchema>;

export const SIGN_COACH_ERROR_CODES = [
  "already_signed_this_week",
  "insufficient_funds",
  "wage_cap_exceeded",
] as const;

/** Kovma hataları (409): hoca yok, bütçe tazminata yetmiyor. */
export const FIRE_COACH_ERROR_CODES = ["no_coach", "insufficient_funds"] as const;

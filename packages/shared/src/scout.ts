import { z } from "zod";
import { MoneySchema } from "./auction";
import { IdSchema, IsoDateTimeSchema } from "./common";

/**
 * Genç yetenek avcısı (GAME_DESIGN › PAF takım ve altyapı; Hamıbıra kararı, 2026-12-02). Kulüp,
 * altyapısına genç bulan bir avcı tutar. Avcı antrenör gibi **doğrudan anlaşmayla** tutulur (Halit
 * kararı, 2026-12-04; açık artırma kalktı): kulübe her hafta kendine özel bir aday listesi gelir,
 * menajer beğendiğini sabit maaş ve imza ücretiyle imzalar (`ScoutShortlistSchema`). Sözleşmesi 1–3
 * sezondur, erken göndermek kalan maaşın yarısına mal olur.
 *
 * Tek bir yeteneği vardır (1–20). Her sezon başında PAF'a gelen gençlerin **ortalama potansiyelini
 * ve wonderkid ihtimalini** avcının yeteneği belirler (genç **sayısını** altyapı tesisi belirler).
 * Avcısı olmayan kulübe gençler yine gelir ama en zayıf seviyede. Avcı ayrıca her hafta genç önerir
 * (`YouthProspectsSchema`; Halit kararı, 2026-12-24); avcısız kulübe öneri gelmez.
 *
 * Görünürlük antrenörle aynıdır: her kulübün avcısının adı, yaşı ve yeteneği herkese açık; maaş
 * ve sözleşme yalnızca kulübün sahibine (`ClubScout`).
 */
export const ScoutAbilitySchema = z.number().int().min(1).max(20);

/** Herkese açık avcı bilgisi. */
export const ScoutPublicSchema = z
  .object({
    id: IdSchema,
    clubId: IdSchema.nullable(),
    firstName: z.string().min(1),
    lastName: z.string().min(1),
    age: z.number().int().min(25).max(80),
    /** Genç bulma yeteneği (1–20). */
    ability: ScoutAbilitySchema,
  })
  .strict();
export type ScoutPublic = z.infer<typeof ScoutPublicSchema>;

/**
 * Bu avcıyla (ya da avcısız) sezon başında gelecek gençlerin beklenen kalitesi: ekranda "avcın ne
 * getirir" bilgisini göstermek için. Sayılar sunucudaki `settings`'ten gelir.
 */
export const ScoutOutlookSchema = z
  .object({
    /** Gençlerin ortalama potansiyeli. */
    averagePotential: z.number().min(1).max(100),
    /** Genç başına wonderkid (PO 85+) ihtimali, 0–1. */
    wonderkidChance: z.number().min(0).max(1),
    /** Altyapı seviyesine göre sezonda avcının getireceği genç sayısı. */
    intakeCount: z.number().int().min(0),
    /**
     * Kadroyu tamamlamak için gelecek dolgu genç sayısı (GAME_DESIGN › PAF takım ve altyapı ›
     * Dolgu genç): bugünkü PAF kadrosuna göre tahmin (sezon sonunda 21'i geçecekler düşülür).
     */
    fillCount: z.number().int().min(0),
    /** Dolgu gençlerin ortalama potansiyeli. */
    fillAveragePotential: z.number().min(1).max(100),
    /** Avcının her hafta önereceği genç sayısı (avcı yoksa 0) ve ortalama potansiyelleri. */
    weeklyCount: z.number().int().min(0),
    weeklyAveragePotential: z.number().min(1).max(100),
  })
  .strict();
export type ScoutOutlook = z.infer<typeof ScoutOutlookSchema>;

/** Kulübün avcısı ve sözleşmesi (yalnızca kulübün sahibine). Avcı yoksa `scout: null`. */
export const ClubScoutSchema = z
  .object({
    clubId: IdSchema,
    scout: ScoutPublicSchema.nullable(),
    contract: z
      .object({
        /** Sezonluk maaş (€). */
        salary: MoneySchema,
        /** Sözleşmenin bittiği sezon (dahil). */
        untilSeason: z.number().int().min(1),
        seasonsLeft: z.number().int().min(1),
        /** Şimdi gönderilirse ödenecek tazminat: kalan maaşın yarısı. */
        fireCost: MoneySchema,
      })
      .strict()
      .nullable(),
    /** Sıradaki sezon başında gelecek gençlerin beklenen kalitesi (avcı yoksa en zayıf seviye). */
    outlook: ScoutOutlookSchema,
  })
  .strict();
export type ClubScout = z.infer<typeof ClubScoutSchema>;

/** Avcı sözleşmesi en fazla bu kadar sezon (antrenörle aynı). */
export const SCOUT_CONTRACT_SEASONS_MAX = 3;

/**
 * Doğrudan anlaşma (GAME_DESIGN › Genç yetenek avcısı; kurallar antrenörünkiyle aynı, bkz. coach.ts ›
 * `CoachShortlistSchema`). Adayların yeteneği kulübün ilk 11 gücüne, sayısı ve kayması kulübün scout
 * ağı tesisine göre belirlenir; liste haftada bir, haftanın son maç günü işinden sonra yenilenir,
 * imzalanmayan adaylar listeyle gider. Antrenör ve avcı listeleri ayrıdır. Liste yalnızca kulübün
 * sahibine görünür (403).
 */
export const ScoutCandidateSchema = z
  .object({
    id: IdSchema,
    /** Aday henüz kimsenin değil: `clubId` null. */
    scout: ScoutPublicSchema,
    /** Sezonluk maaş (€, `scout.salary`). */
    salary: MoneySchema,
    /** Tek seferlik imza ücreti (€, `scout.basePriceMultiple`). */
    signingFee: MoneySchema,
    /** Bu avcıyla sıradaki sezon başında gelecek gençlerin beklenen kalitesi. */
    outlook: ScoutOutlookSchema,
  })
  .strict();
export type ScoutCandidate = z.infer<typeof ScoutCandidateSchema>;

export const ScoutShortlistSchema = z
  .object({
    clubId: IdSchema,
    candidates: z.array(ScoutCandidateSchema),
    /** Listenin bir sonraki yenilenme zamanı (haftanın son maç günü işinden sonra). */
    refreshesAt: IsoDateTimeSchema,
    /** Bu hafta avcı imzalandı mı (haftada en fazla bir). */
    signedThisWeek: z.boolean(),
    /** İmzalanırsa mevcut avcının tazminatı (gönderme kuralı); avcı yoksa null. */
    replaceCost: MoneySchema.nullable(),
    /** Kullanılabilir bütçe (bütçe − açık artırma blokesi). */
    available: MoneySchema,
    serverTime: IsoDateTimeSchema,
  })
  .strict();
export type ScoutShortlist = z.infer<typeof ScoutShortlistSchema>;

/**
 * İmza: sözleşme süresi (1–3 sezon) seçilir. İmza ücreti ve (varsa) eski avcının tazminatı bütçeden
 * hemen düşer; maaş maaş tavanına karşı denetlenir. Yanıt kulübün yeni avcısıdır. Hatalar: 403 sahibi
 * değil; 404 `candidate_not_found` (aday listede yok ya da liste yenilendi); 409
 * `SIGN_SCOUT_ERROR_CODES`. İşlem kaydı yok (oyun işlemi).
 */
export const SignScoutBodySchema = z
  .object({ contractSeasons: z.number().int().min(1).max(SCOUT_CONTRACT_SEASONS_MAX) })
  .strict();
export type SignScoutBody = z.infer<typeof SignScoutBodySchema>;

export const SIGN_SCOUT_ERROR_CODES = [
  "already_signed_this_week",
  "insufficient_funds",
  "wage_cap_exceeded",
] as const;

/** Gönderme hataları (409): avcı yok, bütçe tazminata yetmiyor. */
export const FIRE_SCOUT_ERROR_CODES = ["no_scout", "insufficient_funds"] as const;

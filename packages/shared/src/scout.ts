import { z } from "zod";
import { AuctionFinanceSchema, AuctionSchema, MoneySchema } from "./auction";
import { IdSchema, IsoDateTimeSchema } from "./common";

/**
 * Genç yetenek avcısı (GAME_DESIGN › PAF takım ve altyapı; Hamıbıra kararı, 2026-12-02). Kulüp,
 * altyapısına genç bulan bir avcı tutar. Avcı antrenör gibi kiralanır: yaz transfer döneminde
 * havuza çıkar, aynı açık artırma kurallarıyla (bloke, %5 artış, son dakika uzatması) tutulur,
 * sözleşmesi 1–3 sezondur, erken göndermek kalan maaşın yarısına mal olur.
 *
 * Tek bir yeteneği vardır (1–20). Her sezon başında PAF'a gelen gençlerin **ortalama potansiyelini
 * ve wonderkid ihtimalini** avcının yeteneği belirler (genç **sayısını** altyapı tesisi belirler).
 * Avcısı olmayan kulübe gençler yine gelir ama en zayıf seviyede.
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
    /** Altyapı seviyesine göre sezonda gelecek genç sayısı. */
    intakeCount: z.number().int().min(0),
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

/** Avcı havuzundaki bir avcı; teklif alanları oyuncu `Lot`'uyla aynı anlamdadır. */
export const ScoutLotSchema = z
  .object({
    id: IdSchema,
    scout: ScoutPublicSchema,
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
export type ScoutLot = z.infer<typeof ScoutLotSchema>;

export const ScoutAuctionStateSchema = z
  .object({
    auction: AuctionSchema.nullable(),
    lots: z.array(ScoutLotSchema),
    /** Bloke; oyuncu, antrenör ve avcı tekliflerinin toplamıdır. Kulübü olmayan kullanıcıda null. */
    finance: AuctionFinanceSchema.nullable(),
    /** Bir avcı kazanılırsa mevcut avcının tazminatı; avcı yoksa null. */
    replaceCost: MoneySchema.nullable(),
    serverTime: IsoDateTimeSchema,
  })
  .strict();
export type ScoutAuctionState = z.infer<typeof ScoutAuctionStateSchema>;

export const PlaceScoutBidResponseSchema = z
  .object({ lot: ScoutLotSchema, finance: AuctionFinanceSchema })
  .strict();

/** Gönderme hataları (409): avcı yok, bütçe tazminata yetmiyor. */
export const FIRE_SCOUT_ERROR_CODES = ["no_scout", "insufficient_funds"] as const;

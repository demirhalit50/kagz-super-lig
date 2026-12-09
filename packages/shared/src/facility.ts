import { z } from "zod";
import { MoneySchema } from "./auction";
import { IdSchema, IsoDateTimeSchema } from "./common";

/**
 * Tesisler (GAME_DESIGN › Stadyum ve ekonomi, PAF takım ve altyapı): stadyum ve altyapı, 5'er
 * seviye. Her seviyenin inşaat süresi `levels[].constructionDays`'tedir (2., 3., 4., 5. seviye için
 * 2, 3, 5, 7 gün; kullanıcı kararı, 2026-12-09, önce her seviye 14 gün); seviye arttıkça bakım
 * maliyeti yükselir, getirisi azalır. Stadyum kapasiteyi (bilet geliri), altyapı
 * her sezon gelen genç **sayısını** belirler. Gençlerin kalitesi (ortalama potansiyel, wonderkid
 * ihtimali) seviyeye değil kulübün genç yetenek avcısına bağlıdır (bkz. scout.ts): `youth`
 * içindeki bu iki alan her seviyede kulübün o anki avcısının değerini taşır. Ev sahibi avantajı
 * stadyumdan bağımsızdır.
 *
 * Seviye tablosu (kapasite, bedel, bakım) sunucuda `settings`'tedir ve yanıtta `levels` olarak
 * gelir; web sayı tutmaz.
 *
 * Halit kararları (öneri, 2026-12-01):
 * - Tesis seviyeleri ve inşaatlar **herkese açık**; bütçe bilgisi (`available`) yalnızca sahibine.
 * - İnşaat bedeli başlarken **peşin** ödenir (`investment` hareketi); başlayan inşaat iptal edilmez.
 * - Stadyum ve altyapı aynı anda ayrı ayrı inşa edilebilir; bir tesiste aynı anda tek seviye.
 * - İnşaat sürerken eski seviye geçerlidir; yeni bakım maliyeti bitince başlar.
 */

export const FACILITY_KINDS = ["stadium", "academy"] as const;
export const FacilityKindSchema = z.enum(FACILITY_KINDS);
export type FacilityKind = z.infer<typeof FacilityKindSchema>;

/**
 * Scout ağı (Halit kararı, 2026-12-04; GAME_DESIGN › Stadyum ve ekonomi › Scout ağı): üçüncü
 * tesis, aynı kurallar (5 seviye, inşaat, peşin bedel, bakım). Antrenör (ve genç yetenek avcısı)
 * aday listesinin uzunluğunu ve kalitesini belirler. Sunucu tesis türlerine ekleyene kadar
 * `FacilityKindSchema`'da değil; yükseltmesi ayrı uçtan (`upgradeScoutNetwork`).
 */
export const SCOUT_NETWORK = "scoutNetwork";
export const FacilityAnyKindSchema = z.enum([...FACILITY_KINDS, SCOUT_NETWORK]);
export type FacilityAnyKind = z.infer<typeof FacilityAnyKindSchema>;

export const FACILITY_LABELS: Record<FacilityAnyKind, string> = {
  stadium: "Stadyum",
  academy: "Altyapı tesisi",
  scoutNetwork: "Scout ağı",
};

export const FACILITY_MAX_LEVEL = 5;
const LevelSchema = z.number().int().min(1).max(FACILITY_MAX_LEVEL);

/**
 * Bir seviyenin özellikleri. Stadyumda `capacity`, altyapıda `youth`, scout ağında `shortlist`
 * dolu; diğerleri null (`shortlist` scout ağı dışında gönderilmeyebilir).
 */
export const FacilityLevelSchema = z
  .object({
    level: LevelSchema,
    /** Bu seviyeye yükseltme bedeli (1. seviyede 0). */
    upgradeCost: MoneySchema,
    /** Bu seviyenin inşaat süresi (gün; 1. seviyede 0). */
    constructionDays: z.number().int().min(0),
    /** Sezonluk bakım maliyeti. */
    upkeepPerSeason: MoneySchema,
    capacity: z.number().int().min(0).nullable(),
    youth: z
      .object({
        /** Sezon başında gelen genç sayısı. */
        perSeason: z.number().int().min(0),
        averagePotential: z.number().int().min(1).max(100),
        /** Genç başına PO 85+ ihtimali, yüzde. */
        wonderkidPercent: z.number().min(0).max(100),
      })
      .strict()
      .nullable(),
    shortlist: z
      .object({
        /** Haftalık aday sayısı. */
        candidates: z.number().int().min(0),
        /** Aday seviyesi kayması (antrenörde altı özellik ortalamasına, avcıda yeteneğe eklenir). */
        levelShift: z.number().min(0),
      })
      .strict()
      .nullable()
      .optional(),
  })
  .strict();
export type FacilityLevel = z.infer<typeof FacilityLevelSchema>;

export const FacilitySchema = z
  .object({
    kind: FacilityAnyKindSchema,
    level: LevelSchema,
    /** Süren inşaat; yoksa null. */
    construction: z
      .object({
        toLevel: LevelSchema,
        startedAt: IsoDateTimeSchema,
        completesAt: IsoDateTimeSchema,
      })
      .strict()
      .nullable(),
    /** 1'den 5'e tüm seviyeler (sunucu `settings`'inden). */
    levels: z.array(FacilityLevelSchema).length(FACILITY_MAX_LEVEL),
  })
  .strict();
export type Facility = z.infer<typeof FacilitySchema>;

export const ClubFacilitiesSchema = z
  .object({
    clubId: IdSchema,
    stadium: FacilitySchema,
    academy: FacilitySchema,
    /** Scout ağı; sunucu eklenene kadar gelmeyebilir (web kartı o zaman göstermez). */
    scoutNetwork: FacilitySchema.optional(),
    /** Kullanılabilir bütçe (bütçe − açık artırma blokesi). Yalnızca sahibine; başkasına null. */
    available: MoneySchema.nullable(),
  })
  .strict();
export type ClubFacilities = z.infer<typeof ClubFacilitiesSchema>;

/** Yükseltme hataları (409). */
export const UPGRADE_FACILITY_ERROR_CODES = [
  "max_level",
  "under_construction",
  "insufficient_funds",
] as const;

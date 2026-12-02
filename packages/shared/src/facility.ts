import { z } from "zod";
import { MoneySchema } from "./auction";
import { IdSchema, IsoDateTimeSchema } from "./common";

/**
 * Tesisler (GAME_DESIGN › Stadyum ve ekonomi, PAF takım ve altyapı): stadyum ve altyapı, 5'er
 * seviye. Her seviye inşaatı `constructionDays` gün sürer (14; Hamıbıra kararı, 2026-12-02); seviye
 * arttıkça bakım maliyeti yükselir, getirisi azalır. Stadyum kapasiteyi (bilet geliri), altyapı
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

export const FACILITY_LABELS: Record<FacilityKind, string> = {
  stadium: "Stadyum",
  academy: "Altyapı tesisi",
};

export const FACILITY_MAX_LEVEL = 5;
const LevelSchema = z.number().int().min(1).max(FACILITY_MAX_LEVEL);

/** Bir seviyenin özellikleri. Stadyumda `capacity`, altyapıda `youth` dolu; diğeri null. */
export const FacilityLevelSchema = z
  .object({
    level: LevelSchema,
    /** Bu seviyeye yükseltme bedeli (1. seviyede 0). */
    upgradeCost: MoneySchema,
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
  })
  .strict();
export type FacilityLevel = z.infer<typeof FacilityLevelSchema>;

export const FacilitySchema = z
  .object({
    kind: FacilityKindSchema,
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
    /** Kullanılabilir bütçe (bütçe − açık artırma blokesi). Yalnızca sahibine; başkasına null. */
    available: MoneySchema.nullable(),
    /** Bir seviye inşaatının süresi (gün). */
    constructionDays: z.number().int().min(1),
  })
  .strict();
export type ClubFacilities = z.infer<typeof ClubFacilitiesSchema>;

/** Yükseltme hataları (409). */
export const UPGRADE_FACILITY_ERROR_CODES = [
  "max_level",
  "under_construction",
  "insufficient_funds",
] as const;

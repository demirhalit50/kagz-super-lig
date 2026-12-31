import { z } from "zod";
import {
  AttributeDeltaSchema,
  AttributeKeySchema,
  AttributesSchema,
  VisibleAttributesSchema,
} from "./attributes";
import { IdSchema, IsoDateTimeSchema } from "./common";

export const POSITIONS = [
  "GK",
  "CB",
  "LB",
  "RB",
  "DM",
  "CM",
  "AM",
  "LM",
  "RM",
  "LW",
  "RW",
  "ST",
] as const;
export const PositionSchema = z.enum(POSITIONS);
export type Position = z.infer<typeof PositionSchema>;

export const POSITION_LABELS: Record<Position, string> = {
  GK: "KL",
  CB: "STP",
  LB: "SLB",
  RB: "SĞB",
  DM: "DOS",
  CM: "MO",
  AM: "OOS",
  LM: "SLO",
  RM: "SĞO",
  LW: "SLK",
  RW: "SĞK",
  ST: "SF",
};

/**
 * Kişilik (GAME_DESIGN › Kişilik). Çoğunluk standarttır (kullanıcı isteği, 2026-12-07); diğerleri
 * gelişim hızını biraz değiştirir, maça küçük etkilerle yansır (GAME_DESIGN › Kişilik maçta) ve
 * spikerin haberlerine malzeme olur.
 */
export const PERSONALITIES = [
  "standard",
  "ambitious",
  "lazy",
  "professional",
  "mediaDarling",
] as const;
export const PersonalitySchema = z.enum(PERSONALITIES);
export type Personality = z.infer<typeof PersonalitySchema>;

export const PERSONALITY_LABELS: Record<Personality, string> = {
  standard: "Standart",
  ambitious: "Hırslı",
  lazy: "Tembel",
  professional: "Profesyonel",
  mediaDarling: "Medya düşkünü",
};

/**
 * Kişiliğin maçtaki etkisi, oyuncu profilinde gösterilen tek cümle (GAME_DESIGN › Kişilik maçta).
 * Sayılar ayardan (`engine.personality.*`) geldiği için metinde yer almaz.
 */
export const PERSONALITY_DESCRIPTIONS: Record<Personality, string> = {
  standard: "Maçta ek bir etkisi yok.",
  ambitious: "Derbide, kupa finalinde ve play-off maçında bütün özellikleri biraz artar.",
  lazy: "Maçta çalışkanlığı 3 puan düşük sayılır; 75. dakikadan sonra kondisyonu daha hızlı düşer.",
  professional: "Günün formu çok kötü çıkmaz; çıkarsa kötü sayılır.",
  mediaDarling: "Basın toplantısının moral etkisi onda iki katıdır.",
};

export const AGING_PROFILES = ["early", "normal", "late"] as const;
export const AgingProfileSchema = z.enum(AGING_PROFILES);
export type AgingProfile = z.infer<typeof AgingProfileSchema>;

/** Potansiyel istemciye yalnızca aralık olarak gider (GAME_DESIGN: Görünürlük). */
export const PotentialRangeSchema = z
  .object({
    min: z.number().int().min(1).max(100),
    max: z.number().int().min(1).max(100),
  })
  .strict()
  .refine((r) => r.min <= r.max, "min, max'tan büyük olamaz");
export type PotentialRange = z.infer<typeof PotentialRangeSchema>;

/**
 * Sezon puan ortalaması: oyuncunun bu sezon oynanmış maçlardaki puanlarının ortalaması (bir
 * ondalık) ve puan aldığı maç sayısı. Sürmekte olan (canlı) maç sayılmaz.
 */
export const SeasonRatingSchema = z
  .object({
    average: z.number().min(1).max(10),
    matches: z.number().int().min(1),
  })
  .strict();
export type SeasonRating = z.infer<typeof SeasonRatingSchema>;

/**
 * "Süre istiyor" etiketi (GAME_DESIGN › Süre isteyen oyuncu). Oyuncu sakat ya da cezalı değilken,
 * MY'si kulübünün son lig maçına çıkan ilk 11'in ortalamasından yüksekken ve kulübünün son lig
 * maçlarında (medya düşkünü oyuncuda daha az maç yeter) çok az oynadıysa etiketi alır. Bir lig
 * maçında yeterince oynayınca, sakatlanınca ya da kulüpten (A takımdan) ayrılınca kalkar. Sayılar
 * `settings` › `playingTime.*`. Yalnızca menajeri olan kulüplerde verilir (bot kulüpte yok).
 */
export const WantsPlayingTimeSchema = z
  .object({
    /** Etiketin verildiği an (o lig maçının kesinleştiği an). */
    since: IsoDateTimeSchema,
  })
  .strict();
export type WantsPlayingTime = z.infer<typeof WantsPlayingTimeSchema>;

/**
 * Kiralık oyuncu (GAME_DESIGN › Kiralık oyuncu). Oyuncu `clubId`'deki kulüpte (kiralayan) oynar;
 * `fromClubId` sahibi olan kulüptür ve oyuncu `untilSeason` sezonunun sonunda oraya döner. Sahibi
 * olan kulübe karşı resmi maçta (lig, kupa, play-off) oynayamaz. Herkese açık.
 */
export const PlayerLoanSchema = z
  .object({
    fromClubId: IdSchema,
    untilSeason: z.number().int().min(1),
  })
  .strict();
export type PlayerLoan = z.infer<typeof PlayerLoanSchema>;

const playerBaseShape = {
  id: IdSchema,
  clubId: IdSchema.nullable(),
  /** Yalnızca kiralık oynayan oyuncuda (isteğe bağlı, geriye uyumlu). */
  loan: PlayerLoanSchema.optional(),
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  age: z.number().int().min(14).max(45),
  position: PositionSchema,
  shirtNumber: z.number().int().min(1).max(99).nullable(),
  attributes: AttributesSchema,
  /** Mevcut yetenek (MY), 1–100. Özelliklerin mevkiye göre ağırlıklı ortalaması. */
  currentAbility: z.number().int().min(1).max(100),
  personality: PersonalitySchema,
  /**
   * Kadro dışı kalma (GAME_DESIGN › Sakatlık ve kart cezaları). Herkese açık; sunucu doldurur,
   * isteğe bağlı (geriye uyumlu). `injuredMatches` / `suspendedMatches`: oyuncunun kulübünün kaç
   * maçında daha oynayamayacağı (0 ya da yok: oynayabilir). `yellowCards`: bu sezon ceza sınırına
   * doğru biriken sarı kart.
   */
  injuredMatches: z.number().int().min(0).optional(),
  /**
   * Zamanla sakatlık (Halit kararı, 2026-12-06; GAME_DESIGN › Sakatlık ve kart cezaları): oyuncu bu
   * ana kadar sakat; bu andan sonra başlayan maçlarda oynayabilir. Sunucu yazınca `injuredMatches`
   * yerine bu kullanılır (ikisi de varsa bu esas). İsteğe bağlı (geriye uyumlu).
   */
  injuredUntil: IsoDateTimeSchema.nullable().optional(),
  suspendedMatches: z.number().int().min(0).optional(),
  yellowCards: z.number().int().min(0).optional(),
  /**
   * Emeklilik (GAME_DESIGN › Yaşlanma ve emeklilik). Herkese açık; sunucu doldurur, isteğe bağlı
   * (geriye uyumlu). `retiresAfterSeason`: oyuncu bu sezonun sonunda futbolu bırakacağını açıkladı
   * (bir sezon önceden duyurulur). `retiredSeason`: bu sezonun sonunda emekli oldu; artık hiçbir
   * kulüpte değildir (`clubId: null`), profili geçmiş için durur.
   */
  retiresAfterSeason: z.number().int().min(1).optional(),
  retiredSeason: z.number().int().min(1).optional(),
};

/**
 * İstemciye gönderilebilen oyuncu. API yanıtları YALNIZCA bunu kullanır.
 * `.strict()`: gizli bir alan yanlışlıkla eklenirse parse hata verir.
 */
export const PlayerPublicSchema = z
  .object({
    ...playerBaseShape,
    /** Lig genelinde benzersiz fotoğraf sırası. Eski istemciler ve kayıtlar için isteğe bağlı. */
    portraitSlot: z.number().int().nonnegative().nullish(),
    /**
     * Görünen özellikler: tam puan + ara puan, 0,2 adımlı (14,4 ekranda 72). Maçta da bu değerler
     * geçerlidir (GAME_DESIGN › Oyuncu modeli › Ara puanlar). `currentAbility` tam puanlardan
     * hesaplanır.
     */
    attributes: VisibleAttributesSchema,
    potentialRange: PotentialRangeSchema,
    /**
     * Bu sezonki maç puanı ortalaması (GAME_DESIGN › Maç sonu raporu). Herkese açık; yalnızca
     * kadro ve oyuncu profili doldurur, puanlı maçı olmayan oyuncuda yoktur (geriye uyumlu).
     */
    seasonRating: SeasonRatingSchema.optional(),
    /**
     * "Süre istiyor" etiketi (GAME_DESIGN › Süre isteyen oyuncu): iyi olduğu halde az oynayan A
     * takım oyuncusu. Herkese açık; oyuna (güç, gelişim, moral) etkisi yoktur. Yalnızca kadro,
     * oyuncu profili ve takas tahtası doldurur; etiketi olmayan oyuncuda yoktur (geriye uyumlu).
     */
    wantsPlayingTime: WantsPlayingTimeSchema.optional(),
    /**
     * Oyuncu değeri (€): güncel taban fiyat, MY ve yaştan (GAME_DESIGN › Oyuncu ve kadro
     * değerleri). Herkese açık; yalnızca kadro ve oyuncu profili doldurur (geriye uyumlu).
     */
    marketValue: z.number().int().min(0).optional(),
  })
  .strict();
export type PlayerPublic = z.infer<typeof PlayerPublicSchema>;

/**
 * Yalnızca sunucuda kullanılan oyuncu. Gizli değerleri içerir.
 * UYARI: Bu şema hiçbir API yanıt şemasında kullanılamaz (contract.test.ts kontrol eder).
 */
export const PlayerInternalSchema = z
  .object({
    ...playerBaseShape,
    /**
     * Özellik başına birikmiş kesirli gelişim (0–1). GİZLİ: ham değer gelişim hızını ele verir;
     * istemciye yalnızca beşte birlik adımı gider (`visibleAttributes`). Yoksa ara puan yok.
     */
    attributeProgress: z.partialRecord(AttributeKeySchema, z.number().min(0).max(1)).optional(),
    /** PO: Oyuncunun çıkabileceği MY tavanı (1–100). GİZLİ. */
    potential: z.number().int().min(1).max(100),
    /** GK: Gelişim katsayısı, 0,6–1,4. GİZLİ. */
    growthRate: z.number().min(0.6).max(1.4),
    /** Yaşlanma profili. GİZLİ. */
    agingProfile: AgingProfileSchema,
  })
  .strict();
export type PlayerInternal = z.infer<typeof PlayerInternalSchema>;

/** Gizli alan adları. Sızıntı testlerinde kullanılır. */
export const SECRET_PLAYER_FIELDS = [
  "potential",
  "growthRate",
  "agingProfile",
  "attributeProgress",
] as const;

/**
 * Sezon sonu MY noktası (GAME_DESIGN > Görünürlük: gelişim katsayısı gizli, yerine sezon sezon
 * MY grafiği). İçinde bulunulan sezonun noktası güncel MY'dir. `age` o sezondaki yaşı.
 */
export const AbilityHistoryPointSchema = z
  .object({
    season: z.number().int().min(1),
    age: z.number().int().min(14).max(45),
    currentAbility: z.number().int().min(1).max(100),
  })
  .strict();
export type AbilityHistoryPoint = z.infer<typeof AbilityHistoryPointSchema>;

/** Gelişim oklarının baktığı süre: son kaç haftalık gelişim (görünüm seçimi, oyun kuralı değil). */
export const ATTRIBUTE_CHANGE_WEEKS = 4;

/**
 * Gelişim okları (kullanıcı isteği, 2026-12-04): özelliklerin son haftalardaki değişimi. Açık
 * değerlerin farkıdır (güncel özellik eksi `weeks` hafta önceki haftalık gelişim kaydı); gizli
 * değer içermez.
 */
export const AttributeChangesSchema = z
  .object({
    /** Karşılaştırılan hafta sayısı; kayıt azsa `ATTRIBUTE_CHANGE_WEEKS`'ten az. */
    weeks: z.number().int().min(1),
    /** Yalnızca değişen özellikler: artı gelişme, eksi düşüş (ara puan adımlı; 0,2 ekranda 1). */
    changes: z.partialRecord(AttributeKeySchema, AttributeDeltaSchema),
  })
  .strict();
export type AttributeChanges = z.infer<typeof AttributeChangesSchema>;

/**
 * Oyuncu profili: açık oyuncu verisi + sezon sezon MY geçmişi (eskiden yeniye, sezon başına
 * bir nokta). Gizli değerler yoktur (`PlayerPublicSchema` strict).
 */
export const PlayerProfileSchema = z
  .object({
    player: PlayerPublicSchema,
    history: z.array(AbilityHistoryPointSchema),
    /**
     * Gelişim okları. İsteğe bağlı (geriye uyumlu): oyuncunun en az iki haftalık gelişim kaydı
     * yoksa gelmez.
     */
    attributeChanges: AttributeChangesSchema.optional(),
  })
  .strict();
export type PlayerProfile = z.infer<typeof PlayerProfileSchema>;

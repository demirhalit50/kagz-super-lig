import { z } from "zod";
import { VisibleAttributesSchema } from "./attributes";
import { IdSchema } from "./common";
import { KitDesignSchema } from "./kit";
import { LiveTacticOrderSchema } from "./live-tactic";
import { MatchStatsSchema, ScoreSchema } from "./match";
import { PersonalitySchema, PositionSchema } from "./player";
import { TacticSchema } from "./tactic";

/**
 * Doğrulanabilir maçlar (GAME_DESIGN › Admin paneli ve güven › commit-reveal).
 *
 * Taahhüt (maçtan önce herkese açık):
 * - `seedHash` = sha256(seed): fikstür üretilirken.
 * - `inputHash` = sha256(`matchInputPreimage(seed, input)`): maçtan 1 saat önce, taktik kilidiyle
 *   birlikte. Girdi o anda dondurulur: iki takımın kadrosu (yalnızca görünen özellikler), taktiği
 *   ve motor ayarları. Özet gizli seed'le tuzlandığı için girdi (rakibin taktiği) özetinden
 *   tahmin edilemez.
 *
 * Açıklama (maç oynandıktan sonra, `getMatchVerification`): seed ve girdi. İsteyen herkes iki
 * özeti yeniden hesaplar ve maçı aynı motor sürümüyle yeniden oynatıp aynı sonucu alır:
 * `pnpm --filter @kagz/engine verify <indirilen dosya>`.
 */

/** Motora giren oyuncu: yalnızca görünen değerler (gizli değerler girdide YOKTUR; şema reddeder). */
export const MatchInputPlayerSchema = z
  .object({
    id: IdSchema,
    name: z.string(),
    shirtNumber: z.number().int().nullable(),
    position: PositionSchema,
    age: z.number().int(),
    /** Görünen özellikler (tam puan + ara puan; ara puanlardan önce kilitlenen maçta tam sayı). */
    attributes: VisibleAttributesSchema,
    /** Maça giriş kondisyonu (0–100); yoksa 100. */
    condition: z.number().optional(),
    /** Günün formu (−2…+2); yoksa 0. */
    form: z.number().optional(),
    /**
     * Oyuncu morali (GAME_DESIGN › Oyuncu morali; −2…+2): sunucu son maçlardan hesaplar, kilitte
     * dondurur. Normal (0) ise ya da bu özellikten önce kilitlenen maçta yok.
     */
    morale: z.number().int().min(-2).max(2).optional(),
    /**
     * Kişilik (GAME_DESIGN › Kişilik maçta; oyuncu profilinde zaten herkese açık). Motor maçtaki
     * küçük etkileri bundan uygular. Bu özellikten önce kilitlenen maçta yok (etkisiz).
     */
    personality: PersonalitySchema.optional(),
  })
  .strict();

const Loss = z.number().min(0).max(0.5);

export const MatchInputTeamSchema = z
  .object({
    meta: z
      .object({ id: z.string(), name: z.string(), owner: z.string().nullable().optional() })
      .strict()
      .optional(),
    players: z.array(MatchInputPlayerSchema),
    tactic: TacticSchema,
    /**
     * Antrenörün maça etkileri (GAME_DESIGN › Antrenör): kondisyonerin sakatlık riski çarpanı ve
     * yeni formasyona (senaryo formasyonları dahil) alışma kaybı. Sunucu kilit anında hesaplar;
     * etkisizse alan hiç yazılmaz.
     */
    staff: z
      .object({
        injuryRisk: z.number().min(0).max(3).optional(),
        unfamiliarity: z.number().min(0).max(0.5).optional(),
        /** Senaryo formasyonlarının alışma kaybı (paket 2), senaryoya göre. */
        scenarioUnfamiliarity: z
          .object({
            losing: Loss.optional(),
            winning: Loss.optional(),
            concededEarly: Loss.optional(),
            drawingLate: Loss.optional(),
            downToTen: Loss.optional(),
          })
          .strict()
          .optional(),
        /** Analistin karşı taktik etkisi (GAME_DESIGN › Analist › Maça küçük etki), 0–1. */
        counterBonus: z.number().min(0).max(1).optional(),
      })
      .strict()
      .optional(),
    /**
     * Basın toplantısından gelen moral (GAME_DESIGN › Basın toplantısı): o maçta bütün
     * özelliklere eklenen değer (ör. ±0,25). Kilit anında hesaplanır; moral normalse alan yoktur.
     */
    moraleBonus: z.number().min(-2).max(2).optional(),
    /** Kupa ateşi (GAME_DESIGN › Lig kupası): ligde çok aşağıdaki takıma o maçta eklenen değer. */
    underdogBonus: z.number().min(0).max(2).optional(),
  })
  .strict();

/**
 * Kavga ayarları (kilitte, iki kulübün gerginliğinden; sayılar `settings` › `brawl.*`). `chance`
 * maç başına olasılıktır; motor bunu kartla biten faullere (kıvılcım) böler.
 */
export const BrawlConfigSchema = z
  .object({
    /** Maçta kavga çıkma olasılığı (0–1): gerginlik × `brawl.chancePerTension`, en çok `brawl.maxChance`. */
    chance: z.number().min(0).max(1),
    /** Kavgayı başlatanın doğrudan kırmızı görme olasılığı (yoksa sarı). */
    redChance: z.number().min(0).max(1),
    /** Kavgada kart gören oyuncu sayısı aralığı (başlatan dahil). */
    minCards: z.number().int().min(1).max(8),
    maxCards: z.number().int().min(1).max(8),
  })
  .strict()
  .refine((b) => b.minCards <= b.maxCards, { message: "minCards > maxCards" });
export type BrawlConfig = z.infer<typeof BrawlConfigSchema>;

/**
 * Havadan gelen topa (orta, korner) vuruş oranları (GAME_DESIGN › Vuruş tipi; `settings` ›
 * `engine.aerialShots`): ortalama oyuncunun vole ve rövaşata deneme olasılığı, gerisi kafa.
 */
export const AerialShotRatesSchema = z
  .object({
    volley: z.number().min(0).max(1),
    bicycle: z.number().min(0).max(1),
  })
  .strict()
  .refine((r) => r.volley + r.bicycle <= 1, { message: "volley + bicycle > 1" });
export type AerialShotRates = z.infer<typeof AerialShotRatesSchema>;

/**
 * Kişiliğin maça etkileri (GAME_DESIGN › Kişilik maçta; `settings` › `engine.personality.*`).
 * Profesyonelin formu ve medya düşkününün morali sayı gerektirmez (motorun sabitleri).
 */
export const PersonalityEffectsSchema = z
  .object({
    /**
     * Hırslı oyuncunun bütün özelliklerine eklenen değer. Yalnızca büyük maçta (derbi, kupa
     * finali, play-off) sıfırdan büyüktür: sunucu kilitte `engine.personality.ambitiousBigMatch`
     * yazar, diğer maçlarda 0.
     */
    ambitiousBonus: z.number().min(0).max(2),
    /** Tembel oyuncunun 75. dakikadan sonra kondisyon kaybındaki artış oranı (0,15 = %15). */
    lazyLateDrain: z.number().min(0).max(1),
  })
  .strict();
export type PersonalityEffects = z.infer<typeof PersonalityEffectsSchema>;

/** Motor ayarları (`settings` › `engine.*`); verilmeyenler motorun varsayılanıdır. */
export const MatchInputConfigSchema = z
  .object({
    homeAdvantage: z.number(),
    xgMultiplier: z.number(),
    tacticStrength: z.number(),
    substitutions: z.boolean(),
    tacticalMovement: z.boolean(),
    matchLengthSeconds: z.number(),
    frameIntervalSeconds: z.number(),
    recordFrames: z.boolean(),
    /** Kart olasılığı çarpanı (derbide `derby.cardMultiplier`); yoksa 1. */
    cardMultiplier: z.number().min(1).max(3),
    /** Kupa: normal süre berabere biterse uzatma (saniye); yoksa 0. */
    extraTimeSeconds: z.number().min(0).max(3600),
    /** Kupa: eşitlik sürerse penaltı atışları. */
    penaltyShootout: z.boolean(),
    /**
     * Kavga (GAME_DESIGN › Derbiler › Kavga): iki kulübün gerginliği eşiğin (`brawl.minTension`)
     * altındaysa yoktur; motor kavga çıkarmaz ve maç bu alan hiç yokmuş gibi oynanır.
     */
    brawl: BrawlConfigSchema,
    /** Vole ve rövaşata oranları; bu özellikten önce kilitlenen maçta yok (motor varsayılanı). */
    aerialShots: AerialShotRatesSchema,
    /**
     * Kaptan (GAME_DESIGN › Vurucular ve kaptan; `engine.captain.maxRelief`): kaptan sahadayken
     * gol yiyince moral düşüşü en çok bu oranda azalır (0,4 = %40). Bu özellikten önce kilitlenen
     * maçta yok (motor varsayılanı).
     */
    captainMaxRelief: z.number().min(0).max(1),
    /** Kişiliğin maça etkileri; bu özellikten önce kilitlenen maçta yok (motor varsayılanı). */
    personality: PersonalityEffectsSchema,
    /**
     * Oyuncu moralinin seviye başına bütün özelliklere etkisi (`morale.effect`; 0,25 → çok yüksek
     * moral +0,5). Bu özellikten önce kilitlenen maçta yok (oyuncularda moral da yok).
     */
    moraleEffect: z.number().min(0).max(1),
  })
  .partial()
  .strict();

/** Maçın dondurulan girdisi: `simulateMatch(home, away, seed, config)`. */
export const MatchInputSchema = z
  .object({
    config: MatchInputConfigSchema,
    home: MatchInputTeamSchema,
    away: MatchInputTeamSchema,
    /**
     * Maçta giyilen formalar (GAME_DESIGN › Forma tasarımı › Maçta hangi forma): kilitte
     * `matchKits` ile seçilir (`kit.clashThreshold`), görsel adresi olmadan. Motor kullanmaz;
     * girdiyle birlikte dondurulur ve özete girer, böylece maç ekranı ve 3D tekrar sonradan forma
     * değişse de aynı formayı gösterir (`MatchDetail.kits`). Bu özellikten önce kilitlenen maçta
     * yok. İsteğe bağlı (geriye uyumlu).
     */
    kits: z.object({ home: KitDesignSchema, away: KitDesignSchema }).strict().optional(),
  })
  .strict();
export type MatchInput = z.infer<typeof MatchInputSchema>;

/**
 * Oynanmış maçın doğrulama paketi. Oynanmamış maçta 409 `match_not_played` (girdi rakibin taktiğini
 * içerir; maçtan önce açıklanmaz).
 */
export const MatchVerificationSchema = z
  .object({
    fixtureId: IdSchema,
    seed: z.string(),
    seedHash: z.string(),
    /** Kilit anında yayımlanan girdi özeti; bu özellikten önce oynanmış maçlarda null. */
    inputHash: z.string().nullable(),
    /** Maçın oynandığı motor sürümü: yeniden oynatma aynı sürümle yapılmalı. */
    engineVersion: z.string().nullable(),
    input: MatchInputSchema,
    /**
     * Canlı taktik değişiklikleri (GAME_DESIGN › Canlı taktik değişikliği): maç bu emirlerle
     * oynandı. Girdi özetine girmez (kilitten sonra verildi). Yoksa ya da boşsa emir yok.
     */
    liveOrders: z.array(LiveTacticOrderSchema).optional(),
    /** Karşılaştırılacak sonuç. */
    score: ScoreSchema,
    stats: MatchStatsSchema,
  })
  .strict();
export type MatchVerification = z.infer<typeof MatchVerificationSchema>;

/**
 * Sabit sıralı JSON: nesne anahtarları sıralanır, dizilerin sırası korunur, `undefined` alanlar
 * atılır. Aynı veri her dilde ve her anahtar sırasıyla aynı metni verir; özetler bunun üzerinden
 * hesaplanır.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) {
    return `[${value.map((v) => (v === undefined ? "null" : canonicalJson(v))).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

/** Girdi özetinin ön görüntüsü: `inputHash = sha256(matchInputPreimage(seed, input))`. */
export const matchInputPreimage = (seed: string, input: MatchInput): string =>
  `${seed}\n${canonicalJson(input)}`;

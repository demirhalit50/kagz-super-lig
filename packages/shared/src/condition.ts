import { z } from "zod";
import { IdSchema } from "./common";
import { FixtureSchema, LineupEntrySchema } from "./match";
import { FormationSchema } from "./tactic";

/**
 * Oyuncu durumu ve maç öncesi görünürlük (GAME_DESIGN › Oyuncu durumu, Maç öncesi görünürlük).
 *
 * - **Günün formu:** her oyuncunun bir sonraki maç için formu. Bir önceki maç günü bitince
 *   belirlenir ve o maça kadar değişmez. Seviye motorun `EnginePlayer.form` girdisiyle aynıdır
 *   (−2…+2). Yalnızca kulübün sahibi görür.
 * - **Maça giriş kondisyonu:** 0–100. Son maçında yorulan oyuncu eksik başlar.
 * - **Rakibin dizilimi:** maçtan önce formasyon ve ilk 11 görünür; roller, talimatlar ve
 *   senaryolar gizli.
 *
 * Halit kararı (öneri, 2026-12-01): rakibin **şu an kayıtlı** dizilimi gösterilir; taktik maçtan
 * 1 saat önce kilitlenince kesinleşir. Rakibin kayıtlı taktiği yoksa `lineup: null` (maçta
 * otomatik dizilim oynar).
 */

export const DAY_FORM_LEVELS = [2, 1, 0, -1, -2] as const;
export const DayFormSchema = z.number().int().min(-2).max(2);
export type DayForm = z.infer<typeof DayFormSchema>;

export const DAY_FORM_LABELS: Record<string, string> = {
  "2": "Çok iyi",
  "1": "İyi",
  "0": "Normal",
  "-1": "Kötü",
  "-2": "Çok kötü",
};
export const DAY_FORM_SYMBOLS: Record<string, string> = {
  "2": "▲▲",
  "1": "▲",
  "0": "●",
  "-1": "▼",
  "-2": "▼▼",
};
/** O maçta tüm özelliklere etkisi (GAME_DESIGN tablosu; motordaki değer `MODEL`'dedir). */
export const DAY_FORM_EFFECTS: Record<string, string> = {
  "2": "+1",
  "1": "+0,5",
  "0": "0",
  "-1": "−0,5",
  "-2": "−1",
};

/**
 * Doğrulanabilir form (GAME_DESIGN: "Form sunucuda doğrulanabilir şekilde üretilir; admin dahil
 * kimse değiştiremez"). Bir oyuncunun bir maçtaki formu, maçın gizli seed'inden türetilir:
 *
 *   form = dayFormFromDigest(sha256(dayFormPreimage(seed, playerId)))
 *
 * Seed'in özeti (`seedHash`) fikstür üretilirken yayımlanır; maçtan sonra seed açıklanınca herkes
 * bütün formları yeniden hesaplayabilir (`pnpm --filter @kagz/engine verify`). Olasılık tablosu
 * bu yüzden ayar değil, sabittir: maçtan önce de sonra da aynı kural geçerli olmalı.
 */
export const dayFormPreimage = (seed: string, playerId: string) =>
  `kagz-day-form:v1\n${seed}\n${playerId}`;

/** GAME_DESIGN tablosu: [birikimli olasılık, seviye] (%5 / %20 / %50 / %20 / %5). */
export const DAY_FORM_DISTRIBUTION: readonly (readonly [number, DayForm])[] = [
  [0.05, 2],
  [0.25, 1],
  [0.75, 0],
  [0.95, -1],
  [1, -2],
];

/** sha256 özetinin (hex) ilk 32 bitinden form seviyesi. */
export function dayFormFromDigest(hexDigest: string): DayForm {
  const roll = Number.parseInt(hexDigest.slice(0, 8), 16) / 2 ** 32;
  for (const [limit, level] of DAY_FORM_DISTRIBUTION) if (roll < limit) return level;
  return -2;
}

/**
 * Kondisyon bu değerin altındaysa uyarı rengiyle (sarı) gösterilir: kadro, taktik ve maç ekranında
 * aynı eşik. 85, motorun yorgunluk eşiğidir (altında özellikler düşmeye başlar; kullanıcı kararı,
 * 2026-12-17).
 */
export const CONDITION_WARNING_BELOW = 85;

/**
 * Motorun maç içi kondisyon sayıları (`MODEL.condition`; web motoru kullanmadığı için kopya, motor
 * testi aynı olduğunu denetler): ortalama saha oyuncusunun ve kalecinin dakika başına kaybı, taban,
 * yorgunluk eşiği ve 0 kondisyonda fiziksel ve diğer özelliklerin kaybı.
 */
export const MATCH_CONDITION = {
  drainPerMinute: 0.36,
  keeperDrainPerMinute: 0.1,
  floor: 20,
  threshold: 85,
  physicalLoss: 0.5,
  otherLoss: 0.25,
} as const;

/**
 * Maça `entry` kondisyonla başlayan oyuncunun maç boyunca beklenen güç oranı (tam kondisyonda ~1).
 * Ortalama oyuncu dengeli preste 90 dakikada `drainPerMinute × 90` (kaleci `keeperDrainPerMinute`)
 * kaybeder; maçın ortasındaki kondisyonla (giriş − kaybın yarısı, en az `floor`) motorun yorgunluk
 * kaybı hesaplanır: fiziksel ve diğer özelliklerin kaybının ortalaması. Taktik ekranındaki
 * "Otomatik doldur" oyuncunun yuvadaki gücünü bununla çarpar (GAME_DESIGN › Maça giriş kondisyonu ›
 * Otomatik doldur); maçı etkilemez.
 */
export function expectedConditionFactor(entry: number, keeper = false): number {
  const C = MATCH_CONDITION;
  const drain = (keeper ? C.keeperDrainPerMinute : C.drainPerMinute) * 90;
  const middle = Math.max(C.floor, Math.min(100, Math.max(0, entry)) - drain / 2);
  const tired = middle >= C.threshold ? 0 : (C.threshold - middle) / C.threshold;
  return 1 - (tired * (C.physicalLoss + C.otherLoss)) / 2;
}

/**
 * Oyuncu morali (GAME_DESIGN › Oyuncu morali; kullanıcı isteği, 2026-12-10). Kulübün her resmî
 * maçından sonra son duruma göre değişir: takım sonucu (derbide daha güçlü), ilk 11'de oynama,
 * süre isteme, maç puanı ve bitmek üzere olan sözleşme; kişilik değişimin hızını etkiler. Her
 * maçtan sonra bir kısmı normale döner (kartopu olmasın diye). Seviye motorun
 * `EnginePlayer.morale` girdisiyle aynıdır (−2…+2). Yalnızca kulübün sahibi görür.
 */
export const MORALE_LEVELS = [2, 1, 0, -1, -2] as const;
export const MoraleLevelSchema = z.number().int().min(-2).max(2);
export type MoraleLevel = z.infer<typeof MoraleLevelSchema>;

export const PLAYER_MORALE_LABELS: Record<string, string> = {
  "2": "Çok yüksek",
  "1": "Yüksek",
  "0": "Normal",
  "-1": "Düşük",
  "-2": "Çok düşük",
};
export const playerMoraleLabel = (m: number) => PLAYER_MORALE_LABELS[String(m)] ?? "Normal";

/** Moralin bir maçtan sonra değişme nedenleri (etkisi 0 olan neden yazılmaz). */
export const MORALE_REASONS = [
  "win",
  "loss",
  "derbyWin",
  "derbyLoss",
  "started",
  "wantsPlayingTime",
  "goodRating",
  "badRating",
  "contractEnding",
  "settle",
] as const;
export type MoraleReasonKind = (typeof MORALE_REASONS)[number];

export const MORALE_REASON_LABELS: Record<MoraleReasonKind, string> = {
  win: "Galibiyet",
  loss: "Mağlubiyet",
  derbyWin: "Derbi galibiyeti",
  derbyLoss: "Derbi mağlubiyeti",
  started: "İlk 11'de oynadı",
  wantsPlayingTime: "Süre istiyor",
  goodRating: "İyi maç puanı",
  badRating: "Kötü maç puanı",
  contractEnding: "Sözleşmesi bitiyor",
  settle: "Normale dönüş",
};

export const MoraleReasonSchema = z
  .object({
    kind: z.enum(MORALE_REASONS),
    /** Moral puanına etkisi (puan −10…+10 arasıdır; kişilik çarpanı uygulanmış). */
    delta: z.number(),
  })
  .strict();
export type MoraleReason = z.infer<typeof MoraleReasonSchema>;

export const PlayerMoraleSchema = z
  .object({
    level: MoraleLevelSchema,
    /** O maçta bütün özelliklere eklenen değer (seviye × `morale.effect`; normalde 0). */
    effect: z.number(),
    /** Kulübün son resmî maçından sonraki değişim, nedenleriyle; henüz yoksa boş. */
    reasons: z.array(MoraleReasonSchema),
  })
  .strict();
export type PlayerMorale = z.infer<typeof PlayerMoraleSchema>;

export const PlayerConditionSchema = z
  .object({
    playerId: IdSchema,
    form: DayFormSchema,
    /** Maça giriş kondisyonu, 0–100. */
    condition: z.number().int().min(0).max(100),
    /** Oyuncu morali (sıradaki maçta geçerli olan; maç kilitlendiyse dondurulmuş değer). */
    morale: PlayerMoraleSchema,
  })
  .strict();
export type PlayerCondition = z.infer<typeof PlayerConditionSchema>;

/** Kulübün A takım oyuncularının durumu (yalnızca sahibine). */
export const SquadConditionSchema = z
  .object({
    clubId: IdSchema,
    /** Formun ait olduğu maç; sezonda maç kalmadıysa null. */
    fixtureId: IdSchema.nullable(),
    players: z.array(PlayerConditionSchema),
  })
  .strict();
export type SquadCondition = z.infer<typeof SquadConditionSchema>;

/** Sıradaki maç ve rakibin dizilimi (yalnızca kulübün sahibine). */
export const NextOpponentSchema = z
  .object({
    fixture: FixtureSchema,
    opponentClubId: IdSchema,
    lineup: z
      .object({
        formation: FormationSchema,
        starters: z.array(LineupEntrySchema).length(11),
      })
      .strict()
      .nullable(),
  })
  .strict();
export type NextOpponent = z.infer<typeof NextOpponentSchema>;

export const formLabel = (f: number) => DAY_FORM_LABELS[String(f)] ?? "Normal";
export const formSymbol = (f: number) => DAY_FORM_SYMBOLS[String(f)] ?? "●";

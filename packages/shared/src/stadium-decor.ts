import { z } from "zod";
import { ADMIN_REASON_MAX, ADMIN_REASON_MIN } from "./admin";
import { IdSchema } from "./common";
import { RaritySchema, type Rarity } from "./cosmetics";

/**
 * Kara market: stadyum süsleri (Halit kararı, 2026-12-18; GAME_DESIGN › İddia ve kara market ›
 * Kara market: stadyum süsleri). Menajer 3D stadyumu süsler: tribünlere pankart, saha kenarı
 * panolarına yazı, kayan LED yazı, gösterişli süs (efekt). Oyuna hiçbir etkisi yoktur.
 *
 * Yerlerin 3D'deki karşılığı (`goal3d/stands.ts`): ev sahibi kendi kale arkasında (-x, batı
 * tribünü) ve yan tribünlerde (kuzey -z, güney +z) süsler; deplasman yalnızca kendi kale
 * arkasında (+x, doğu tribünü). Pano ve LED yerleri saha kenarı panolarıdır.
 */

// --- Yerler ---

/** Pankart yerleri, seviyeyle açılış sırasıyla: kale arkası, kuzey yan, güney yan, 2. kale arkası. */
export const DECOR_BANNER_PLACES = ["endBanner1", "sideNorth", "sideSouth", "endBanner2"] as const;
export const DECOR_BOARD_PLACES = ["board1", "board2", "board3", "board4"] as const;
export const DECOR_LED_PLACES = ["led1", "led2"] as const;
export const DECOR_SHOW_PLACES = ["show1", "show2"] as const;

export const DECOR_PLACES = [
  ...DECOR_BANNER_PLACES,
  ...DECOR_BOARD_PLACES,
  ...DECOR_LED_PLACES,
  ...DECOR_SHOW_PLACES,
] as const;
export const DecorPlaceSchema = z.enum(DECOR_PLACES);
export type DecorPlace = z.infer<typeof DecorPlaceSchema>;

export const DECOR_PLACE_LABELS: Record<DecorPlace, string> = {
  endBanner1: "Kale arkası pankartı",
  sideNorth: "Kuzey tribün pankartı",
  sideSouth: "Güney tribün pankartı",
  endBanner2: "Kale arkası 2. pankart",
  board1: "Pano 1",
  board2: "Pano 2",
  board3: "Pano 3",
  board4: "Pano 4",
  led1: "LED yazı 1",
  led2: "LED yazı 2",
  show1: "Gösterişli süs 1",
  show2: "Gösterişli süs 2",
};

/** Süs türü: hangi yere hangi eşya konur. */
export const DECOR_KINDS = ["banner", "board", "led", "show"] as const;
export const DecorKindSchema = z.enum(DECOR_KINDS);
export type DecorKind = z.infer<typeof DecorKindSchema>;
export const DECOR_KIND_LABELS: Record<DecorKind, string> = {
  banner: "Pankart",
  board: "Pano",
  led: "LED yazı",
  show: "Gösterişli süs",
};

const PLACES_BY_KIND: Record<DecorKind, readonly DecorPlace[]> = {
  banner: DECOR_BANNER_PLACES,
  board: DECOR_BOARD_PLACES,
  led: DECOR_LED_PLACES,
  show: DECOR_SHOW_PLACES,
};

export function decorKindOf(place: DecorPlace): DecorKind {
  return DECOR_KINDS.find((k) => PLACES_BY_KIND[k].includes(place))!;
}

// --- Haklar ---

/**
 * Bir kulübün süs hakları (kaç yer açık). Stadyum seviyesine göre bedava gelir; `settings` ›
 * `decor.rights` (sunucu). Satılmaz.
 */
export const DecorRightsSchema = z
  .object({
    banners: z.number().int().min(0).max(DECOR_BANNER_PLACES.length),
    boards: z.number().int().min(0).max(DECOR_BOARD_PLACES.length),
    leds: z.number().int().min(0).max(DECOR_LED_PLACES.length),
    shows: z.number().int().min(0).max(DECOR_SHOW_PLACES.length),
  })
  .strict();
export type DecorRights = z.infer<typeof DecorRightsSchema>;

/**
 * Hak tablosu: `levels[i]` stadyum seviyesi i+1'in hakları; `away` deplasmanda (yalnızca kendi
 * kale arkası pankartı ve satın aldıysa gösterişli süs).
 */
export const DecorRightsTableSchema = z
  .object({ levels: z.array(DecorRightsSchema).length(5), away: DecorRightsSchema })
  .strict();
export type DecorRightsTable = z.infer<typeof DecorRightsTableSchema>;

/** GAME_DESIGN'daki tablo; sunucuda `decor.rights` varsayılanı. */
export const DEFAULT_DECOR_RIGHTS: DecorRightsTable = {
  levels: [
    { banners: 1, boards: 1, leds: 0, shows: 0 },
    { banners: 2, boards: 2, leds: 1, shows: 0 },
    { banners: 3, boards: 3, leds: 1, shows: 1 },
    { banners: 3, boards: 4, leds: 2, shows: 1 },
    { banners: 4, boards: 4, leds: 2, shows: 2 },
  ],
  away: { banners: 1, boards: 0, leds: 0, shows: 1 },
};

/** Haklara göre açık yerler (pankartlar `DECOR_BANNER_PLACES` sırasıyla açılır). */
export function openDecorPlaces(rights: DecorRights): DecorPlace[] {
  return [
    ...DECOR_BANNER_PLACES.slice(0, rights.banners),
    ...DECOR_BOARD_PLACES.slice(0, rights.boards),
    ...DECOR_LED_PLACES.slice(0, rights.leds),
    ...DECOR_SHOW_PLACES.slice(0, rights.shows),
  ];
}

/** Bir yerin açıldığı en düşük stadyum seviyesi; hiçbir seviyede açılmıyorsa null. */
export function decorPlaceLevel(table: DecorRightsTable, place: DecorPlace): number | null {
  const i = table.levels.findIndex((r) => openDecorPlaces(r).includes(place));
  return i < 0 ? null : i + 1;
}

// --- Katalog ---

/**
 * Stadyum süsü eşyası. 3D'de koddan çizilir (dosya yok): `motif` nasıl çizileceğini söyler
 * (3D tarafı bilmediği motifte `colors` ile düz çizer), `colors` ana renkler.
 * `free`: herkesin bedava sahip olduğu eşya (temel pankart); fiyatı yoktur.
 */
export const DecorItemSchema = z
  .object({
    id: IdSchema,
    kind: DecorKindSchema,
    rarity: RaritySchema,
    name: z.string().min(1).max(40),
    motif: z.string().min(1).max(32),
    colors: z
      .array(z.string().regex(/^#[0-9a-f]{6}$/i))
      .min(1)
      .max(5),
    free: z.boolean(),
  })
  .strict();
export type DecorItem = z.infer<typeof DecorItemSchema>;

const decor = (
  id: string,
  kind: DecorKind,
  rarity: Rarity,
  name: string,
  motif: string,
  colors: string[],
  free = false,
): DecorItem => ({ id, kind, rarity, name, motif, colors, free });

/** Herkese bedava temel pankart (üstüne 40 karakter yazı). */
export const DECOR_BASIC_BANNER_ID = "decor-banner-basic";
/** Özel pankart: alan kendi görselini yükler (`DECOR_IMAGE_*`). */
export const DECOR_CUSTOM_BANNER_ID = "decor-banner-custom";

/**
 * Katalog (Halit kararı, 2026-12-18: sıradan ve seçkin kademede 10'ar eşya; çizim, resim,
 * cosplay tarzı pankartlar; özel pankart efsane). Eşya listesi Claude önerisi. Pano ve LED'de eşya
 * seçilmezse varsayılan görünüm çizilir; gösterişli süs eşyasız açılmaz.
 */
export const STADIUM_DECOR: readonly DecorItem[] = [
  decor(DECOR_BASIC_BANNER_ID, "banner", "common", "Temel pankart", "cloth", ["#f5f5f4"], true),

  // Sıradan (10)
  decor("decor-banner-stripes", "banner", "common", "Çubuklu bez", "stripes", [
    "#f5f5f4",
    "#1f2937",
  ]),
  decor("decor-banner-checker", "banner", "common", "Dama desenli", "checker", [
    "#f5f5f4",
    "#b91c1c",
  ]),
  decor("decor-banner-scarves", "banner", "common", "Atkı duvarı", "scarves", [
    "#b91c1c",
    "#facc15",
  ]),
  decor("decor-banner-sketch-ball", "banner", "common", "Çizim: Top", "sketchBall", [
    "#f5f5f4",
    "#111827",
  ]),
  decor("decor-board-white", "board", "common", "Beyaz pano", "classic", ["#f8fafc", "#0f172a"]),
  decor("decor-board-night", "board", "common", "Gece mavisi pano", "classic", [
    "#0c1a32",
    "#e5fbff",
  ]),
  decor("decor-led-red", "led", "common", "Kırmızı kayan LED", "scroll", ["#ef4444"]),
  decor("decor-led-green", "led", "common", "Yeşil kayan LED", "scroll", ["#22c55e"]),
  decor("decor-show-paper", "show", "common", "Kâğıt rulo", "paperRoll", ["#f5f5f4"]),
  decor("decor-show-balloons", "show", "common", "Balonlar", "balloons", ["#ef4444", "#3b82f6"]),

  // Seçkin (10)
  decor("decor-banner-sketch-lion", "banner", "select", "Çizim: Aslan", "sketchLion", [
    "#fef3c7",
    "#78350f",
  ]),
  decor("decor-banner-sketch-eagle", "banner", "select", "Çizim: Kartal", "sketchEagle", [
    "#e0f2fe",
    "#1e3a8a",
  ]),
  decor("decor-banner-painting-night", "banner", "select", "Resim: Stadyum gecesi", "paintNight", [
    "#0f172a",
    "#facc15",
    "#38bdf8",
  ]),
  decor("decor-banner-cosplay-ninja", "banner", "select", "Cosplay: Ninja", "cosplayNinja", [
    "#111827",
    "#dc2626",
  ]),
  decor("decor-banner-cosplay-knight", "banner", "select", "Cosplay: Şövalye", "cosplayKnight", [
    "#9ca3af",
    "#1d4ed8",
  ]),
  decor("decor-board-gold", "board", "select", "Altın çerçeveli pano", "goldFrame", [
    "#0f172a",
    "#d4af37",
  ]),
  decor("decor-board-neon", "board", "select", "Neon pano", "neon", ["#0f172a", "#39ff14"]),
  decor("decor-led-blink", "led", "select", "Yanıp sönen LED", "blink", ["#facc15"]),
  decor("decor-show-confetti", "show", "select", "Konfeti (golde)", "confetti", [
    "#ef4444",
    "#facc15",
    "#3b82f6",
  ]),
  decor("decor-show-smoke", "show", "select", "Renkli duman", "smoke", ["#dc2626", "#f5f5f4"]),

  // Nadir
  decor("decor-banner-flag", "banner", "rare", "Dev dalgalanan bayrak", "giantFlag", [
    "#b91c1c",
    "#f5f5f4",
  ]),
  decor("decor-banner-cosplay-hero", "banner", "rare", "Cosplay: Süper kahraman", "cosplayHero", [
    "#1d4ed8",
    "#dc2626",
    "#facc15",
  ]),
  decor("decor-led-rainbow", "led", "rare", "Gökkuşağı LED", "rainbow", [
    "#ef4444",
    "#f59e0b",
    "#22c55e",
    "#3b82f6",
    "#a855f7",
  ]),
  decor("decor-show-flares", "show", "rare", "Meşale şovu", "flares", ["#ea580c", "#facc15"]),

  // Efsane
  decor(DECOR_CUSTOM_BANNER_ID, "banner", "legendary", "Özel pankart (kendi görselin)", "image", [
    "#f5f5f4",
  ]),
  decor("decor-banner-gold-leaf", "banner", "legendary", "Altın varak", "goldLeaf", [
    "#713f12",
    "#d4af37",
    "#fff1a8",
  ]),

  // Destansı
  decor("decor-show-choreo", "show", "epic", "Koreografi (kale arkası boydan)", "choreo", [
    "#b91c1c",
    "#f5f5f4",
  ]),
  decor("decor-show-fireworks", "show", "epic", "Havai fişek", "fireworks", [
    "#facc15",
    "#ef4444",
    "#a855f7",
  ]),
];

export const decorItemById = (id: string) => STADIUM_DECOR.find((d) => d.id === id);

// --- Seçim ---

/** Pankart yazısı 40 (`market.bannerMaxLength`), pano ve LED yazısı 36 (`decor.boardMaxLength`). */
export const DECOR_BANNER_TEXT_MAX_DEFAULT = 40;
export const DECOR_BOARD_TEXT_MAX_DEFAULT = 36;

/**
 * Bir yere konan süs. `itemId`: katalog eşyası (pano ve LED'de null = varsayılan görünüm;
 * pankart ve gösterişli süste zorunlu). `text`: pankart, pano ve LED yazısı (gösterişli süste
 * null). Küfür filtresi yoktur; admin siler.
 */
export const DecorEntrySchema = z
  .object({
    itemId: IdSchema.nullable(),
    text: z.string().max(80).nullable(),
  })
  .strict();
export type DecorEntry = z.infer<typeof DecorEntrySchema>;

/** Kulübün süsleri: yer → süs. Olmayan yer boştur. */
export const StadiumDecorSchema = z.partialRecord(DecorPlaceSchema, DecorEntrySchema);
export type StadiumDecor = z.infer<typeof StadiumDecorSchema>;

/** Yüklenen özel pankart görseli (GAME_DESIGN): 1024×256, PNG ya da JPEG, en fazla 300 KB. */
export const DECOR_IMAGE_WIDTH = 1024;
export const DECOR_IMAGE_HEIGHT = 256;
export const DECOR_IMAGE_MAX_BYTES = 300 * 1024;
export const DECOR_IMAGE_TYPES = ["image/png", "image/jpeg"] as const;

export const DecorRulesSchema = z
  .object({
    bannerMaxLength: z.number().int().min(1).max(80),
    boardMaxLength: z.number().int().min(1).max(80),
    /** Kademe fiyatları (jeton): sıradan, seçkin, nadir, efsane, destansı. */
    prices: z.record(RaritySchema, z.number().int().min(0)),
    rightsTable: DecorRightsTableSchema,
  })
  .strict();
export type DecorRules = z.infer<typeof DecorRulesSchema>;

/**
 * Menajerin süsleme ekranı. `level` kulübün stadyum seviyesi; `rights` bu seviyenin hakları;
 * `decor` kayıtlı seçim (seviye düşünce hakkı aşan yerler silinmez, `closed`'da listelenir ve
 * maça kopyalanmaz). `owned` sahip olunan süs eşyaları (temel pankart dahil). `customBannerUrl`
 * yüklenen özel pankart görselinin adresi (önbellek için sürüm içerebilir).
 */
export const StadiumDecorStatusSchema = z
  .object({
    level: z.number().int().min(1).max(5),
    rights: DecorRightsSchema,
    decor: StadiumDecorSchema,
    closed: z.array(DecorPlaceSchema),
    owned: z.array(IdSchema),
    customBannerUrl: z.string().min(1).nullable(),
    rules: DecorRulesSchema,
    /** Kupon iptalinden sonra eksi olabilir (bkz. `WalletSchema`). */
    balance: z.number().int(),
  })
  .strict();
export type StadiumDecorStatus = z.infer<typeof StadiumDecorStatusSchema>;

/** Süsleri kaydet: verilen seçim tümüyle eskisinin yerine geçer (verilmeyen yer boşalır). */
export const SaveStadiumDecorBodySchema = z.object({ decor: StadiumDecorSchema }).strict();
export type SaveStadiumDecorBody = z.infer<typeof SaveStadiumDecorBodySchema>;

/** Özel pankart görseli yükleme: dosyanın base64 hali (önek yok) ve türü. */
export const UploadDecorImageBodySchema = z
  .object({
    mime: z.enum(DECOR_IMAGE_TYPES),
    base64: z
      .string()
      .min(1)
      .max(Math.ceil((DECOR_IMAGE_MAX_BYTES * 4) / 3) + 4),
  })
  .strict();
export type UploadDecorImageBody = z.infer<typeof UploadDecorImageBodySchema>;

// --- Maçın donmuş süsleri ---

/**
 * Bir kulübün maça kopyalanan süsleri: yalnızca o maçta açık yerler. Deplasmanda pankart
 * `endBanner1` (+x kale arkası) ve gösterişli süs `show1`'dir.
 */
export const MatchSideDecorSchema = z
  .object({
    clubId: IdSchema,
    decor: StadiumDecorSchema,
    customBannerUrl: z.string().min(1).nullable(),
  })
  .strict();
export type MatchSideDecor = z.infer<typeof MatchSideDecorSchema>;

/**
 * Maçın süsleri (maç girdisi dondurulurken kopyalanır; maç ve tekrarlar hep bununla oynar).
 * Taraf null: menajeri olmayan (bot) kulüp, süs seçmemiş kulüp ya da girdi henüz donmamış;
 * 3D varsayılan panoları çizer.
 */
export const MatchDecorSchema = z
  .object({ home: MatchSideDecorSchema.nullable(), away: MatchSideDecorSchema.nullable() })
  .strict();
export type MatchDecor = z.infer<typeof MatchDecorSchema>;

export const EMPTY_MATCH_DECOR: MatchDecor = { home: null, away: null };

/** Örnek veri (3D ve mock için): seviye 5 ev sahibi, deplasman pankart + efekt. */
export const SAMPLE_MATCH_DECOR: MatchDecor = {
  home: {
    clubId: "sample-home",
    customBannerUrl: null,
    decor: {
      endBanner1: { itemId: "decor-banner-flag", text: "ŞAMPİYON GERİ DÖNDÜ" },
      sideNorth: { itemId: "decor-banner-sketch-lion", text: "ASLANLAR" },
      sideSouth: { itemId: DECOR_BASIC_BANNER_ID, text: "Kuzey tribünü burada" },
      endBanner2: { itemId: "decor-banner-cosplay-ninja", text: null },
      board1: { itemId: null, text: "KAGZ SÜPER LİG" },
      board2: { itemId: "decor-board-gold", text: "Hoş geldiniz" },
      board3: { itemId: "decor-board-neon", text: "Bu akşam gol var" },
      board4: { itemId: "decor-board-white", text: "Taraftar 12. oyuncudur" },
      led1: { itemId: "decor-led-rainbow", text: "Durmak yok, yola devam" },
      led2: { itemId: "decor-led-blink", text: "GOOOL" },
      show1: { itemId: "decor-show-confetti", text: null },
      show2: { itemId: "decor-show-fireworks", text: null },
    },
  },
  away: {
    clubId: "sample-away",
    customBannerUrl: null,
    decor: {
      endBanner1: { itemId: "decor-banner-stripes", text: "Deplasmanda da biz varız" },
      show1: { itemId: "decor-show-smoke", text: null },
    },
  },
};

/** Admin silme: bir yerin yazısı (yer verilir) ya da özel pankart görseli (`image`). */
export const AdminClearDecorBodySchema = z
  .object({
    target: z.union([DecorPlaceSchema, z.literal("image")]),
    reason: z.string().trim().min(ADMIN_REASON_MIN).max(ADMIN_REASON_MAX),
  })
  .strict();
export type AdminClearDecorBody = z.infer<typeof AdminClearDecorBodySchema>;

/**
 * Hata kodları. Kaydetme: 409 `no_club` (misafir ya da kulüpsüz), `not_owned`, `place_locked`
 * (stadyum seviyesi o yeri açmıyor); 400 `wrong_kind` (eşya o yere konmaz), `text_too_long`,
 * `item_required` (pankart ve gösterişli süste eşya zorunlu). Görsel: 409 `not_owned` (özel
 * pankart alınmamış), 400 `bad_decor_image`. Admin: 404 `not_found`.
 */
export const DECOR_ERROR_CODES = [
  "no_club",
  "not_owned",
  "place_locked",
  "wrong_kind",
  "text_too_long",
  "item_required",
  "bad_decor_image",
  "not_found",
] as const;
export type DecorErrorCode = (typeof DECOR_ERROR_CODES)[number];

/** Seçimin doğrulanması (sunucu ve web aynı kuralı kullanır): sorun varsa hata kodu ve gerekçe. */
export function decorProblem(
  decor: StadiumDecor,
  ctx: { open: readonly DecorPlace[]; owned: ReadonlySet<string>; rules: DecorRules },
): { code: DecorErrorCode; message: string } | null {
  for (const place of DECOR_PLACES) {
    const entry = decor[place];
    if (!entry) continue;
    const kind = decorKindOf(place);
    const label = DECOR_PLACE_LABELS[place];
    if (!ctx.open.includes(place)) {
      return { code: "place_locked", message: `${label} stadyumunda henüz açık değil` };
    }
    if (entry.itemId === null) {
      if (kind === "banner" || kind === "show") {
        return { code: "item_required", message: `${label} için bir eşya seç` };
      }
    } else {
      const item = decorItemById(entry.itemId);
      if (!item || item.kind !== kind) {
        return { code: "wrong_kind", message: `Bu eşya ${label} yerine konmaz` };
      }
      if (!item.free && !ctx.owned.has(item.id)) {
        return { code: "not_owned", message: `${item.name} için önce satın almalısın` };
      }
    }
    const max = kind === "banner" ? ctx.rules.bannerMaxLength : ctx.rules.boardMaxLength;
    if (entry.text !== null && entry.text.trim().length > max) {
      return { code: "text_too_long", message: `${label} yazısı en çok ${max} karakter` };
    }
  }
  return null;
}

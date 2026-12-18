import { z } from "zod";
import { ADMIN_REASON_MAX, ADMIN_REASON_MIN } from "./admin";
import { IdSchema } from "./common";

/**
 * Kara market: kozmetik (GAME_DESIGN › İddia ve kara market). Jetonla alınır, kalıcıdır,
 * her türden aynı anda bir tane takılır. Oyuna hiçbir etkisi yoktur.
 */

export const COSMETIC_SLOTS = [
  "avatar",
  "frame",
  "background",
  "nameColor",
  "emblemDecor",
  "clubTheme",
  "banner",
] as const;
export const CosmeticSlotSchema = z.enum(COSMETIC_SLOTS);
export type CosmeticSlot = z.infer<typeof CosmeticSlotSchema>;

export const COSMETIC_SLOT_LABELS: Record<CosmeticSlot, string> = {
  avatar: "Avatar",
  frame: "Avatar çerçevesi",
  background: "Profil arka planı",
  nameColor: "İsim rengi",
  emblemDecor: "Amblem süsü",
  clubTheme: "Kulüp teması",
  banner: "Pankart",
};

/**
 * Fiyat kademeleri, ucuzdan pahalıya. Seçkin ve destansı stadyum süsleriyle geldi (Halit kararı,
 * 2026-12-18); menajer kartı eşyaları (`COSMETICS`) şimdilik üç kademededir
 * (`COSMETIC_RARITIES`).
 */
export const RARITIES = ["common", "select", "rare", "legendary", "epic"] as const;
export const RaritySchema = z.enum(RARITIES);
export type Rarity = z.infer<typeof RaritySchema>;
export const RARITY_LABELS: Record<Rarity, string> = {
  common: "Sıradan",
  select: "Seçkin",
  rare: "Nadir",
  legendary: "Efsane",
  epic: "Destansı",
};

/** Menajer kartı eşyalarının kademeleri (fiyatları `CosmeticRules.prices`). */
export const COSMETIC_RARITIES = ["common", "rare", "legendary"] as const;
export const CosmeticRaritySchema = z.enum(COSMETIC_RARITIES);
export type CosmeticRarity = z.infer<typeof CosmeticRaritySchema>;

const HexSchema = z.string().regex(/^#[0-9a-f]{6}$/i);

/**
 * Katalogdaki bir eşya. Görünüm veriden: `emoji` (avatar, amblem süsü) ve `colors`
 * (tek renk düz, iki ve üstü soldan sağa geçiş).
 */
export const CosmeticItemSchema = z
  .object({
    id: IdSchema,
    slot: CosmeticSlotSchema,
    rarity: CosmeticRaritySchema,
    name: z.string().min(1).max(40),
    emoji: z.string().max(8).nullable(),
    colors: z.array(HexSchema).max(5),
  })
  .strict();
export type CosmeticItem = z.infer<typeof CosmeticItemSchema>;

const item = (
  id: string,
  slot: CosmeticSlot,
  rarity: CosmeticRarity,
  name: string,
  colors: string[],
  emoji: string | null = null,
): CosmeticItem => ({ id, slot, rarity, name, emoji, colors });

/** Katalog (Halit kararı, 2026-12-01: eşya listesi Claude önerisi). İki taraf da buradan okur. */
export const COSMETICS: readonly CosmeticItem[] = [
  item("avatar-cap", "avatar", "common", "Kasket", ["#1f2937"], "🧢"),
  item("avatar-shades", "avatar", "common", "Güneş gözlüğü", ["#1f2937"], "🕶️"),
  item("avatar-whistle", "avatar", "common", "Düdük", ["#1f2937"], "📣"),
  item("avatar-lion", "avatar", "rare", "Aslan", ["#78350f"], "🦁"),
  item("avatar-eagle", "avatar", "rare", "Kartal", ["#1e3a8a"], "🦅"),
  item("avatar-wolf", "avatar", "rare", "Bozkurt", ["#374151"], "🐺"),
  item("avatar-crown", "avatar", "legendary", "Taç", ["#713f12"], "👑"),
  item("avatar-goat", "avatar", "legendary", "Keçi (GOAT)", ["#3f3f46"], "🐐"),

  item("frame-bronze", "frame", "common", "Bronz", ["#cd7f32"]),
  item("frame-silver", "frame", "common", "Gümüş", ["#c0c0c0"]),
  item("frame-gold", "frame", "rare", "Altın", ["#d4af37", "#fff1a8", "#d4af37"]),
  item("frame-neon", "frame", "rare", "Neon", ["#39ff14", "#00e5ff"]),
  item("frame-fire", "frame", "legendary", "Alev", ["#ff3d00", "#ffb300", "#ff3d00"]),
  item("frame-rainbow", "frame", "legendary", "Gökkuşağı", [
    "#ef4444",
    "#f59e0b",
    "#22c55e",
    "#3b82f6",
    "#a855f7",
  ]),

  item("bg-night", "background", "common", "Gece", ["#0f172a", "#1e293b"]),
  item("bg-pitch", "background", "common", "Çim", ["#14532d", "#166534"]),
  item("bg-sunset", "background", "rare", "Gün batımı", ["#7c2d12", "#db2777"]),
  item("bg-floodlight", "background", "rare", "Stadyum ışıkları", ["#0c4a6e", "#e0f2fe"]),
  item("bg-galaxy", "background", "legendary", "Galaksi", ["#1e1b4b", "#6d28d9", "#db2777"]),

  item("name-red", "nameColor", "common", "Kırmızı", ["#ef4444"]),
  item("name-teal", "nameColor", "common", "Turkuaz", ["#14b8a6"]),
  item("name-gold", "nameColor", "rare", "Altın", ["#eab308"]),
  item("name-violet", "nameColor", "rare", "Mor", ["#a855f7"]),
  item("name-rainbow", "nameColor", "legendary", "Gökkuşağı", [
    "#ef4444",
    "#f59e0b",
    "#22c55e",
    "#3b82f6",
    "#a855f7",
  ]),

  item("emblem-star", "emblemDecor", "common", "Yıldız", [], "⭐"),
  item("emblem-bolt", "emblemDecor", "common", "Şimşek", [], "⚡"),
  item("emblem-fire", "emblemDecor", "rare", "Alev", [], "🔥"),
  item("emblem-trophy", "emblemDecor", "rare", "Kupa", [], "🏆"),
  item("emblem-crown", "emblemDecor", "legendary", "Taç", [], "👑"),

  item("theme-stripes", "clubTheme", "common", "Çubuklu", ["#334155", "#475569"]),
  item("theme-neon", "clubTheme", "rare", "Neon gece", ["#0f172a", "#06b6d4", "#d946ef"]),
  item("theme-marble", "clubTheme", "legendary", "Mermer ve altın", [
    "#e7e5e4",
    "#a8a29e",
    "#d4af37",
  ]),

  item("banner-cloth", "banner", "common", "Bez pankart", ["#f5f5f4"]),
  item("banner-tifo", "banner", "rare", "Dev tifo", ["#b91c1c", "#f59e0b"]),
  item("banner-flare", "banner", "legendary", "Meşale", ["#7f1d1d", "#ea580c", "#facc15"]),
];

export const cosmeticById = (id: string) => COSMETICS.find((c) => c.id === id);

/** Takılı kozmetikler (tür başına bir eşya ya da boş) ve pankart yazısı. */
export const ManagerLookSchema = z
  .object({
    avatar: IdSchema.nullable(),
    frame: IdSchema.nullable(),
    background: IdSchema.nullable(),
    nameColor: IdSchema.nullable(),
    emblemDecor: IdSchema.nullable(),
    clubTheme: IdSchema.nullable(),
    banner: IdSchema.nullable(),
    bannerText: z.string().max(80).nullable(),
  })
  .strict();
export type ManagerLook = z.infer<typeof ManagerLookSchema>;

export const EMPTY_LOOK: ManagerLook = {
  avatar: null,
  frame: null,
  background: null,
  nameColor: null,
  emblemDecor: null,
  clubTheme: null,
  banner: null,
  bannerText: null,
};

export const CosmeticRulesSchema = z
  .object({
    prices: z
      .object({
        common: z.number().int().min(0),
        rare: z.number().int().min(0),
        legendary: z.number().int().min(0),
      })
      .strict(),
    bannerMaxLength: z.number().int().min(1).max(80),
  })
  .strict();
export type CosmeticRules = z.infer<typeof CosmeticRulesSchema>;

/** Kara market vitrini: kurallar, jeton bakiyesi, sahip olunanlar ve takılı olanlar. */
export const CosmeticShopSchema = z
  .object({
    rules: CosmeticRulesSchema,
    /** Kupon iptalinden sonra eksi olabilir (bkz. `WalletSchema`). */
    balance: z.number().int(),
    owned: z.array(IdSchema),
    look: ManagerLookSchema,
  })
  .strict();
export type CosmeticShop = z.infer<typeof CosmeticShopSchema>;

/** Herkese açık görünüm: menajeri olan her kulüp için. */
export const ClubLookSchema = z
  .object({
    clubId: IdSchema,
    userId: IdSchema,
    displayName: z.string(),
    look: ManagerLookSchema,
  })
  .strict();
export type ClubLook = z.infer<typeof ClubLookSchema>;
export const ClubLooksSchema = z.array(ClubLookSchema).max(50);

/** Takma isteği: gönderilen alanlar değişir; `null` çıkarır. */
export const SaveLookBodySchema = ManagerLookSchema.partial().strict();
export type SaveLookBody = z.infer<typeof SaveLookBodySchema>;

export const AdminClearBannerBodySchema = z
  .object({ reason: z.string().trim().min(ADMIN_REASON_MIN).max(ADMIN_REASON_MAX) })
  .strict();

/**
 * Satın alma: 404 `not_found`, 409 `already_owned`, `insufficient_balance`, `club_required`
 * (misafir yalnızca kişisel eşya alır: avatar, çerçeve, arka plan, isim rengi).
 * Takma: 409 `not_owned`, 400 `wrong_slot`, `banner_text_rejected`.
 */
export const COSMETIC_ERROR_CODES = [
  "not_found",
  "already_owned",
  "insufficient_balance",
  "not_owned",
  "wrong_slot",
  "banner_text_rejected",
  "club_required",
] as const;

/** Kulübü olmayan (misafir) için alınamayan türler: kulüp rozetinde ya da sayfasında görünürler. */
export const CLUB_COSMETIC_SLOTS: readonly CosmeticSlot[] = ["emblemDecor", "clubTheme", "banner"];

// --- Küfür filtresi ---

/** Kısa kökler yalnızca kelimenin tamamı olarak, uzunlar her yerde (boşluksuz da) aranır. */
const BLOCKED_WORDS = [
  "amk",
  "aq",
  "mk",
  "oç",
  "piç",
  "göt",
  "sik",
  "sikik",
  "ibne",
  "gavat",
  "puşt",
];
const BLOCKED_ROOTS = [
  "orospu",
  "siktir",
  "sikerim",
  "sikeyim",
  "yarrak",
  "amına",
  "amina",
  "pezevenk",
  "kahpe",
  "sürtük",
  "yavşak",
  "kaltak",
  "götveren",
];

const LEET: Record<string, string> = {
  "0": "o",
  "1": "i",
  "3": "e",
  "4": "a",
  "5": "s",
  "@": "a",
  $: "s",
};

function normalize(text: string): string {
  return text
    .toLocaleLowerCase("tr-TR")
    .replace(/[01345@$]/g, (c) => LEET[c] ?? c)
    .replace(/(.)\1{2,}/g, "$1");
}

/** Küfür filtresi (pankart, trol lakabı, yalan haber): uygunsuz kelime varsa true. */
export function isOffensive(text: string): boolean {
  const words = normalize(text)
    .split(/[^\p{L}]+/u)
    .filter(Boolean);
  const squashed = words.join("");
  return (
    words.some((w) => BLOCKED_WORDS.includes(w)) || BLOCKED_ROOTS.some((r) => squashed.includes(r))
  );
}

/** Pankart yazısı uygun değilse Türkçe gerekçe, uygunsa null. */
export function bannerTextProblem(text: string, maxLength: number): string | null {
  const t = text.trim();
  if (t.length === 0) return "Pankart yazısı boş olamaz";
  if (t.length > maxLength) return `Pankart yazısı en çok ${maxLength} karakter`;
  if (isOffensive(t)) return "Pankart yazısı uygunsuz kelime içeriyor";
  return null;
}

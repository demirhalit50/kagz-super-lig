import { z } from "zod";
import { ADMIN_REASON_MAX, ADMIN_REASON_MIN } from "./admin";
import { IdSchema, IsoDateTimeSchema } from "./common";
import { isOffensive } from "./cosmetics";

/**
 * Kara market: trol (GAME_DESIGN › İddia ve kara market). Başka bir kulübe süreli şaka.
 * Troller oyunu (maç, ekonomi, kadro) hiçbir şekilde etkilemez; yalnızca görünüştür.
 */

export const TROLL_KINDS = [
  "managerNickname",
  "playerNickname",
  "emblemScribble",
  "stadiumName",
  "pinkKit",
  "fakeNews",
] as const;
export const TrollKindSchema = z.enum(TROLL_KINDS);
export type TrollKind = z.infer<typeof TrollKindSchema>;

export const TROLL_LABELS: Record<TrollKind, string> = {
  managerNickname: "Menajere lakap",
  playerNickname: "Oyuncuya lakap",
  emblemScribble: "Amblem karalama",
  stadiumName: "Stadyum adı",
  pinkKit: "Pembe forma",
  fakeNews: "Yalan haber",
};

export const TROLL_HOURS = [24, 48, 72] as const;
export type TrollHours = (typeof TROLL_HOURS)[number];

/**
 * Trol savunması: yalnızca ayna. Kalkan (bir süre hiç trol yapılamaz) kaldırıldı (kullanıcı isteği,
 * 2026-12-05; trolün tadını kaçırıyordu).
 */
export const DEFENSE_KINDS = ["mirror"] as const;
export const DefenseKindSchema = z.enum(DEFENSE_KINDS);
export type DefenseKind = z.infer<typeof DefenseKindSchema>;
export const DEFENSE_LABELS: Record<DefenseKind, string> = { mirror: "Ayna" };

/** Pembe forma rengi (rozet ve 2D saha). */
export const PINK_KIT = { primary: "#ff69b4", secondary: "#ffffff" } as const;

/** Yalan haber kalıpları: {menajer}, {kulüp}, {oyuncu} doldurulur. */
export const FAKE_NEWS_TEMPLATES = [
  { id: "resign", title: "{menajer} istifayı düşünüyor", needsPlayer: false },
  { id: "leave", title: "{oyuncu} kulüpten ayrılmak istiyor", needsPlayer: true },
  { id: "crisis", title: "{kulüp} soyunma odasında kriz", needsPlayer: false },
  { id: "diet", title: "{menajer} takıma vegan diyet getirdi", needsPlayer: false },
  {
    id: "ai",
    title: "{kulüp} taktiklerini gizlice bir yapay zekâya yaptırıyor",
    needsPlayer: false,
  },
  { id: "sponsor", title: "{kulüp}'nın yeni forma sponsoru: köşedeki bakkal", needsPlayer: false },
  { id: "tiktok", title: "{oyuncu} futbolu bırakıp TikTok'a geçiyor", needsPlayer: true },
  { id: "lateNight", title: "{oyuncu} gece 3'te kebapçıda görüldü", needsPlayer: true },
] as const;
export type FakeNewsTemplateId = (typeof FAKE_NEWS_TEMPLATES)[number]["id"];

export function renderFakeNews(
  templateId: string,
  names: { manager: string; club: string; player: string | null },
): string | null {
  const t = FAKE_NEWS_TEMPLATES.find((x) => x.id === templateId);
  if (!t || (t.needsPlayer && !names.player)) return null;
  return t.title
    .replace("{menajer}", names.manager)
    .replace("{kulüp}", names.club)
    .replace("{oyuncu}", names.player ?? "");
}

export const TrollRulesSchema = z
  .object({
    /** 24 saatlik fiyat; 48 saat ×1,5, 72 saat ×2. Yalan haber hep 24 saat. */
    prices: z.object(
      Object.fromEntries(TROLL_KINDS.map((k) => [k, z.number().int().min(0)])) as Record<
        TrollKind,
        z.ZodNumber
      >,
    ),
    anonMultiplier: z.number().min(1),
    mirrorPrice: z.number().int().min(0),
    mirrorHours: z.number().int().min(1),
    /** Yalan haber kaç saat sonra "YALAN HABER" damgası yer. */
    fakeNewsRevealHours: z.number().int().min(1),
    nicknameMaxLength: z.number().int().min(1).max(40),
    stadiumNameMaxLength: z.number().int().min(1).max(60),
    extraMaxLength: z.number().int().min(0).max(200),
  })
  .strict();
export type TrollRules = z.infer<typeof TrollRulesSchema>;

export function trollPrice(
  kind: TrollKind,
  hours: number,
  anonymous: boolean,
  rules: TrollRules,
): number {
  const h = kind === "fakeNews" ? 24 : hours;
  const base = rules.prices[kind] * (0.5 + h / 48);
  return Math.round(base * (anonymous ? rules.anonMultiplier : 1));
}

export const PlaceTrollBodySchema = z
  .object({
    kind: TrollKindSchema,
    targetClubId: IdSchema,
    hours: z.union([z.literal(24), z.literal(48), z.literal(72)]),
    anonymous: z.boolean(),
    /** Lakap ya da stadyum adı. */
    text: z.string().max(60).optional(),
    /** Oyuncuya lakap ve oyunculu yalan haber kalıbı. */
    playerId: IdSchema.optional(),
    templateId: z.string().max(32).optional(),
    /** Yalan haberin ek cümlesi. */
    extra: z.string().max(200).optional(),
  })
  .strict();
export type PlaceTrollBody = z.infer<typeof PlaceTrollBodySchema>;

/** İstek kurallara uymuyorsa Türkçe gerekçe (sunucu da aynısını uygular). */
export function trollProblem(body: PlaceTrollBody, rules: TrollRules): string | null {
  const text = body.text?.trim() ?? "";
  switch (body.kind) {
    case "managerNickname":
    case "playerNickname":
      if (!text) return "Lakap yaz";
      if (text.length > rules.nicknameMaxLength) {
        return `Lakap en çok ${rules.nicknameMaxLength} karakter`;
      }
      if (body.kind === "playerNickname" && !body.playerId) return "Oyuncu seç";
      break;
    case "stadiumName":
      if (text.length < 2) return "Stadyum adı yaz";
      if (text.length > rules.stadiumNameMaxLength) {
        return `Stadyum adı en çok ${rules.stadiumNameMaxLength} karakter`;
      }
      break;
    case "fakeNews": {
      const t = FAKE_NEWS_TEMPLATES.find((x) => x.id === body.templateId);
      if (!t) return "Haber kalıbı seç";
      if (t.needsPlayer && !body.playerId) return "Oyuncu seç";
      if ((body.extra?.trim().length ?? 0) > rules.extraMaxLength) {
        return `Ek cümle en çok ${rules.extraMaxLength} karakter`;
      }
      break;
    }
    default:
      break;
  }
  if (isOffensive(text) || isOffensive(body.extra ?? "")) return "Yazı uygunsuz kelime içeriyor";
  return null;
}

const AuthorSchema = z.object({ userId: IdSchema, displayName: z.string() }).strict();

/**
 * Bir trol. `author` gizliyken null: trol sürerken (ayna çevirmediyse) ve anonim trollerde
 * hep. Kendi yaptığın trolde (`mine`) yazar sensin.
 */
export const TrollSchema = z
  .object({
    id: IdSchema,
    kind: TrollKindSchema,
    targetClubId: IdSchema,
    playerId: IdSchema.nullable(),
    /** Lakap, stadyum adı ya da haber başlığı. */
    text: z.string().nullable(),
    createdAt: IsoDateTimeSchema,
    endsAt: IsoDateTimeSchema,
    status: z.enum(["active", "expired", "removed"]),
    /** Ayna yüzünden yapana döndü. */
    reflected: z.boolean(),
    anonymous: z.boolean(),
    mine: z.boolean(),
    author: AuthorSchema.nullable(),
  })
  .strict();
export type Troll = z.infer<typeof TrollSchema>;

/** Görünüşe uygulanan etkin trol (yalan haber hariç: o, haber akışında gerçek gibi durur). */
export const TrollEffectSchema = z
  .object({
    id: IdSchema,
    kind: TrollKindSchema.exclude(["fakeNews"]),
    targetClubId: IdSchema,
    playerId: IdSchema.nullable(),
    text: z.string().nullable(),
    endsAt: IsoDateTimeSchema,
  })
  .strict();
export type TrollEffect = z.infer<typeof TrollEffectSchema>;
export const TrollEffectsSchema = z.array(TrollEffectSchema).max(200);

export const TrollShopSchema = z
  .object({
    rules: TrollRulesSchema,
    /** Kupon iptalinden sonra eksi olabilir (bkz. `WalletSchema`). */
    balance: z.number().int(),
    defenses: z
      .object({
        mirrorUntil: IsoDateTimeSchema.nullable(),
      })
      .strict(),
    /** Yeniden eskiye, en çok 50. */
    sent: z.array(TrollSchema).max(50),
    received: z.array(TrollSchema).max(50),
  })
  .strict();
export type TrollShop = z.infer<typeof TrollShopSchema>;

export const PlaceTrollResultSchema = z
  .object({ troll: TrollSchema, reflected: z.boolean() })
  .strict();
export type PlaceTrollResult = z.infer<typeof PlaceTrollResultSchema>;

/** Admin listesi: etkin troller, yazarıyla (anonim olanlar dahil; denetim için). */
export const AdminTrollSchema = TrollSchema.extend({ author: AuthorSchema }).strict();
export const AdminTrollsSchema = z.array(AdminTrollSchema).max(200);

export const AdminRemoveTrollBodySchema = z
  .object({ reason: z.string().trim().min(ADMIN_REASON_MIN).max(ADMIN_REASON_MAX) })
  .strict();

/**
 * Trol: 400 `invalid_troll`, `own_club`; 404 `not_found`; 409 `no_manager`, `troll_active`,
 * `insufficient_balance`; 403 `club_required` (misafir trol yapamaz). Savunma: 409
 * `defense_active`, `insufficient_balance`, 403 `club_required`.
 */
export const TROLL_ERROR_CODES = [
  "invalid_troll",
  "own_club",
  "not_found",
  "no_manager",
  "troll_active",
  "insufficient_balance",
  "defense_active",
  "club_required",
] as const;

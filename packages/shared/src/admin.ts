import { z } from "zod";
import { ClubSchema } from "./club";
import { IsoDateTimeSchema } from "./common";
import { DivisionMapSchema } from "./divisions";
import { PlayerPublicSchema } from "./player";

/**
 * Admin lig yönetimi (GAME_DESIGN > Admin paneli ve güven). Her işlem sunucuda `audit_log`a yazılır
 * ve herkese açık işlem kaydında görünür.
 */

/** "YYYY-MM-DD" (İstanbul takvim günü). */
export const DateOnlySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD olmalı");

/**
 * Yeni sezon: çift devreli fikstür `startsOn` gününden itibaren `league.matchdayCron` saatlerine
 * yerleştirilir. Devam eden (oynanmamış maçı olan) sezon varken 409 `season_in_progress`.
 */
export const StartSeasonBodySchema = z
  .object({
    startsOn: DateOnlySchema,
    /**
     * İsteğe bağlı: iki lig. Her kulüp bir lige atanır (shared `divisionMapProblem`); yoksa tek
     * lig. Geçersizse 400 `invalid_divisions`.
     */
    divisions: DivisionMapSchema.optional(),
  })
  .strict();
export const StartSeasonResponseSchema = z
  .object({ season: z.number().int().min(1), fixtureCount: z.number().int().min(0) })
  .strict();

export const ADMIN_REASON_MIN = 5;
export const ADMIN_REASON_MAX = 200;
const ReasonSchema = z.string().trim().min(ADMIN_REASON_MIN).max(ADMIN_REASON_MAX);

/** Erteleme: yalnızca oynanmamış (`scheduled` / `locked`) maç. Aksi 409 `fixture_not_postponable`. */
export const PostponeFixtureBodySchema = z
  .object({ scheduledAt: IsoDateTimeSchema, reason: ReasonSchema.optional() })
  .strict();

/**
 * Yeniden oynatma (Halit kararı): oynanmış maçın sonucu silinir, **yeni seed** üretilir ve yeni
 * seed'in hash'i hemen yayımlanır (commit-reveal korunur); maç `scheduledAt`te yeniden oynanır.
 * Gerekçe zorunlu ve işlem kaydına düşer. Oynanmamış maçta 409 `fixture_not_played`.
 */
export const ReplayFixtureBodySchema = z
  .object({ scheduledAt: IsoDateTimeSchema, reason: ReasonSchema })
  .strict();

/**
 * Süper admin düzeltmesi (Halit isteği): hata durumunda oyuncunun **açık** verisi düzeltilir.
 * Gizli değerler (PO, GK, yaşlanma profili) bu uçla değişmez: işlem kaydı herkese açıktır ve
 * önceki/sonraki değerler orada görünür. `currentAbility` ve `potentialRange` sunucuda yeniden
 * hesaplanır, gönderilmez. `clubId: null` oyuncuyu serbest bırakır.
 */
export const AdminPlayerChangesSchema = PlayerPublicSchema.pick({
  firstName: true,
  lastName: true,
  age: true,
  position: true,
  shirtNumber: true,
  clubId: true,
  personality: true,
  attributes: true,
})
  .partial()
  .strict()
  .refine((c) => Object.keys(c).length > 0, "En az bir alan değişmeli");
export type AdminPlayerChanges = z.infer<typeof AdminPlayerChangesSchema>;

/**
 * Hiçbir alan gerçekten değişmiyorsa 400 `no_changes`; forma numarası kulüpte kullanılıyorsa
 * 409 `shirt_number_taken`. İşlem kaydı: `player.update`, hedef oyuncu id'si; `before`/`after`
 * yalnızca değişen alanları düz anahtarlarla tutar (özellikler `passing` gibi kendi adıyla, kulüp
 * `club` anahtarıyla kulüp adı ya da "Serbest"; MY değiştiyse `currentAbility`),
 * `after` ayrıca `reason` ve `player` (ad soyad) içerir.
 */
export const AdminUpdatePlayerBodySchema = z
  .object({ changes: AdminPlayerChangesSchema, reason: ReasonSchema })
  .strict();

/**
 * Süper admin kulüp düzeltmesi: kulübün görünen verisi (ad, kısaltma, renkler, stadyum adı).
 * Sahiplik ve bot durumu bu uçla değişmez.
 */
export const AdminClubChangesSchema = ClubSchema.pick({
  name: true,
  shortName: true,
  primaryColor: true,
  secondaryColor: true,
  stadiumName: true,
})
  .partial()
  .strict()
  .refine((c) => Object.keys(c).length > 0, "En az bir alan değişmeli");
export type AdminClubChanges = z.infer<typeof AdminClubChangesSchema>;

/** Admin yüklenen bir armayı kaldırır (uygunsuz görsel); menajer o sezon yeniden seçebilir. */
export const AdminRemoveCrestBodySchema = z.object({ reason: ReasonSchema }).strict();
export type AdminRemoveCrestBody = z.infer<typeof AdminRemoveCrestBodySchema>;

/**
 * Hiçbir alan değişmiyorsa 400 `no_changes`; ad ya da kısaltma başka kulüpte varsa (büyük/küçük
 * harf duyarsız) 409 `club_name_taken`. İşlem kaydı: `club.update`, hedef kulüp id'si; `before`/
 * `after` yalnızca değişen alanlar, `after` ayrıca `reason`.
 */
export const AdminUpdateClubBodySchema = z
  .object({ changes: AdminClubChangesSchema, reason: ReasonSchema })
  .strict();

/**
 * Kulübü bota devret (GAME_DESIGN › Ayrılan menajer): menajer kulüpten çıkar, kulüp bot kurallarına
 * geçer. Kulüp sonra davetle yeni bir menajere verilebilir.
 */
export const AdminReleaseClubBodySchema = z.object({ reason: ReasonSchema }).strict();
export type AdminReleaseClubBody = z.infer<typeof AdminReleaseClubBodySchema>;

/**
 * Bot takımı sil ve çöp kutusu (Halit kararı, 2026-12-03; GAME_DESIGN › Takım silme ve çöp
 * kutusu). Yalnızca sahibi olmayan bot takım, yalnızca sezon başlamadan (bu sezon hiç lig ya da
 * kupa maçı oynanmamışken) silinir. Silinen takım kadrosu, tesisleri ve bütçesiyle çöp kutusuna
 * gider; gerekçe yazılarak geri alınabilir (yine yalnızca sezon başlamadan). Silme ve geri alma
 * sonrasında bu sezonun fikstürü kalan takımlarla yeniden çekilir.
 *
 * Hatalar: 404 `not_found`, 409 `club_not_bot` (sahibi var ya da bot değil), 409
 * `club_reserved` (bekleyen bir davet bu kulüp için), 409 `season_started`; geri almada 409
 * `club_name_taken` (ad ya da kısaltma artık başka kulüpte), 409 `league_full`. İşlem kaydı:
 * `club.delete` (`after.reason`), `club.restore` (`after.reason`); hedef kulüp id'si.
 */
export const AdminDeleteClubBodySchema = z.object({ reason: ReasonSchema }).strict();
export type AdminDeleteClubBody = z.infer<typeof AdminDeleteClubBodySchema>;
export const AdminRestoreClubBodySchema = z.object({ reason: ReasonSchema }).strict();
export type AdminRestoreClubBody = z.infer<typeof AdminRestoreClubBodySchema>;

/** Çöp kutusundaki takım (en yeni silinen önce). */
export const TrashedClubSchema = z
  .object({
    club: ClubSchema,
    deletedAt: IsoDateTimeSchema,
    reason: z.string(),
    playerCount: z.number().int().min(0),
  })
  .strict();
export type TrashedClub = z.infer<typeof TrashedClubSchema>;

/**
 * Admin duyurusu (Halit kararı, 2026-12-03; GAME_DESIGN › Duyurular): haber akışında herkese
 * `announcement` ("Duyuru") türüyle, yazar "Lig yönetimi" olarak görünür. Sunucuya giren her
 * güncelleme yayından sonra bu yolla ilan edilir. İşlem kaydı: `news.announce` (`after.title`).
 */
export const ANNOUNCEMENT_TITLE_MAX = 120;
export const ANNOUNCEMENT_BODY_MAX = 2000;
export const AdminCreateAnnouncementBodySchema = z
  .object({
    title: z.string().trim().min(3).max(ANNOUNCEMENT_TITLE_MAX),
    body: z.string().trim().min(1).max(ANNOUNCEMENT_BODY_MAX),
  })
  .strict();
export type AdminCreateAnnouncementBody = z.infer<typeof AdminCreateAnnouncementBodySchema>;

/**
 * Bot takım gücü (Halit kararı): 5 seviye. Her seviye ilk 11'in hedef ortalama MY'sidir ve
 * `settings` › `bot.strength.<seviye>` anahtarından okunur (varsayılan 45 / 52 / 58 / 64 / 70).
 */
export const BOT_STRENGTHS = ["veryWeak", "weak", "average", "strong", "veryStrong"] as const;
export const BotStrengthSchema = z.enum(BOT_STRENGTHS);
export type BotStrength = z.infer<typeof BotStrengthSchema>;
export const BOT_STRENGTH_LABELS: Record<BotStrength, string> = {
  veryWeak: "Çok zayıf",
  weak: "Zayıf",
  average: "Orta",
  strong: "Güçlü",
  veryStrong: "Çok güçlü",
};
export const botStrengthSettingKey = (s: BotStrength) => `bot.strength.${s}`;

/**
 * Admin bot takım oluşturur: kulüp ve seçilen güce göre üretilmiş tam kadro (oyuncular normal
 * üreticiyle, gizli değerleriyle birlikte sunucuda). Sezon sürerken oluşturulan bot **sonraki
 * sezon** lige ve kupaya katılır (Halit kararı); fikstür bozulmaz. Toplam kulüp sayısı
 * `settings` › `league.maxClubs` (varsayılan 25) ile sınırlı.
 */
export const AdminCreateBotClubBodySchema = ClubSchema.pick({
  name: true,
  shortName: true,
  primaryColor: true,
  secondaryColor: true,
  stadiumName: true,
})
  .extend({
    name: z.string().trim().min(2).max(40),
    stadiumName: z.string().trim().min(2).max(40),
    strength: BotStrengthSchema,
  })
  .strict();
export type AdminCreateBotClubBody = z.infer<typeof AdminCreateBotClubBodySchema>;

/**
 * Hatalar: 409 `club_name_taken` (ad ya da kısaltma başka kulüpte, büyük/küçük harf duyarsız),
 * 409 `league_full`. İşlem kaydı: `club.create`, hedef yeni kulüp id'si; `after`: `name`,
 * `shortName`, `strength`, `startingElevenAbility`, `joinsSeason`.
 */
export const CreatedBotClubSchema = z
  .object({
    club: ClubSchema,
    strength: BotStrengthSchema,
    /** Üretilen kadronun otomatik dizilimdeki ilk 11 ortalama MY'si (açık değer). */
    startingElevenAbility: z.number().min(1).max(100),
    playerCount: z.number().int().min(1),
    /** Lige ve kupaya katılacağı sezon. */
    joinsSeason: z.number().int().min(1),
  })
  .strict();
export type CreatedBotClub = z.infer<typeof CreatedBotClubSchema>;

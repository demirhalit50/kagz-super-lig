import { z } from "zod";
import { ClubSchema } from "./club";
import { IsoDateTimeSchema } from "./common";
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
export const StartSeasonBodySchema = z.object({ startsOn: DateOnlySchema }).strict();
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

/**
 * Hiçbir alan değişmiyorsa 400 `no_changes`; ad ya da kısaltma başka kulüpte varsa (büyük/küçük
 * harf duyarsız) 409 `club_name_taken`. İşlem kaydı: `club.update`, hedef kulüp id'si; `before`/
 * `after` yalnızca değişen alanlar, `after` ayrıca `reason`.
 */
export const AdminUpdateClubBodySchema = z
  .object({ changes: AdminClubChangesSchema, reason: ReasonSchema })
  .strict();

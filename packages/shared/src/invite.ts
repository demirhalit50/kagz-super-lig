import { z } from "zod";
import { IdSchema, IsoDateTimeSchema, UserSchema } from "./common";

/**
 * Tek kullanımlık davet / şifre belirleme bağlantıları.
 * Açık kayıt ve e-postayla şifre sıfırlama yok: admin bağlantı üretir, kişiye elden iletir.
 * - `new`: e-posta kayıtlı değil → bağlantı kullanılınca hesap açılır.
 * - `reset`: e-posta kayıtlı → bağlantı kullanılınca şifre değişir (unutulan şifre).
 * Bağlantı bir kez kullanılınca ya da süresi dolunca geçersizdir
 * (süre `settings` > `auth.inviteTtlHours`, varsayılan 24 saat).
 * Web'deki adres: `/invite/:token`.
 */

export const INVITE_KINDS = ["new", "reset"] as const;
export const InviteKindSchema = z.enum(INVITE_KINDS);
export type InviteKind = z.infer<typeof InviteKindSchema>;

/**
 * Davetle açılan hesabın rolü (Halit kararı, 2026-12-02; GAME_DESIGN › Misafir). Verilmezse
 * `player`. `guest` (misafir) kulüp alamaz: `clubId` ile birlikte 400 `guest_no_club`.
 * Kayıtlı kişiye `guest` daveti: kulübü varsa 409 `user_has_club`, admin ise 409
 * `user_is_admin`; kulüpsüz menajer şifresini belirleyince misafir olur. Misafire kulüplü davet
 * verilirse şifresini belirleyince menajer olur (favorisi silinir, jetonu kalır). Rol verilmeyen
 * şifre yenileme daveti rolü değiştirmez.
 */
export const INVITE_ROLES = ["player", "guest"] as const;
export const InviteRoleSchema = z.enum(INVITE_ROLES);
export type InviteRole = z.infer<typeof InviteRoleSchema>;

/** URL'de taşınan rastgele kod (base64url). */
export const InviteTokenSchema = z
  .string()
  .min(16)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/);

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 200;
export const NewPasswordSchema = z.string().min(PASSWORD_MIN).max(PASSWORD_MAX);

/**
 * Davetle verilen kulüp (Hamıbıra kararı, 2026-12-01; GAME_DESIGN › Davet ve kulüp). Admin
 * bağlantıyı üretirken sahipsiz bir kulüp seçebilir: kişi şifresini belirlediği anda o kulübün
 * sahibi olur ve kulüp bot olmaktan çıkar. Seçim sunucuda davetle birlikte saklanır (bağlantının
 * içinde değildir). Sahipsiz kulüpler `listClubs`'ta `ownerName: null` olanlardır.
 *
 * Üretirken hatalar: 404 `not_found` (kulüp yok), 409 `club_not_available` (kulübün sahibi var),
 * 409 `club_reserved` (başka birinin bekleyen daveti bu kulüp için), 409 `user_has_club` (kayıtlı
 * kişinin zaten kulübü var). Kabulde: 409 `club_not_available` / `user_has_club` (arada durum
 * değiştiyse; bağlantı harcanmaz, admin yenisini üretir).
 */
export const InviteClubSchema = z
  .object({ id: IdSchema, name: z.string(), shortName: z.string() })
  .strict();
export type InviteClub = z.infer<typeof InviteClubSchema>;

/**
 * Admin: bağlantı oluşturma isteği. `displayName` yalnızca yeni hesapta kullanılır. `clubId`
 * isteğe bağlıdır; verilmezse hesap kulüpsüz açılır (ya da kulübü değişmez).
 */
export const CreateInviteBodySchema = z
  .object({
    email: z.string().trim().toLowerCase().email(),
    displayName: z.string().trim().min(2).max(40).optional(),
    clubId: IdSchema.optional(),
    role: InviteRoleSchema.optional(),
  })
  .strict();
export type CreateInviteBody = z.infer<typeof CreateInviteBodySchema>;

export const CreatedInviteSchema = z
  .object({
    token: InviteTokenSchema,
    kind: InviteKindSchema,
    email: z.string().email(),
    displayName: z.string(),
    expiresAt: IsoDateTimeSchema,
    /** Bağlantıyla verilecek kulüp; kulüp seçilmediyse null (eski yanıtlarda alan yok). */
    club: InviteClubSchema.nullable().optional(),
    /** Şifre belirlenince hesabın rolü (alan yoksa `player`). */
    role: InviteRoleSchema.optional(),
  })
  .strict();
export type CreatedInvite = z.infer<typeof CreatedInviteSchema>;

/** Bağlantı açılınca gösterilen bilgi. Geçersiz/kullanılmış → 404, süresi dolmuş → 410. */
export const InviteInfoSchema = z
  .object({
    kind: InviteKindSchema,
    email: z.string().email(),
    displayName: z.string(),
    expiresAt: IsoDateTimeSchema,
    /** Şifre belirlenince kişinin sahibi olacağı kulüp; yoksa null (eski yanıtlarda alan yok). */
    club: InviteClubSchema.nullable().optional(),
    /** Şifre belirlenince hesabın rolü (alan yoksa `player`). */
    role: InviteRoleSchema.optional(),
  })
  .strict();
export type InviteInfo = z.infer<typeof InviteInfoSchema>;

export const AcceptInviteBodySchema = z.object({ password: NewPasswordSchema }).strict();

/** Şifre kaydedilince kullanıcı giriş yapmış olur (oturum çerezi açılır). */
export const AcceptInviteResponseSchema = z.object({ user: UserSchema }).strict();

/**
 * Misafirin favori takımı (GAME_DESIGN › Misafir). İstediği zaman değiştirebilir; bir maçın ödülü
 * o maçın taktik kilidi anında (maça 1 saat kala) favori olan takıma göre verilir. Hatalar: 403
 * `guest_only` (misafir değil), 404 `not_found` (kulüp yok).
 */
export const SetFavoriteClubBodySchema = z.object({ clubId: IdSchema }).strict();
export type SetFavoriteClubBody = z.infer<typeof SetFavoriteClubBodySchema>;

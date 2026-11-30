import { z } from "zod";
import { IsoDateTimeSchema, UserSchema } from "./common";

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

/** URL'de taşınan rastgele kod (base64url). */
export const InviteTokenSchema = z
  .string()
  .min(16)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/);

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 200;
export const NewPasswordSchema = z.string().min(PASSWORD_MIN).max(PASSWORD_MAX);

/** Admin: bağlantı oluşturma isteği. `displayName` yalnızca yeni hesapta kullanılır. */
export const CreateInviteBodySchema = z
  .object({
    email: z.string().trim().toLowerCase().email(),
    displayName: z.string().trim().min(2).max(40).optional(),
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
  })
  .strict();
export type InviteInfo = z.infer<typeof InviteInfoSchema>;

export const AcceptInviteBodySchema = z.object({ password: NewPasswordSchema }).strict();

/** Şifre kaydedilince kullanıcı giriş yapmış olur (oturum çerezi açılır). */
export const AcceptInviteResponseSchema = z.object({ user: UserSchema }).strict();

import { z } from "zod";
import { IsoDateTimeSchema } from "./common";
import { InviteTokenSchema, NewPasswordSchema } from "./invite";

/**
 * "Şifremi unuttum" (Halit kararı, 2026-12-04; GAME_DESIGN › Teknik notlar › E-posta). Kişi giriş
 * ekranında e-postasını yazar; kayıtlıysa sunucu ligin Gmail hesabından tek kullanımlık, süreli bir
 * bağlantı gönderir. Kayıtlı olmayan e-posta için de aynı cevap döner (kimin üye olduğu
 * anlaşılmasın). Web'deki adres: `/reset-password/:token`.
 *
 * - İstek: her zaman 200 `{ ok: true }`. E-posta sunucuda kapalıysa (SMTP ayarlı değil) 503
 *   `email_disabled` (bu herkes için aynıdır, üyelik bilgisi vermez). Çok sık istekte 429
 *   `too_many_attempts`.
 * - Bağlantıyı açma: 404 `reset_not_found` (geçersiz ya da kullanılmış), 410 `reset_expired`.
 * - Yeni şifre: hatalar açmayla aynı; 400 kısa şifre. Başarıda bağlantı harcanır, kişinin diğer
 *   oturumları kapanır ve bu cihazda oturum açılır (yanıt `AcceptInviteResponseSchema` gibi).
 */
export const RequestPasswordResetBodySchema = z
  .object({ email: z.string().trim().toLowerCase().email().max(254) })
  .strict();
export type RequestPasswordResetBody = z.infer<typeof RequestPasswordResetBodySchema>;

/** Bağlantı açılınca: hangi hesabın şifresi değişecek (şifre yöneticisi için) ve ne zamana kadar. */
export const PasswordResetInfoSchema = z
  .object({ email: z.string().email(), expiresAt: IsoDateTimeSchema })
  .strict();
export type PasswordResetInfo = z.infer<typeof PasswordResetInfoSchema>;

export const ResetPasswordBodySchema = z.object({ password: NewPasswordSchema }).strict();
export type ResetPasswordBody = z.infer<typeof ResetPasswordBodySchema>;

/** Şifre sıfırlama bağlantısındaki kod (davet koduyla aynı biçim). */
export const PasswordResetTokenSchema = InviteTokenSchema;

import { z } from "zod";
import { UserSchema } from "./common";

/**
 * Admin iki faktörlü doğrulama (GAME_DESIGN › Admin paneli ve güven: "Admin girişi iki faktörlü
 * doğrulamalıdır ve sadece /admin altındadır").
 *
 * Herkes e-posta + şifreyle normal giriş yapar. Admin uçları (`access: "admin"`) ayrıca oturumun
 * TOTP ile doğrulanmış olmasını ister: admin paneline girerken telefon uygulamasındaki 6 haneli
 * kod sorulur. Doğrulama oturuma bağlıdır ve `settings` › `auth.totpSessionHours` (varsayılan 12)
 * saat geçerlidir; sonra kod yeniden istenir. Oyuncu tarafı (kulüp, taktik) kod istemez.
 *
 * Akış (`UserSchema.totp` adminlerde doludur):
 * - `totp.enabled = false`: önce kurulum. `adminTotpSetup` gizli anahtarı ve `otpauth://`
 *   adresini (QR için) döner; admin uygulamaya ekler ve `adminTotpEnable` ile ilk kodu girer.
 * - `totp.enabled = true`, `totp.verified = false`: `adminTotpVerify` ile kod girilir.
 * - `totp.verified = true`: admin uçları açık.
 *
 * Admin uçlarının hataları: 403 `totp_setup_required` (kurulum yapılmamış), 403 `totp_required`
 * (kod girilmemiş ya da süresi dolmuş). Kod uçlarının hataları: 400 `invalid_totp` (yanlış ya da
 * kullanılmış kod), 409 `totp_already_enabled`, 409 `totp_setup_missing`, 409 `totp_not_enabled`,
 * 429 `too_many_attempts`, admin olmayana 403.
 *
 * Telefonunu kaybeden adminin kurulumu sunucuda sıfırlanır:
 * `pnpm --filter @kagz/server totp:reset <e-posta>`.
 */

/** Uygulamadaki 6 haneli kod. */
export const TotpCodeSchema = z.string().regex(/^\d{6}$/, "6 haneli kod");
export const TotpCodeBodySchema = z.object({ code: TotpCodeSchema }).strict();

/**
 * Kurulum bilgisi: yalnızca kurulumu yapan admine, bir kez gösterilir. `secret` elle girmek için
 * (base32), `otpauthUrl` QR kodu için.
 */
export const TotpSetupSchema = z
  .object({ secret: z.string().min(16), otpauthUrl: z.string().startsWith("otpauth://totp/") })
  .strict();
export type TotpSetup = z.infer<typeof TotpSetupSchema>;

/** Kod kabul edilince güncel kullanıcı (`totp.verified = true`). */
export const TotpUserResponseSchema = z.object({ user: UserSchema }).strict();

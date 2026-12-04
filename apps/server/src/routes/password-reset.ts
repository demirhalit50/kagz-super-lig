import { createHash, randomBytes } from "node:crypto";
import { contract } from "@kagz/shared";
import { eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { adminPolicy, type AppDeps } from "../app";
import { LoginLimiter } from "../auth/login-limiter";
import { hashPassword } from "../auth/password";
import { createSession, loadSessionUser, setSessionCookie } from "../auth/sessions";
import type { Db } from "../db/client";
import { passwordResets, sessions, users } from "../db/schema";
import { HttpError } from "../http/errors";
import { registerRoute } from "../http/route";
import { escapeHtml, mailerFromConfig } from "../mail/mailer";
import { getSetting } from "../settings/service";

type ResetRow = typeof passwordResets.$inferSelect;

const HOUR_MS = 3_600_000;

const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

/** Bağlantının açılacağı web adresi: `WEB_ORIGIN`'deki ilk adres. */
const resetUrl = (webOrigin: string, token: string) =>
  `${webOrigin.split(",")[0]!.trim().replace(/\/+$/, "")}/reset-password/${token}`;

function resetMail(to: string, displayName: string, url: string, minutes: number) {
  const subject = "KAGZ Süper Lig: şifre yenileme";
  const text = [
    `Merhaba ${displayName},`,
    "",
    "Şifreni yenilemek için bu bağlantıyı aç:",
    url,
    "",
    `Bağlantı ${minutes} dakika geçerli ve bir kez kullanılabilir.`,
    "Bu isteği sen yapmadıysan e-postayı yok sayabilirsin; şifren değişmez.",
  ].join("\n");
  const html = [
    `<p>Merhaba ${escapeHtml(displayName)},</p>`,
    `<p>Şifreni yenilemek için <a href="${escapeHtml(url)}">bu bağlantıyı</a> aç.</p>`,
    `<p>Bağlantı ${minutes} dakika geçerli ve bir kez kullanılabilir.</p>`,
    "<p>Bu isteği sen yapmadıysan e-postayı yok sayabilirsin; şifren değişmez.</p>",
  ].join("\n");
  return { to, subject, text, html };
}

/**
 * "Şifremi unuttum" (GAME_DESIGN › Teknik notlar › E-posta; sözleşme shared `password-reset.ts`).
 *
 * Kayıtlı e-postaya tek kullanımlık, süreli (`auth.passwordResetTtlMinutes`) bir bağlantı gider;
 * kayıtsız e-postaya da aynı yanıt döner ve gönderim yanıtı bekletmez (üyelik anlaşılmasın). Kod
 * yalnızca e-postada durur: veritabanında özeti saklanır, kayıtlara ve işlem kaydına yazılmaz.
 * Kişinin tek açık bağlantısı olur. İstekler e-posta ve IP başına sınırlıdır
 * (`auth.passwordResetPerEmailPerHour`, `auth.passwordResetPerIpPerHour`).
 */
export function passwordResetRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db, config } = deps;
  const policy = adminPolicy(deps);
  // E-posta göndericisi; null ise e-posta kapalı (503 `email_disabled`).
  const mailer = deps.mailer !== undefined ? deps.mailer : mailerFromConfig(config);
  const limiter = deps.resetLimiter ?? new LoginLimiter();

  /** Geçerli bağlantı; yoksa ya da kullanıldıysa 404, süresi dolduysa 410. */
  const findReset = async (conn: Db, token: string): Promise<ResetRow> => {
    const [row] = await conn
      .select()
      .from(passwordResets)
      .where(eq(passwordResets.id, tokenHash(token)));
    if (!row || row.usedAt) {
      throw new HttpError(404, "reset_not_found", "Bağlantı geçersiz ya da kullanılmış");
    }
    if (row.expiresAt.getTime() <= policy.now().getTime()) {
      throw new HttpError(410, "reset_expired", "Bağlantının süresi dolmuş");
    }
    return row;
  };

  registerRoute(app, contract.requestPasswordReset, async ({ body, req, reply }) => {
    if (!mailer) {
      throw new HttpError(503, "email_disabled", "E-posta gönderimi şu an kapalı");
    }
    const limits = {
      perEmail: await getSetting(db, "auth.passwordResetPerEmailPerHour"),
      perIp: await getSetting(db, "auth.passwordResetPerIpPerHour"),
      windowMs: HOUR_MS,
    };
    const gate = limiter.check(body.email, req.ip, limits);
    if (!gate.allowed) {
      const minutes = Math.ceil(gate.retryAfterMs / 60_000);
      reply.header("retry-after", String(Math.ceil(gate.retryAfterMs / 1000)));
      throw new HttpError(
        429,
        "too_many_attempts",
        `Çok fazla istek. ${minutes} dakika sonra tekrar dene.`,
      );
    }
    // Kayıtlı olsun olmasın her istek sayılır.
    limiter.fail(body.email, req.ip, limits);

    const [user] = await db
      .select({ id: users.id, displayName: users.displayName })
      .from(users)
      .where(eq(users.email, body.email));
    if (!user) return { ok: true as const };

    const minutes = await getSetting(db, "auth.passwordResetTtlMinutes");
    const token = randomBytes(32).toString("base64url");
    const now = policy.now();
    await db.transaction(async (transaction) => {
      const tx = transaction as unknown as Db;
      // Yeni bağlantı istenince eskisi geçersiz olur (tek açık bağlantı).
      await tx.delete(passwordResets).where(eq(passwordResets.userId, user.id));
      await tx.insert(passwordResets).values({
        id: tokenHash(token),
        userId: user.id,
        expiresAt: new Date(now.getTime() + minutes * 60_000),
        createdAt: now,
      });
    });
    // Gönderim beklenmez: yanıt süresinden üyelik anlaşılmasın. Hata kaydına e-posta ve kod
    // yazılmaz.
    const url = resetUrl(config.WEB_ORIGIN, token);
    void mailer
      .send(resetMail(body.email, user.displayName, url, minutes))
      .catch((err: unknown) => {
        app.log.error(
          { err: err instanceof Error ? err.message : String(err), userId: user.id },
          "Şifre sıfırlama e-postası gönderilemedi",
        );
      });
    return { ok: true as const };
  });

  registerRoute(app, contract.getPasswordReset, async ({ params }) => {
    const reset = await findReset(db, params.token);
    const [user] = await db
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, reset.userId));
    if (!user) throw new HttpError(404, "reset_not_found", "Bağlantı geçersiz ya da kullanılmış");
    return { email: user.email, expiresAt: reset.expiresAt.toISOString() };
  });

  registerRoute(app, contract.resetPassword, async ({ params, body, reply }) => {
    // Önce ucuz denetim: geçersiz kodla şifre özeti (argon2) hesaplatılamasın.
    await findReset(db, params.token);
    const passwordHash = await hashPassword(body.password);

    const userId = await db.transaction(async (transaction) => {
      const tx = transaction as unknown as Db;
      // Aynı bağlantıyla eşzamanlı iki istek: satır kilidi yalnızca birinin geçmesini sağlar.
      await tx.execute(
        sql`select id from password_resets where id = ${tokenHash(params.token)} for update`,
      );
      const reset = await findReset(tx, params.token);
      await tx.update(users).set({ passwordHash }).where(eq(users.id, reset.userId));
      // Şifre değişti: kişinin bütün oturumları düşer (bu cihazda aşağıda yenisi açılır).
      await tx.delete(sessions).where(eq(sessions.userId, reset.userId));
      await tx
        .update(passwordResets)
        .set({ usedAt: policy.now() })
        .where(eq(passwordResets.id, reset.id));
      return reset.userId;
    });

    const { token, expiresAt } = await createSession(db, userId);
    setSessionCookie(reply, token, expiresAt, config.NODE_ENV === "production");
    // Admin: iki faktör kurulumu kalır; panel yine kod ister (yeni oturum doğrulanmamıştır).
    const loaded = await loadSessionUser(db, userId, null, policy);
    if (!loaded) throw new HttpError(500, "internal", "Kullanıcı yüklenemedi");
    return { user: loaded.user };
  });
}

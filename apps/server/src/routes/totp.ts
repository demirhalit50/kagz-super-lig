import { contract, type User } from "@kagz/shared";
import { eq, sql } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { adminPolicy, type AppDeps } from "../app";
import { writeAudit } from "../audit/audit";
import { LoginLimiter } from "../auth/login-limiter";
import { open, seal } from "../auth/secret-box";
import { generateTotpSecret, otpauthUrl, verifyTotp } from "../auth/totp";
import type { Db } from "../db/client";
import { sessions, users } from "../db/schema";
import { HttpError, forbidden } from "../http/errors";
import { registerRoute } from "../http/route";

/**
 * Admin iki faktörlü doğrulama uçları (sözleşme ve akış: shared `totp.ts`). Erişim "user":
 * henüz kod girmemiş admin de çağırabilmeli; rol burada denetlenir. Gizli anahtar yalnızca
 * kurulum yanıtında, kurulumu yapan admine döner; veritabanında şifreli durur, kayda yazılmaz.
 */
export function totpRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db, config } = deps;
  const policy = adminPolicy(deps);
  // Kod denemeleri de sınırlanır (6 haneli kod deneme yanılmayla bulunmasın).
  const limiter = new LoginLimiter(undefined, () => policy.now().getTime());

  const requireAdmin = (user: User | null): User => {
    if (user?.role !== "admin") throw forbidden("İki faktörlü doğrulama yalnızca adminler içindir");
    return user;
  };
  const guard = (user: User, req: FastifyRequest) => {
    const gate = limiter.check(`totp:${user.id}`, req.ip);
    if (!gate.allowed) {
      throw new HttpError(
        429,
        "too_many_attempts",
        "Çok fazla hatalı kod. Biraz sonra tekrar dene.",
      );
    }
  };
  const invalid = (user: User, req: FastifyRequest) => {
    limiter.fail(`totp:${user.id}`, req.ip);
    return new HttpError(400, "invalid_totp", "Kod yanlış ya da daha önce kullanılmış");
  };
  /** Oturumu doğrulanmış sayar ve güncel kullanıcıyı döner. */
  const verified = async (tx: Db, user: User, req: FastifyRequest) => {
    await tx
      .update(sessions)
      .set({ totpVerifiedAt: policy.now() })
      .where(eq(sessions.id, req.sessionId!));
    limiter.succeed(`totp:${user.id}`);
    return { user: { ...user, totp: { enabled: true, verified: true } } };
  };

  registerRoute(app, contract.adminTotpSetup, async ({ user }) => {
    const admin = requireAdmin(user);
    const [row] = await db
      .select({ totpSecret: users.totpSecret })
      .from(users)
      .where(eq(users.id, admin.id));
    if (row?.totpSecret) {
      throw new HttpError(409, "totp_already_enabled", "İki faktörlü doğrulama zaten kurulu");
    }
    const secret = generateTotpSecret();
    await db
      .update(users)
      .set({ totpPendingSecret: seal(secret, config.SESSION_SECRET) })
      .where(eq(users.id, admin.id));
    return { secret, otpauthUrl: otpauthUrl(secret, admin.email) };
  });

  registerRoute(app, contract.adminTotpEnable, async ({ user, body, req }) => {
    const admin = requireAdmin(user);
    guard(admin, req);
    return db.transaction(async (transaction) => {
      const tx = transaction as unknown as Db;
      await tx.execute(sql`select id from users where id = ${admin.id} for update`);
      const [row] = await tx.select().from(users).where(eq(users.id, admin.id));
      if (row?.totpSecret) {
        throw new HttpError(409, "totp_already_enabled", "İki faktörlü doğrulama zaten kurulu");
      }
      const secret = row?.totpPendingSecret
        ? open(row.totpPendingSecret, config.SESSION_SECRET)
        : null;
      if (!row || !secret) {
        throw new HttpError(409, "totp_setup_missing", "Önce kurulumu başlat");
      }
      const step = verifyTotp(secret, body.code, policy.now().getTime(), null);
      if (step === null) throw invalid(admin, req);
      await tx
        .update(users)
        .set({ totpSecret: row.totpPendingSecret, totpPendingSecret: null, totpLastStep: step })
        .where(eq(users.id, admin.id));
      await writeAudit(tx, { actor: admin, action: "totp.enable", target: admin.id });
      return verified(tx, admin, req);
    });
  });

  registerRoute(app, contract.adminTotpVerify, async ({ user, body, req }) => {
    const admin = requireAdmin(user);
    guard(admin, req);
    return db.transaction(async (transaction) => {
      const tx = transaction as unknown as Db;
      // Aynı kodla eşzamanlı iki istek: satır kilidi, kodun yalnızca birinde geçmesini sağlar.
      await tx.execute(sql`select id from users where id = ${admin.id} for update`);
      const [row] = await tx.select().from(users).where(eq(users.id, admin.id));
      if (!row?.totpSecret) {
        throw new HttpError(409, "totp_not_enabled", "İki faktörlü doğrulama kurulu değil");
      }
      const secret = open(row.totpSecret, config.SESSION_SECRET);
      if (!secret) {
        // SESSION_SECRET değişmiş: anahtar açılamıyor. Sunucuda `totp:reset` ile sıfırlanır.
        throw new HttpError(
          409,
          "totp_reset_required",
          "Kurulum okunamıyor; sıfırlanması gerekiyor",
        );
      }
      const step = verifyTotp(secret, body.code, policy.now().getTime(), row.totpLastStep);
      if (step === null) throw invalid(admin, req);
      await tx.update(users).set({ totpLastStep: step }).where(eq(users.id, admin.id));
      return verified(tx, admin, req);
    });
  });
}

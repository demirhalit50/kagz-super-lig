import { contract } from "@kagz/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import {
  clearSessionCookie,
  createSession,
  deleteSession,
  loadSessionUser,
  setSessionCookie,
} from "../auth/sessions";
import { LoginLimiter } from "../auth/login-limiter";
import { hashPassword, verifyPassword } from "../auth/password";
import { adminPolicy, type AppDeps } from "../app";
import type { Db } from "../db/client";
import { clubs, users } from "../db/schema";
import { HttpError, notFound } from "../http/errors";
import { registerRoute } from "../http/route";
import { setFavorite } from "../league/favorites";

// Var olmayan kullanıcıda da aynı süreyi harcamak için (kullanıcı adı tahmini zorlaşsın).
let dummyHash: Promise<string> | null = null;

export function authRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db, config, loginLimiter } = deps;
  const limiter = loginLimiter ?? new LoginLimiter();

  registerRoute(app, contract.login, async ({ body, req, reply }) => {
    const email = body.email.toLowerCase();
    // Kaba kuvvete karşı: çok sayıda hatalı denemeden sonra şifre hiç denenmez (429).
    const gate = limiter.check(email, req.ip);
    if (!gate.allowed) {
      const minutes = Math.ceil(gate.retryAfterMs / 60_000);
      reply.header("retry-after", String(Math.ceil(gate.retryAfterMs / 1000)));
      throw new HttpError(
        429,
        "too_many_attempts",
        `Çok fazla hatalı giriş. ${minutes} dakika sonra tekrar dene.`,
      );
    }
    const [row] = await db.select().from(users).where(eq(users.email, email));
    dummyHash ??= hashPassword("timing-equalizer-password");
    const ok = row
      ? await verifyPassword(row.passwordHash, body.password)
      : (await verifyPassword(await dummyHash, body.password), false);
    if (!row || !ok) {
      limiter.fail(email, req.ip);
      throw new HttpError(401, "invalid_credentials", "E-posta ya da şifre hatalı");
    }
    limiter.succeed(email);
    // Admin de şifreyle girer; admin uçları ayrıca TOTP kodu ister (routes/totp.ts).
    const { token, expiresAt } = await createSession(db, row.id);
    setSessionCookie(reply, token, expiresAt, config.NODE_ENV === "production");
    const loaded = await loadSessionUser(db, row.id, null, adminPolicy(deps));
    if (!loaded) throw new HttpError(500, "internal", "Kullanıcı yüklenemedi");
    return { user: loaded.user };
  });

  registerRoute(app, contract.logout, async ({ req, reply }) => {
    if (req.sessionId) await deleteSession(db, req.sessionId);
    clearSessionCookie(reply);
    return { ok: true as const };
  });

  registerRoute(app, contract.me, async ({ user }) => ({ user }));

  /**
   * Misafirin favori takımı (GAME_DESIGN › Misafir). İstediği zaman değiştirebilir; her değişiklik
   * geçmişe yazılır (ödül, maçın taktik kilidi anındaki favoriye göre verilir).
   */
  registerRoute(app, contract.setFavoriteClub, async ({ body, user }) => {
    if (user?.role !== "guest") {
      throw new HttpError(403, "guest_only", "Favori takımı yalnızca misafirler seçer");
    }
    const [club] = await db.select({ id: clubs.id }).from(clubs).where(eq(clubs.id, body.clubId));
    if (!club) throw notFound("Kulüp");
    if (user.favoriteClubId !== club.id) {
      await db.transaction((tx) =>
        setFavorite(tx as unknown as Db, user.id, club.id, adminPolicy(deps).now()),
      );
    }
    return { user: { ...user, favoriteClubId: club.id } };
  });
}

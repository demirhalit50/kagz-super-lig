import { contract } from "@kagz/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import {
  clearSessionCookie,
  createSession,
  deleteSession,
  loadUserById,
  setSessionCookie,
} from "../auth/sessions";
import { hashPassword, verifyPassword } from "../auth/password";
import type { AppDeps } from "../app";
import { users } from "../db/schema";
import { HttpError } from "../http/errors";
import { registerRoute } from "../http/route";

// Var olmayan kullanıcıda da aynı süreyi harcamak için (kullanıcı adı tahmini zorlaşsın).
let dummyHash: Promise<string> | null = null;

export function authRoutes(app: FastifyInstance, { db, config }: AppDeps) {
  registerRoute(app, contract.login, async ({ body, reply }) => {
    const [row] = await db.select().from(users).where(eq(users.email, body.email.toLowerCase()));
    dummyHash ??= hashPassword("timing-equalizer-password");
    const ok = row
      ? await verifyPassword(row.passwordHash, body.password)
      : (await verifyPassword(await dummyHash, body.password), false);
    if (!row || !ok) throw new HttpError(401, "invalid_credentials", "E-posta ya da şifre hatalı");
    // TODO(Faz 2): Admin rolündeki kullanıcılar için TOTP ikinci adımı.
    const { token, expiresAt } = await createSession(db, row.id);
    setSessionCookie(reply, token, expiresAt, config.NODE_ENV === "production");
    const user = await loadUserById(db, row.id);
    if (!user) throw new HttpError(500, "internal", "Kullanıcı yüklenemedi");
    return { user };
  });

  registerRoute(app, contract.logout, async ({ req, reply }) => {
    if (req.sessionId) await deleteSession(db, req.sessionId);
    clearSessionCookie(reply);
    return { ok: true as const };
  });

  registerRoute(app, contract.me, async ({ user }) => ({ user }));
}

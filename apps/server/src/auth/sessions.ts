import { createHash, randomBytes } from "node:crypto";
import type { User } from "@kagz/shared";
import { and, eq, gt, sql } from "drizzle-orm";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { Db } from "../db/client";
import { clubs, sessions, users } from "../db/schema";
import { getSetting } from "../settings/service";

export const SESSION_COOKIE = "kagz_session";
const SESSION_DAYS = 30;

/**
 * Oturumun admin uçlarına erişimi (GAME_DESIGN: admin girişi iki faktörlüdür):
 * - `ok`: açık.
 * - `totp_required`: kurulum var ama bu oturumda kod girilmemiş ya da süresi dolmuş.
 * - `totp_setup_required`: kurulum yapılmamış (ve `ADMIN_TOTP_REQUIRED` açık).
 */
export type AdminAccess = "ok" | "totp_required" | "totp_setup_required";

declare module "fastify" {
  interface FastifyRequest {
    user: User | null;
    sessionId: string | null;
    /** Yalnızca admin kullanıcıda dolu. */
    adminAccess: AdminAccess | null;
  }
}

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

export async function createSession(
  db: Db,
  userId: string,
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 3600 * 1000);
  await db.insert(sessions).values({ id: sha256(token), userId, expiresAt });
  return { token, expiresAt };
}

export async function deleteSession(db: Db, sessionId: string) {
  await db.delete(sessions).where(eq(sessions.id, sessionId));
}

export function setSessionCookie(
  reply: FastifyReply,
  token: string,
  expiresAt: Date,
  secure: boolean,
) {
  reply.setCookie(SESSION_COOKIE, token, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure,
    signed: true,
    expires: expiresAt,
  });
}

export function clearSessionCookie(reply: FastifyReply) {
  reply.clearCookie(SESSION_COOKIE, { path: "/" });
}

export interface AdminPolicy {
  /** Adminler iki faktörlü doğrulamayı kurmak zorunda mı (`ADMIN_TOTP_REQUIRED`). */
  totpRequired: boolean;
  now: () => Date;
}

/**
 * Kullanıcıyı ve (adminse) bu oturumun admin erişimini yükler. `totpVerifiedAt`: oturumda kodun
 * en son doğrulandığı an; yeni oturumda null.
 */
export async function loadSessionUser(
  db: Db,
  userId: string,
  totpVerifiedAt: Date | null,
  policy: AdminPolicy,
): Promise<{ user: User; adminAccess: AdminAccess | null } | null> {
  const [row] = await db
    .select({
      id: users.id,
      lastSeenAt: users.lastSeenAt,
      email: users.email,
      displayName: users.displayName,
      role: users.role,
      clubId: clubs.id,
      favoriteClubId: users.favoriteClubId,
      totpEnabled: sql<boolean>`${users.totpSecret} is not null`,
    })
    .from(users)
    .leftJoin(clubs, eq(clubs.ownerUserId, users.id))
    .where(eq(users.id, userId))
    .limit(1);
  if (!row) return null;
  const { totpEnabled, favoriteClubId, lastSeenAt, ...base } = row;
  // Aynı anda gelen istekler dahil, menajer başına dakikada en fazla bir yazma.
  if (base.clubId && base.role !== "guest") {
    const now = policy.now();
    const cutoff = new Date(now.getTime() - 60_000);
    if (!lastSeenAt || lastSeenAt <= cutoff) {
      await db
        .update(users)
        .set({ lastSeenAt: now })
        .where(
          and(
            eq(users.id, userId),
            sql`(${users.lastSeenAt} is null or ${users.lastSeenAt} <= ${cutoff.toISOString()})`,
          ),
        );
    }
  }
  // Favori takım yalnızca misafirde döner (henüz seçmediyse null).
  const user = base.role === "guest" ? { ...base, favoriteClubId } : base;
  if (user.role !== "admin") return { user, adminAccess: null };

  let adminAccess: AdminAccess;
  if (!totpEnabled) {
    adminAccess = policy.totpRequired ? "totp_setup_required" : "ok";
  } else {
    const hours = await getSetting(db, "auth.totpSessionHours");
    const fresh =
      totpVerifiedAt !== null &&
      policy.now().getTime() - totpVerifiedAt.getTime() < hours * 3_600_000;
    adminAccess = fresh ? "ok" : "totp_required";
  }
  return {
    user: { ...user, totp: { enabled: totpEnabled, verified: adminAccess === "ok" } },
    adminAccess,
  };
}

/** Her istekte çerezden oturumu çözüp `req.user` ve `req.adminAccess`'i doldurur. */
export function registerSessionHook(app: FastifyInstance, db: Db, policy: AdminPolicy) {
  app.decorateRequest("user", null);
  app.decorateRequest("sessionId", null);
  app.decorateRequest("adminAccess", null);
  app.addHook("onRequest", async (req) => {
    const raw = req.cookies[SESSION_COOKIE];
    if (!raw) return;
    const unsigned = req.unsignCookie(raw);
    if (!unsigned.valid || !unsigned.value) return;
    const sessionId = sha256(unsigned.value);
    const rows = await db
      .select({ userId: sessions.userId, totpVerifiedAt: sessions.totpVerifiedAt })
      .from(sessions)
      .where(and(eq(sessions.id, sessionId), gt(sessions.expiresAt, new Date())))
      .limit(1);
    const row = rows[0];
    if (!row) return;
    const loaded = await loadSessionUser(db, row.userId, row.totpVerifiedAt, policy);
    if (!loaded) return;
    req.sessionId = sessionId;
    req.user = loaded.user;
    req.adminAccess = loaded.adminAccess;
  });
}

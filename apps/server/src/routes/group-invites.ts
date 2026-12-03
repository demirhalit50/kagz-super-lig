import { createHash, randomBytes } from "node:crypto";
import { contract, type GroupInvite } from "@kagz/shared";
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { adminPolicy, type AppDeps } from "../app";
import { writeAudit } from "../audit/audit";
import { LoginLimiter } from "../auth/login-limiter";
import { hashPassword } from "../auth/password";
import { createSession, loadSessionUser, setSessionCookie } from "../auth/sessions";
import type { Db } from "../db/client";
import { groupInvites, users } from "../db/schema";
import { HttpError, notFound } from "../http/errors";
import { registerRoute } from "../http/route";
import { getSetting } from "../settings/service";

type GroupInviteRow = typeof groupInvites.$inferSelect;

const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

const toGroupInvite = (row: GroupInviteRow): GroupInvite => ({
  id: row.id,
  role: row.role,
  createdAt: row.createdAt.toISOString(),
  expiresAt: row.expiresAt.toISOString(),
  joinedCount: row.joinedCount,
  revoked: row.revokedAt !== null,
});

/**
 * Grup davet bağlantısı (GAME_DESIGN › Grup davet bağlantısı; sözleşme shared `invite.ts`). Admin
 * tek bir bağlantı üretip grupla paylaşır; süresi dolana (`auth.groupInviteTtlHours`) ya da iptal
 * edilene kadar bağlantıyı açan herkes kendi e-postası, adı ve şifresiyle üye olur. Kod yalnızca
 * üretildiği yanıtta döner, veritabanında özeti durur. İşlem kaydına e-posta yazılmaz.
 */
export function groupInviteRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db, config } = deps;
  const policy = adminPolicy(deps);
  // Bağlantı herkese açık dolaşabilir: katılma denemeleri IP ve e-posta başına sınırlıdır.
  const limiter = deps.joinLimiter ?? new LoginLimiter();

  /** Geçerli bağlantı; yoksa ya da iptal edildiyse 404, süresi dolduysa 410. */
  const findValid = async (conn: Db, token: string): Promise<GroupInviteRow> => {
    const [row] = await conn
      .select()
      .from(groupInvites)
      .where(eq(groupInvites.tokenHash, tokenHash(token)));
    if (!row || row.revokedAt) {
      throw new HttpError(404, "invite_not_found", "Bağlantı geçersiz ya da iptal edilmiş");
    }
    if (row.expiresAt.getTime() <= policy.now().getTime()) {
      throw new HttpError(410, "invite_expired", "Bağlantının süresi dolmuş");
    }
    return row;
  };

  registerRoute(app, contract.adminCreateGroupInvite, async ({ body, user }) =>
    db.transaction(async (transaction) => {
      const tx = transaction as unknown as Db;
      const hours = await getSetting(tx, "auth.groupInviteTtlHours");
      const now = policy.now();
      const token = randomBytes(32).toString("base64url");
      const [row] = await tx
        .insert(groupInvites)
        .values({
          tokenHash: tokenHash(token),
          role: body.role,
          createdByUserId: user?.id ?? null,
          expiresAt: new Date(now.getTime() + hours * 3_600_000),
          createdAt: now,
        })
        .returning();
      const invite = toGroupInvite(row!);
      await writeAudit(tx, {
        actor: user,
        action: "group_invite.create",
        target: invite.id,
        after: { role: invite.role, expiresAt: invite.expiresAt },
      });
      return { ...invite, token };
    }),
  );

  registerRoute(app, contract.adminListGroupInvites, async () =>
    (
      await db
        .select()
        .from(groupInvites)
        .where(and(isNull(groupInvites.revokedAt), gt(groupInvites.expiresAt, policy.now())))
        .orderBy(desc(groupInvites.createdAt), desc(groupInvites.id))
    ).map(toGroupInvite),
  );

  registerRoute(app, contract.adminRevokeGroupInvite, async ({ params, user }) =>
    db.transaction(async (transaction) => {
      const tx = transaction as unknown as Db;
      await tx.execute(sql`select id from group_invites where id = ${params.inviteId} for update`);
      const [row] = await tx
        .select()
        .from(groupInvites)
        .where(eq(groupInvites.id, params.inviteId));
      if (!row) throw notFound("Bağlantı");
      if (row.revokedAt) return toGroupInvite(row);
      const [revoked] = await tx
        .update(groupInvites)
        .set({ revokedAt: policy.now() })
        .where(eq(groupInvites.id, row.id))
        .returning();
      await writeAudit(tx, {
        actor: user,
        action: "group_invite.revoke",
        target: row.id,
        after: { joinedCount: row.joinedCount },
      });
      return toGroupInvite(revoked!);
    }),
  );

  registerRoute(app, contract.getGroupInvite, async ({ params }) => {
    const row = await findValid(db, params.token);
    return { role: row.role, expiresAt: row.expiresAt.toISOString() };
  });

  registerRoute(app, contract.joinGroupInvite, async ({ params, body, req, reply }) => {
    const gate = limiter.check(body.email, req.ip);
    if (!gate.allowed) {
      const minutes = Math.ceil(gate.retryAfterMs / 60_000);
      reply.header("retry-after", String(Math.ceil(gate.retryAfterMs / 1000)));
      throw new HttpError(
        429,
        "too_many_attempts",
        `Çok fazla deneme. ${minutes} dakika sonra tekrar dene.`,
      );
    }
    // Her deneme sayılır (başarılı katılım da): açık bir bağlantıyla toplu hesap açılamasın.
    limiter.fail(body.email, req.ip);
    // Önce ucuz denetim: geçersiz bağlantıyla şifre özeti (argon2) hesaplatılamasın.
    await findValid(db, params.token);
    const passwordHash = await hashPassword(body.password);

    const userId = await db.transaction(async (transaction) => {
      const tx = transaction as unknown as Db;
      // Aynı bağlantıyla eşzamanlı katılımlar sıraya girer (sayaç ve e-posta denetimi tutarlı).
      await tx.execute(
        sql`select id from group_invites where token_hash = ${tokenHash(params.token)} for update`,
      );
      const invite = await findValid(tx, params.token);
      const [taken] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, body.email));
      if (taken) {
        throw new HttpError(
          409,
          "email_taken",
          "Bu e-posta zaten kayıtlı; şifreni unuttuysan lig yöneticisinden bağlantı iste",
        );
      }
      const [created] = await tx
        .insert(users)
        .values({
          email: body.email,
          passwordHash,
          displayName: body.displayName,
          role: invite.role,
        })
        .returning({ id: users.id });
      await tx
        .update(groupInvites)
        .set({ joinedCount: sql`${groupInvites.joinedCount} + 1` })
        .where(eq(groupInvites.id, invite.id));
      // Herkese açık kayıt: yeni üyenin adı ve rolü; e-posta yazılmaz.
      await writeAudit(tx, {
        actor: { id: created!.id },
        action: "group_invite.join",
        target: body.displayName,
        after: { role: invite.role, inviteId: invite.id },
      });
      return created!.id;
    });

    const { token, expiresAt } = await createSession(db, userId);
    setSessionCookie(reply, token, expiresAt, config.NODE_ENV === "production");
    const loaded = await loadSessionUser(db, userId, null, policy);
    if (!loaded) throw new HttpError(500, "internal", "Kullanıcı yüklenemedi");
    return { user: loaded.user };
  });
}

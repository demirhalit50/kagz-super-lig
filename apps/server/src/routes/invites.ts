import { createHash, randomBytes } from "node:crypto";
import { contract } from "@kagz/shared";
import { eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { adminPolicy, type AppDeps } from "../app";
import { writeAudit } from "../audit/audit";
import { hashPassword } from "../auth/password";
import { createSession, loadSessionUser, setSessionCookie } from "../auth/sessions";
import type { Db } from "../db/client";
import { invites, sessions, users } from "../db/schema";
import { HttpError } from "../http/errors";
import { registerRoute } from "../http/route";
import { getSetting } from "../settings/service";

type InviteRow = typeof invites.$inferSelect;

const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * Tek kullanımlık davet / şifre belirleme bağlantıları (sözleşme: shared `invite.ts`).
 * Açık kayıt ve e-postayla sıfırlama yok: admin bağlantı üretir, kişiye elden iletir.
 * Kod yalnızca üretildiği yanıtta döner; veritabanında özeti durur, işlem kaydına yazılmaz.
 */
export function inviteRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db, config } = deps;
  const policy = adminPolicy(deps);

  /** Geçerli bağlantıyı döner; yoksa ya da kullanılmışsa 404, süresi dolmuşsa 410. */
  const findInvite = async (conn: Db, token: string): Promise<InviteRow> => {
    const [row] = await conn
      .select()
      .from(invites)
      .where(eq(invites.id, tokenHash(token)));
    if (!row || row.usedAt) {
      throw new HttpError(404, "invite_not_found", "Bağlantı geçersiz ya da kullanılmış");
    }
    if (row.expiresAt.getTime() <= policy.now().getTime()) {
      throw new HttpError(410, "invite_expired", "Bağlantının süresi dolmuş");
    }
    return row;
  };

  registerRoute(app, contract.adminCreateInvite, async ({ body, user }) =>
    db.transaction(async (transaction) => {
      const tx = transaction as unknown as Db;
      const [existing] = await tx
        .select({ displayName: users.displayName })
        .from(users)
        .where(eq(users.email, body.email));
      // Kayıtlı e-posta: şifre yenileme (ad hesabınki kalır). Kayıtsız: yeni hesap, ad gerekli.
      const displayName = existing?.displayName ?? body.displayName;
      if (!displayName) {
        throw new HttpError(400, "display_name_required", "Yeni hesap için ad gerekli");
      }
      const kind = existing ? ("reset" as const) : ("new" as const);
      const hours = await getSetting(tx, "auth.inviteTtlHours");
      const expiresAt = new Date(policy.now().getTime() + hours * 3_600_000);
      const token = randomBytes(32).toString("base64url");
      // Aynı kişiye yeni bağlantı üretilince öncekiler geçersiz olur (tek geçerli bağlantı).
      await tx.delete(invites).where(eq(invites.email, body.email));
      await tx.insert(invites).values({
        id: tokenHash(token),
        email: body.email,
        displayName,
        kind,
        createdByUserId: user?.id ?? null,
        expiresAt,
      });
      // Herkese açık kayıt: kime ve hangi tür. Kod ve e-posta yazılmaz.
      await writeAudit(tx, {
        actor: user,
        action: "invite.create",
        target: displayName,
        after: { kind },
      });
      return { token, kind, email: body.email, displayName, expiresAt: expiresAt.toISOString() };
    }),
  );

  registerRoute(app, contract.getInvite, async ({ params }) => {
    const invite = await findInvite(db, params.token);
    return {
      kind: invite.kind,
      email: invite.email,
      displayName: invite.displayName,
      expiresAt: invite.expiresAt.toISOString(),
    };
  });

  registerRoute(app, contract.acceptInvite, async ({ params, body, reply }) => {
    // Önce ucuz denetim: geçersiz kodla şifre özeti (argon2) hesaplatılamasın.
    await findInvite(db, params.token);
    const passwordHash = await hashPassword(body.password);

    const userId = await db.transaction(async (transaction) => {
      const tx = transaction as unknown as Db;
      // Aynı bağlantıyla eşzamanlı iki istek: satır kilidi yalnızca birinin geçmesini sağlar.
      await tx.execute(
        sql`select id from invites where id = ${tokenHash(params.token)} for update`,
      );
      const invite = await findInvite(tx, params.token);
      const [existing] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, invite.email));
      let id: string;
      if (existing) {
        id = existing.id;
        await tx.update(users).set({ passwordHash }).where(eq(users.id, id));
        // Şifre değişti: eski oturumların hepsi düşer.
        await tx.delete(sessions).where(eq(sessions.userId, id));
      } else {
        const [created] = await tx
          .insert(users)
          .values({ email: invite.email, passwordHash, displayName: invite.displayName })
          .returning({ id: users.id });
        id = created!.id;
      }
      await tx.update(invites).set({ usedAt: policy.now() }).where(eq(invites.id, invite.id));
      return id;
    });

    const { token, expiresAt } = await createSession(db, userId);
    setSessionCookie(reply, token, expiresAt, config.NODE_ENV === "production");
    const loaded = await loadSessionUser(db, userId, null, policy);
    if (!loaded) throw new HttpError(500, "internal", "Kullanıcı yüklenemedi");
    return { user: loaded.user };
  });
}

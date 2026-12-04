import { createHash, randomBytes } from "node:crypto";
import { contract, type InviteClub } from "@kagz/shared";
import { and, eq, gt, isNull, ne, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { adminPolicy, type AppDeps } from "../app";
import { writeAudit } from "../audit/audit";
import { hashPassword } from "../auth/password";
import { createSession, loadSessionUser, setSessionCookie } from "../auth/sessions";
import type { Db } from "../db/client";
import { clubs, invites, sessions, users } from "../db/schema";
import { HttpError, notFound } from "../http/errors";
import { registerRoute } from "../http/route";
import { appMailer, escapeHtml, siteOrigin } from "../mail/mailer";
import { setFavorite } from "../league/favorites";
import { getSetting } from "../settings/service";

type InviteRow = typeof invites.$inferSelect;

const ownsClub = async (conn: Db, userId: string): Promise<boolean> =>
  (await conn.select({ id: clubs.id }).from(clubs).where(eq(clubs.ownerUserId, userId)).limit(1))
    .length > 0;

/** Kayıtlı kişi misafir yapılabilir mi: yönetici ya da kulübü olan biri misafir olamaz. */
async function assertCanBeGuest(conn: Db, user: { id: string; role: string }): Promise<void> {
  if (user.role === "admin") {
    throw new HttpError(409, "user_is_admin", "Yönetici misafir yapılamaz");
  }
  if (await ownsClub(conn, user.id)) {
    throw new HttpError(409, "user_has_club", "Bu kişinin zaten bir kulübü var");
  }
}

const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

const expiryFormat = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "Europe/Istanbul",
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
});

/** Davet / şifre belirleme e-postası. */
function inviteMail(
  invite: { email: string; displayName: string; kind: "new" | "reset"; expiresAt: string },
  url: string,
) {
  const fresh = invite.kind === "new";
  const subject = fresh
    ? "KAGZ Süper Lig'e davetlisin"
    : "KAGZ Süper Lig: şifre belirleme bağlantın";
  const lead = fresh
    ? "KAGZ Süper Lig'e davet edildin. Hesabını açmak için bu bağlantıdan şifreni belirle:"
    : "Şifreni yeniden belirlemek için bu bağlantıyı aç:";
  const until = expiryFormat.format(new Date(invite.expiresAt));
  const text = [
    `Merhaba ${invite.displayName},`,
    "",
    lead,
    url,
    "",
    `Bağlantı tek kullanımlık ve ${until}'e kadar geçerli.`,
  ].join("\n");
  const html = [
    `<p>Merhaba ${escapeHtml(invite.displayName)},</p>`,
    `<p>${escapeHtml(lead)}</p>`,
    `<p><a href="${escapeHtml(url)}">${escapeHtml(url)}</a></p>`,
    `<p>Bağlantı tek kullanımlık ve ${escapeHtml(until)}'e kadar geçerli.</p>`,
  ].join("\n");
  return { to: invite.email, subject, text, html };
}

/**
 * Tek kullanımlık davet / şifre belirleme bağlantıları (sözleşme: shared `invite.ts`).
 * Açık kayıt ve e-postayla sıfırlama yok: admin bağlantı üretir, kişiye elden iletir.
 * Kod yalnızca üretildiği yanıtta döner; veritabanında özeti durur, işlem kaydına yazılmaz.
 */
export function inviteRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db, config } = deps;
  const policy = adminPolicy(deps);
  // Davet e-postası (GAME_DESIGN › Teknik notlar › E-posta): istenirse; null ise e-posta kapalı.
  const mailer = appMailer(deps);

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

  registerRoute(app, contract.adminCreateInvite, async ({ body, user }) => {
    const created = await db.transaction(async (transaction) => {
      const tx = transaction as unknown as Db;
      // Misafir kulüp alamaz (GAME_DESIGN › Misafir).
      if (body.role === "guest" && body.clubId) {
        throw new HttpError(400, "guest_no_club", "Misafir davetinde kulüp seçilemez");
      }
      const [existing] = await tx
        .select({ id: users.id, displayName: users.displayName, role: users.role })
        .from(users)
        .where(eq(users.email, body.email));
      // Kayıtlı kişi misafir yapılacaksa: yöneticiyse ya da kulübü varsa olmaz.
      if (existing && body.role === "guest") await assertCanBeGuest(tx, existing);
      // Kayıtlı e-posta: şifre yenileme (ad hesabınki kalır). Kayıtsız: yeni hesap, ad gerekli.
      const displayName = existing?.displayName ?? body.displayName;
      if (!displayName) {
        throw new HttpError(400, "display_name_required", "Yeni hesap için ad gerekli");
      }
      const kind = existing ? ("reset" as const) : ("new" as const);
      const now = policy.now();

      // Davetle verilecek kulüp (GAME_DESIGN › Davet ve kulüp): sahipsiz olmalı, başka birine
      // söz verilmemiş olmalı, kişinin de kulübü olmamalı.
      let club: InviteClub | null = null;
      if (body.clubId) {
        // Kulüp satırı kilitlenir: aynı kulübe eşzamanlı iki davet üretilemesin.
        await tx.execute(sql`select id from clubs where id = ${body.clubId} for update`);
        const [row] = await tx
          .select({
            id: clubs.id,
            name: clubs.name,
            shortName: clubs.shortName,
            ownerUserId: clubs.ownerUserId,
            deletedAt: clubs.deletedAt,
          })
          .from(clubs)
          .where(eq(clubs.id, body.clubId));
        if (!row) throw notFound("Kulüp");
        if (row.deletedAt) {
          throw new HttpError(409, "club_not_available", "Bu kulüp çöp kutusunda");
        }
        if (row.ownerUserId) {
          throw new HttpError(409, "club_not_available", "Bu kulübün zaten bir sahibi var");
        }
        if (existing && (await ownsClub(tx, existing.id))) {
          throw new HttpError(409, "user_has_club", "Bu kişinin zaten bir kulübü var");
        }
        const [reserved] = await tx
          .select({ id: invites.id })
          .from(invites)
          .where(
            and(
              eq(invites.clubId, row.id),
              isNull(invites.usedAt),
              gt(invites.expiresAt, now),
              ne(invites.email, body.email),
            ),
          )
          .limit(1);
        if (reserved) {
          throw new HttpError(409, "club_reserved", "Bu kulüp için bekleyen başka bir davet var");
        }
        club = { id: row.id, name: row.name, shortName: row.shortName };
      }

      const hours = await getSetting(tx, "auth.inviteTtlHours");
      const expiresAt = new Date(now.getTime() + hours * 3_600_000);
      const token = randomBytes(32).toString("base64url");
      // Aynı kişiye yeni bağlantı üretilince öncekiler geçersiz olur (tek geçerli bağlantı).
      await tx.delete(invites).where(eq(invites.email, body.email));
      await tx.insert(invites).values({
        id: tokenHash(token),
        email: body.email,
        displayName,
        kind,
        createdByUserId: user?.id ?? null,
        clubId: club?.id ?? null,
        role: body.role ?? null,
        expiresAt,
      });
      // Herkese açık kayıt: kime, hangi tür, (varsa) hangi kulüp ve misafir ya da yönetici mi. Kod
      // ve e-posta yazılmaz.
      await writeAudit(tx, {
        actor: user,
        action: "invite.create",
        target: displayName,
        after: {
          kind,
          ...(club ? { club: club.name } : {}),
          ...(body.role === "guest" || body.role === "admin" ? { role: body.role } : {}),
        },
      });
      return {
        token,
        kind,
        email: body.email,
        displayName,
        expiresAt: expiresAt.toISOString(),
        club,
        ...(body.role ? { role: body.role } : {}),
      };
    });
    if (!body.sendEmail) return created;
    // Gönderim işlem bittikten sonra: bağlantı her durumda yanıtta döner (elle de iletilebilir).
    // Hata kaydına e-posta ve kod yazılmaz.
    let emailed = false;
    if (mailer) {
      try {
        await mailer.send(
          inviteMail(created, `${siteOrigin(config.WEB_ORIGIN)}/invite/${created.token}`),
        );
        emailed = true;
      } catch {
        emailed = false;
      }
    }
    return { ...created, emailed };
  });

  registerRoute(app, contract.getInvite, async ({ params }) => {
    const invite = await findInvite(db, params.token);
    const [club] = invite.clubId
      ? await db
          .select({ id: clubs.id, name: clubs.name, shortName: clubs.shortName })
          .from(clubs)
          .where(eq(clubs.id, invite.clubId))
      : [];
    return {
      kind: invite.kind,
      email: invite.email,
      displayName: invite.displayName,
      expiresAt: invite.expiresAt.toISOString(),
      club: club ?? null,
      ...(invite.role ? { role: invite.role } : {}),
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
        .select({ id: users.id, role: users.role })
        .from(users)
        .where(eq(users.email, invite.email));
      const now = policy.now();
      let id: string;
      if (existing) {
        id = existing.id;
        await tx.update(users).set({ passwordHash }).where(eq(users.id, id));
        // Şifre değişti: eski oturumların hepsi düşer.
        await tx.delete(sessions).where(eq(sessions.userId, id));
        // Rol (GAME_DESIGN › Misafir, Yönetici daveti): yönetici daveti kişiyi yönetici yapar
        // (misafirin favorisi silinir); misafir daveti kulüpsüz menajeri misafir yapar; kulüplü ya
        // da "menajer" daveti misafiri menajer yapar (favorisi silinir). Rolsüz davet rolü
        // değiştirmez; yönetici her zaman yönetici kalır.
        if (invite.role === "admin") {
          if (existing.role !== "admin") {
            await tx.update(users).set({ role: "admin" }).where(eq(users.id, id));
            if (existing.role === "guest") await setFavorite(tx, id, null, now);
            await writeAudit(tx, {
              actor: { id },
              action: "user.role",
              target: invite.displayName,
              before: { role: existing.role },
              after: { role: "admin" },
            });
          }
        } else if (invite.role === "guest" && existing.role !== "guest") {
          await assertCanBeGuest(tx, existing);
          await tx.update(users).set({ role: "guest" }).where(eq(users.id, id));
        } else if (existing.role === "guest" && (invite.clubId || invite.role === "player")) {
          await tx.update(users).set({ role: "player" }).where(eq(users.id, id));
          await setFavorite(tx, id, null, now);
        }
      } else {
        const [created] = await tx
          .insert(users)
          .values({
            email: invite.email,
            passwordHash,
            displayName: invite.displayName,
            role: invite.role ?? "player",
          })
          .returning({ id: users.id });
        id = created!.id;
        if (invite.role === "admin") {
          await writeAudit(tx, {
            actor: { id },
            action: "user.role",
            target: invite.displayName,
            before: { role: null },
            after: { role: "admin" },
          });
        }
      }
      if (invite.clubId) {
        // Kulüp bu arada başkasına verilmiş olabilir: o zaman hiçbir şey değişmez (hesap da
        // açılmaz, bağlantı da harcanmaz); admin yeni bir bağlantı üretir.
        await tx.execute(sql`select id from clubs where id = ${invite.clubId} for update`);
        const [club] = await tx
          .select({
            id: clubs.id,
            name: clubs.name,
            ownerUserId: clubs.ownerUserId,
            deletedAt: clubs.deletedAt,
          })
          .from(clubs)
          .where(eq(clubs.id, invite.clubId));
        if (!club || club.ownerUserId || club.deletedAt) {
          throw new HttpError(
            409,
            "club_not_available",
            "Kulüp artık boşta değil; lig yöneticisinden yeni bir bağlantı iste",
          );
        }
        if (await ownsClub(tx, id)) {
          throw new HttpError(409, "user_has_club", "Zaten bir kulübün var");
        }
        await tx.update(clubs).set({ ownerUserId: id, isBot: false }).where(eq(clubs.id, club.id));
        await writeAudit(tx, {
          actor: { id, email: invite.email },
          action: "club.assign",
          target: club.id,
          after: { club: club.name, owner: invite.displayName },
        });
      }
      await tx.update(invites).set({ usedAt: now }).where(eq(invites.id, invite.id));
      return id;
    });

    const { token, expiresAt } = await createSession(db, userId);
    setSessionCookie(reply, token, expiresAt, config.NODE_ENV === "production");
    const loaded = await loadSessionUser(db, userId, null, policy);
    if (!loaded) throw new HttpError(500, "internal", "Kullanıcı yüklenemedi");
    return { user: loaded.user };
  });
}

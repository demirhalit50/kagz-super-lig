import {
  CreatedGroupInviteSchema,
  GroupInviteInfoSchema,
  GroupInviteSchema,
  UserSchema,
} from "@kagz/shared";
import { asc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { LoginLimiter } from "../auth/login-limiter";
import { SESSION_COOKIE } from "../auth/sessions";
import type { Db } from "../db/client";
import { auditLog, groupInvites, users } from "../db/schema";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, login, seedTestLeague, testConfig, type TestClub } from "../test/league";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let owner: TestClub;
let adminCookie: string;
let clock = Date.parse("2027-02-01T10:00:00Z");
const HOUR = 3_600_000;

describe.runIf(HAS_TEST_DB)("grup davet bağlantısı (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [owner] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    const admin = await addAdmin(db);
    app = await buildApp({ db, config: testConfig, now: () => new Date(clock) });
    adminCookie = await login(app, admin);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const call = (
    method: "GET" | "POST",
    url: string,
    payload?: unknown,
    cookie?: string,
    target = app,
  ) =>
    target.inject({
      method,
      url: `/api${url}`,
      headers: cookie ? { cookie } : {},
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });
  const createOk = async (role: "player" | "guest") => {
    const res = await call("POST", "/admin/group-invites", { role }, adminCookie);
    expect(res.statusCode).toBe(200);
    return CreatedGroupInviteSchema.parse(res.json());
  };
  const list = async () =>
    GroupInviteSchema.array().parse(
      (await call("GET", "/admin/group-invites", undefined, adminCookie)).json(),
    );
  const join = (token: string, email: string, displayName = "Yeni Üye", target = app) =>
    call(
      "POST",
      `/auth/group-invites/${token}/join`,
      { email, displayName, password: "uzun-bir-sifre" },
      undefined,
      target,
    );
  const sessionOf = (res: Awaited<ReturnType<typeof call>>) => {
    const cookie = res.cookies.find((c) => c.name === SESSION_COOKIE);
    return cookie ? `${SESSION_COOKIE}=${cookie.value}` : null;
  };
  const audits = (action: string) =>
    db.select().from(auditLog).where(eq(auditLog.action, action)).orderBy(asc(auditLog.id));

  it("yalnızca admin üretir; rol menajer ya da misafir", async () => {
    expect((await call("POST", "/admin/group-invites", { role: "player" })).statusCode).toBe(401);
    const ownerCookie = await login(app, owner.email);
    expect(
      (await call("POST", "/admin/group-invites", { role: "player" }, ownerCookie)).statusCode,
    ).toBe(403);
    // Grup bağlantısıyla yönetici olunmaz.
    expect(
      (await call("POST", "/admin/group-invites", { role: "admin" }, adminCookie)).statusCode,
    ).toBe(400);
    expect((await call("GET", "/admin/group-invites", undefined, ownerCookie)).statusCode).toBe(
      403,
    );
    expect(await db.select().from(groupInvites)).toHaveLength(0);
  });

  it("bağlantı 12 saat geçerli; kod yalnızca özetiyle saklanır, kayda yazılmaz", async () => {
    const invite = await createOk("player");
    expect(invite).toMatchObject({ role: "player", joinedCount: 0, revoked: false });
    expect(invite.token.length).toBeGreaterThanOrEqual(43);
    expect(Date.parse(invite.expiresAt)).toBe(clock + 12 * HOUR);
    const [row] = await db.select().from(groupInvites);
    expect(JSON.stringify(row)).not.toContain(invite.token);
    const [audit] = await audits("group_invite.create");
    expect(audit).toMatchObject({
      target: invite.id,
      after: { role: "player", expiresAt: invite.expiresAt },
    });
    expect(JSON.stringify(audit)).not.toContain(invite.token);

    const { token: _token, ...listed } = invite;
    expect(await list()).toEqual([listed]);
    const info = await call("GET", `/auth/group-invites/${invite.token}`);
    expect(GroupInviteInfoSchema.parse(info.json())).toEqual({
      role: "player",
      expiresAt: invite.expiresAt,
    });
    const unknown = await call("GET", `/auth/group-invites/${"x".repeat(43)}`);
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json().error.code).toBe("invite_not_found");
  });

  it("katılan menajer hesabı açılır, oturum başlar; e-posta kayda yazılmaz", async () => {
    const [invite] = await db.select().from(groupInvites);
    const token = (await createOk("player")).token;
    const res = await join(token, "  Grup1@Test.Local ", "Grup Bir");
    expect(res.statusCode).toBe(200);
    const user = UserSchema.parse(res.json().user);
    expect(user).toMatchObject({
      email: "grup1@test.local",
      displayName: "Grup Bir",
      role: "player",
      clubId: null,
    });
    const me = await call("GET", "/auth/me", undefined, sessionOf(res)!);
    expect(me.json().user.id).toBe(user.id);
    // İlk bağlantı kullanılmadı; yalnızca kullanılanın sayacı artar.
    expect((await list()).find((g) => g.id === invite!.id)?.joinedCount).toBe(0);

    expect((await join(token, "grup2@test.local", "Grup İki")).statusCode).toBe(200);
    const used = (await db.select().from(groupInvites)).find((g) => g.joinedCount > 0);
    expect(used?.joinedCount).toBe(2);
    const joins = await audits("group_invite.join");
    expect(joins.map((a) => a.target)).toEqual(["Grup Bir", "Grup İki"]);
    expect(joins[0]).toMatchObject({
      actorUserId: user.id,
      actorEmail: null,
      after: { role: "player", inviteId: used!.id },
    });
    expect(JSON.stringify(joins)).not.toContain("@test.local");

    // Kayıtlı e-posta (büyük/küçük harf ayrımı olmadan) reddedilir; hesap açılmaz.
    const taken = await join(token, "GRUP1@test.local", "Başkası");
    expect(taken.statusCode).toBe(409);
    expect(taken.json().error.code).toBe("email_taken");
    const owners = await join(token, owner.email, "Sahip");
    expect(owners.json().error.code).toBe("email_taken");
    expect((await db.select().from(groupInvites)).find((g) => g.id === used!.id)?.joinedCount).toBe(
      2,
    );
  });

  it("misafir bağlantısı misafir hesabı açar (favorisiz)", async () => {
    const { token } = await createOk("guest");
    const res = await join(token, "misafir@test.local", "Misafir Üye");
    expect(res.statusCode).toBe(200);
    expect(res.json().user).toMatchObject({ role: "guest", clubId: null, favoriteClubId: null });
    const [row] = await db.select().from(users).where(eq(users.email, "misafir@test.local"));
    expect(row?.role).toBe("guest");
  });

  it("iptal edilen bağlantı 404; katılanların hesabı kalır; iptal bir kez kaydedilir", async () => {
    const invite = await createOk("player");
    expect((await join(invite.token, "iptal@test.local", "İptal Öncesi")).statusCode).toBe(200);
    const res = await call(
      "POST",
      `/admin/group-invites/${invite.id}/revoke`,
      undefined,
      adminCookie,
    );
    expect(res.statusCode).toBe(200);
    expect(GroupInviteSchema.parse(res.json())).toMatchObject({ revoked: true, joinedCount: 1 });
    expect((await list()).map((g) => g.id)).not.toContain(invite.id);
    expect((await call("GET", `/auth/group-invites/${invite.token}`)).statusCode).toBe(404);
    const late = await join(invite.token, "gec@test.local", "Geç Kalan");
    expect(late.statusCode).toBe(404);
    expect(late.json().error.code).toBe("invite_not_found");
    expect(await db.select().from(users).where(eq(users.email, "iptal@test.local"))).toHaveLength(
      1,
    );

    const again = await call(
      "POST",
      `/admin/group-invites/${invite.id}/revoke`,
      undefined,
      adminCookie,
    );
    expect(again.statusCode).toBe(200);
    expect(await audits("group_invite.revoke")).toHaveLength(1);
    expect((await audits("group_invite.revoke"))[0]).toMatchObject({
      target: invite.id,
      after: { joinedCount: 1 },
    });
    const unknown = "00000000-0000-4000-8000-000000000000";
    expect(
      (await call("POST", `/admin/group-invites/${unknown}/revoke`, undefined, adminCookie))
        .statusCode,
    ).toBe(404);
  });

  it("süresi dolan bağlantı 410 ve listeden düşer", async () => {
    const invite = await createOk("player");
    clock += 12 * HOUR;
    const info = await call("GET", `/auth/group-invites/${invite.token}`);
    expect(info.statusCode).toBe(410);
    expect(info.json().error.code).toBe("invite_expired");
    const res = await join(invite.token, "sure@test.local", "Süresi Geçmiş");
    expect(res.statusCode).toBe(410);
    expect(await list()).toEqual([]);
    expect(await db.select().from(users).where(eq(users.email, "sure@test.local"))).toHaveLength(0);
  });

  it("katılma denemeleri IP başına sınırlıdır", async () => {
    const limited = await buildApp({
      db,
      config: testConfig,
      now: () => new Date(clock),
      joinLimiter: new LoginLimiter({ perEmail: 5, perIp: 2, windowMs: HOUR }),
    });
    try {
      const { token } = await createOk("guest");
      expect((await join(token, "s1@test.local", "Sınır Bir", limited)).statusCode).toBe(200);
      expect((await join(token, "s2@test.local", "Sınır İki", limited)).statusCode).toBe(200);
      const blocked = await join(token, "s3@test.local", "Sınır Üç", limited);
      expect(blocked.statusCode).toBe(429);
      expect(blocked.json().error.code).toBe("too_many_attempts");
      expect(blocked.headers["retry-after"]).toBeDefined();
      expect(await db.select().from(users).where(eq(users.email, "s3@test.local"))).toHaveLength(0);
    } finally {
      await limited.close();
    }
  });
});

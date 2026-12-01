import { CreatedInviteSchema, InviteInfoSchema, type User } from "@kagz/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { SESSION_COOKIE } from "../auth/sessions";
import type { Db } from "../db/client";
import { auditLog, invites, settings, users } from "../db/schema";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import {
  TEST_PASSWORD,
  addAdmin,
  login,
  seedTestLeague,
  testConfig,
  type TestClub,
} from "../test/league";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let owner: TestClub;
let adminCookie: string;
let clock = Date.parse("2027-02-01T10:00:00Z");

const tick = (hours: number) => {
  clock += hours * 3_600_000;
};

describe.runIf(HAS_TEST_DB)("davet bağlantıları (gerçek veritabanı)", () => {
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

  const call = (method: "GET" | "POST", url: string, cookie?: string, payload?: unknown) =>
    app.inject({
      method,
      url,
      headers: cookie ? { cookie } : {},
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });
  const create = (payload: unknown, cookie = adminCookie) =>
    call("POST", "/api/admin/invites", cookie, payload);
  const createOk = async (payload: unknown) => {
    const res = await create(payload);
    expect(res.statusCode).toBe(200);
    return CreatedInviteSchema.parse(res.json());
  };
  const accept = (token: string, password: string) =>
    call("POST", `/api/auth/invites/${token}/accept`, undefined, { password });
  const sessionOf = (res: Awaited<ReturnType<typeof call>>) => {
    const cookie = res.cookies.find((c) => c.name === SESSION_COOKIE);
    return cookie ? `${SESSION_COOKIE}=${cookie.value}` : null;
  };
  const tryLogin = (email: string, password: string) =>
    call("POST", "/api/auth/login", undefined, { email, password });

  it("yalnızca admin üretir; yeni e-postada ad zorunlu", async () => {
    const body = { email: "yeni@test.local", displayName: "Yeni Üye" };
    expect((await call("POST", "/api/admin/invites", undefined, body)).statusCode).toBe(401);
    expect((await create(body, await login(app, owner.email))).statusCode).toBe(403);
    const noName = await create({ email: "yeni@test.local" });
    expect(noName.statusCode).toBe(400);
    expect(noName.json().error.code).toBe("display_name_required");
    expect((await create({ email: "e-posta-degil" })).statusCode).toBe(400);
    expect(await db.select().from(invites)).toHaveLength(0);
  });

  it("yeni üye: bağlantı açılır, şifre belirlenince hesap açılır ve oturum başlar", async () => {
    const invite = await createOk({ email: "  Yeni@Test.Local ", displayName: "Yeni Üye" });
    expect(invite).toMatchObject({
      kind: "new",
      email: "yeni@test.local",
      displayName: "Yeni Üye",
    });
    expect(invite.token.length).toBeGreaterThanOrEqual(43);
    expect(Date.parse(invite.expiresAt)).toBe(clock + 24 * 3_600_000);

    // Kod veritabanında yok (yalnızca özeti); kayıtta kod ve e-posta yok.
    const [row] = await db.select().from(invites);
    expect(JSON.stringify(row)).not.toContain(invite.token);
    const [entry] = await db.select().from(auditLog).where(eq(auditLog.action, "invite.create"));
    expect(entry).toMatchObject({ target: "Yeni Üye", before: null, after: { kind: "new" } });
    const log = (await call("GET", "/api/audit-log", adminCookie)).body;
    expect(log).not.toContain(invite.token);
    expect(log).not.toContain("yeni@test.local");

    // Bağlantı girişsiz açılır.
    const info = await call("GET", `/api/auth/invites/${invite.token}`);
    expect(info.statusCode).toBe(200);
    expect(InviteInfoSchema.parse(info.json())).toEqual({
      kind: "new",
      email: "yeni@test.local",
      displayName: "Yeni Üye",
      expiresAt: invite.expiresAt,
      club: null,
    });
    const unknown = await call("GET", `/api/auth/invites/${"x".repeat(43)}`);
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json().error.code).toBe("invite_not_found");
    expect((await call("GET", "/api/auth/invites/kisa")).statusCode).toBe(400);

    // Kısa şifre: 400 ve bağlantı harcanmaz.
    expect((await accept(invite.token, "kisa")).statusCode).toBe(400);
    const ok = await accept(invite.token, "yepyeni-sifre-1");
    expect(ok.statusCode).toBe(200);
    const user = ok.json<{ user: User }>().user;
    expect(user).toMatchObject({
      email: "yeni@test.local",
      displayName: "Yeni Üye",
      role: "player",
      clubId: null,
    });
    const cookie = sessionOf(ok);
    expect(cookie).not.toBeNull();
    expect((await call("GET", "/api/auth/me", cookie!)).json<{ user: User }>().user.id).toBe(
      user.id,
    );
    expect((await tryLogin("yeni@test.local", "yepyeni-sifre-1")).statusCode).toBe(200);

    // Tek kullanımlık.
    for (const res of [
      await call("GET", `/api/auth/invites/${invite.token}`),
      await accept(invite.token, "baska-bir-sifre-2"),
    ]) {
      expect(res.statusCode).toBe(404);
      expect(res.json().error.code).toBe("invite_not_found");
    }
    expect((await tryLogin("yeni@test.local", "baska-bir-sifre-2")).statusCode).toBe(401);
  });

  it("kayıtlı e-posta: şifre yenileme; eski şifre ve eski oturumlar düşer, kulüp kalır", async () => {
    const oldSession = await login(app, owner.email);
    // Gönderilen ad yok sayılır: hesabın adı kalır.
    const invite = await createOk({ email: owner.email, displayName: "Başka Ad" });
    expect(invite).toMatchObject({ kind: "reset", displayName: "Sahip 1" });

    const ok = await accept(invite.token, "yenilenmis-sifre-1");
    expect(ok.statusCode).toBe(200);
    expect(ok.json<{ user: User }>().user).toMatchObject({
      email: owner.email,
      displayName: "Sahip 1",
      clubId: owner.id,
    });
    // `me` girişsiz de 200 döner (`user: null`); korumalı uç 401 verir.
    expect((await call("GET", "/api/auth/me", oldSession)).json().user).toBeNull();
    expect((await call("GET", "/api/audit-log", oldSession)).statusCode).toBe(401);
    expect((await call("GET", "/api/audit-log", sessionOf(ok)!)).statusCode).toBe(200);
    expect((await tryLogin(owner.email, TEST_PASSWORD)).statusCode).toBe(401);
    expect((await tryLogin(owner.email, "yenilenmis-sifre-1")).statusCode).toBe(200);
    expect(await db.select().from(users).where(eq(users.email, owner.email))).toHaveLength(1);
  });

  it("süre: `auth.inviteTtlHours` sonra 410; yeni bağlantı öncekini geçersiz kılar", async () => {
    const first = await createOk({ email: "gec@test.local", displayName: "Geç Kalan" });
    const second = await createOk({ email: "gec@test.local", displayName: "Geç Kalan" });
    expect((await call("GET", `/api/auth/invites/${first.token}`)).statusCode).toBe(404);
    expect((await accept(first.token, "yepyeni-sifre-1")).statusCode).toBe(404);

    tick(23.9);
    expect((await call("GET", `/api/auth/invites/${second.token}`)).statusCode).toBe(200);
    tick(0.2);
    for (const res of [
      await call("GET", `/api/auth/invites/${second.token}`),
      await accept(second.token, "yepyeni-sifre-1"),
    ]) {
      expect(res.statusCode).toBe(410);
      expect(res.json().error.code).toBe("invite_expired");
    }
    expect(await db.select().from(users).where(eq(users.email, "gec@test.local"))).toHaveLength(0);

    // Süre ayardan okunur.
    await db.insert(settings).values({ key: "auth.inviteTtlHours", value: 2 });
    const short = await createOk({ email: "gec@test.local", displayName: "Geç Kalan" });
    expect(Date.parse(short.expiresAt)).toBe(clock + 2 * 3_600_000);
  });

  it("aynı bağlantıyla eşzamanlı iki istek: yalnızca biri geçer", async () => {
    const invite = await createOk({ email: "cift@test.local", displayName: "Çift Tık" });
    const results = await Promise.all([
      accept(invite.token, "birinci-sifre-1"),
      accept(invite.token, "ikinci-sifre-2"),
    ]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 404]);
    expect(await db.select().from(users).where(eq(users.email, "cift@test.local"))).toHaveLength(1);
  });
});

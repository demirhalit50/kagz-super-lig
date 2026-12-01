import { TotpSetupSchema, type User } from "@kagz/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { LOGIN_LIMITS } from "../auth/login-limiter";
import { totpAt } from "../auth/totp";
import type { Db } from "../db/client";
import { auditLog, sessions, users } from "../db/schema";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, login, seedTestLeague, testConfig, type TestClub } from "../test/league";

let db: Db;
let close: () => Promise<void>;
/** Üretimdeki gibi: adminler iki faktörü kurmak zorunda. Saat testte ilerletilir. */
let app: FastifyInstance;
/** Geliştirmedeki gibi: kurulum zorunlu değil. */
let devApp: FastifyInstance;
let player: TestClub;
let admin: string;
let clock = Date.parse("2027-01-10T12:00:00Z");
let secret = "";

const tick = (seconds: number) => {
  clock += seconds * 1000;
};
const code = () => totpAt(secret, clock);

describe.runIf(HAS_TEST_DB)("admin iki faktörlü doğrulama (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [player] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    admin = await addAdmin(db);
    const now = () => new Date(clock);
    app = await buildApp({ db, config: { ...testConfig, ADMIN_TOTP_REQUIRED: true }, now });
    devApp = await buildApp({ db, config: testConfig, now });
  });

  afterAll(async () => {
    await app?.close();
    await devApp?.close();
    await close?.();
  });

  const call = (
    target: FastifyInstance,
    method: "GET" | "POST",
    url: string,
    cookie?: string,
    payload?: unknown,
  ) =>
    target.inject({
      method,
      url,
      headers: cookie ? { cookie } : {},
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });
  const me = async (target: FastifyInstance, cookie: string) =>
    (await call(target, "GET", "/api/auth/me", cookie)).json<{ user: User }>().user;
  const adminRow = async () => (await db.select().from(users).where(eq(users.email, admin)))[0]!;

  it("kurulum zorunluyken: kurulumsuz admin admin uçlarına giremez; oyuncu tarafı etkilenmez", async () => {
    const cookie = await login(app, admin);
    expect((await me(app, cookie)).totp).toEqual({ enabled: false, verified: false });
    const res = await call(app, "GET", "/api/admin/settings", cookie);
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe("totp_setup_required");
    // Giriş gerektiren normal uçlar açık.
    expect((await call(app, "GET", "/api/audit-log", cookie)).statusCode).toBe(200);
    // Kurulumdan önce kod uçları anlamlı hata verir.
    const early = await call(app, "POST", "/api/auth/totp/verify", cookie, { code: "123456" });
    expect(early.statusCode).toBe(409);
    expect(early.json().error.code).toBe("totp_not_enabled");
    const noSetup = await call(app, "POST", "/api/auth/totp/enable", cookie, { code: "123456" });
    expect(noSetup.json().error.code).toBe("totp_setup_missing");
  });

  it("kurulum zorunlu değilken (geliştirme): kurulumsuz admin girebilir", async () => {
    const cookie = await login(devApp, admin);
    expect((await me(devApp, cookie)).totp).toEqual({ enabled: false, verified: true });
    expect((await call(devApp, "GET", "/api/admin/settings", cookie)).statusCode).toBe(200);
  });

  it("oyuncu kod uçlarını kullanamaz; `totp` alanı yalnızca adminde", async () => {
    const cookie = await login(app, player.email);
    expect((await me(app, cookie)).totp).toBeUndefined();
    for (const [path, body] of [
      ["/api/auth/totp/setup", undefined],
      ["/api/auth/totp/enable", { code: "123456" }],
      ["/api/auth/totp/verify", { code: "123456" }],
    ] as const) {
      expect((await call(app, "POST", path, cookie, body)).statusCode).toBe(403);
    }
    expect((await call(app, "POST", "/api/auth/totp/setup")).statusCode).toBe(401);
  });

  it("kurulum: anahtar bir kez gösterilir, şifreli saklanır; ilk kodla etkinleşir ve oturum açılır", async () => {
    const cookie = await login(app, admin);
    const setup = await call(app, "POST", "/api/auth/totp/setup", cookie);
    expect(setup.statusCode).toBe(200);
    const info = TotpSetupSchema.parse(setup.json());
    secret = info.secret;
    expect(info.otpauthUrl).toContain(`secret=${secret}`);
    expect(decodeURIComponent(info.otpauthUrl)).toContain(admin);
    // Veritabanında düz metin yok.
    const pending = await adminRow();
    expect(pending.totpSecret).toBeNull();
    expect(pending.totpPendingSecret).not.toBeNull();
    expect(pending.totpPendingSecret).not.toContain(secret);

    // Geçersiz biçim 400 (şema); yanlış kod 400 invalid_totp ve kurulum etkinleşmez.
    expect(
      (await call(app, "POST", "/api/auth/totp/enable", cookie, { code: "12ab" })).statusCode,
    ).toBe(400);
    const wrong = await call(app, "POST", "/api/auth/totp/enable", cookie, {
      code: code() === "000000" ? "111111" : "000000",
    });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json().error.code).toBe("invalid_totp");
    expect((await adminRow()).totpSecret).toBeNull();

    const ok = await call(app, "POST", "/api/auth/totp/enable", cookie, { code: code() });
    expect(ok.statusCode).toBe(200);
    expect(ok.json<{ user: User }>().user.totp).toEqual({ enabled: true, verified: true });
    expect((await call(app, "GET", "/api/admin/settings", cookie)).statusCode).toBe(200);

    const stored = await adminRow();
    expect(stored.totpSecret).not.toBeNull();
    expect(stored.totpSecret).not.toContain(secret);
    expect(stored.totpPendingSecret).toBeNull();
    // Kayda geçer; anahtar ya da e-posta kayıtta yok.
    const [entry] = await db.select().from(auditLog).where(eq(auditLog.action, "totp.enable"));
    expect(entry).toMatchObject({ target: stored.id, before: null, after: null });
    // Kurulu iken yeniden kurulum ya da etkinleştirme olmaz.
    for (const [path, body] of [
      ["/api/auth/totp/setup", undefined],
      ["/api/auth/totp/enable", { code: "123456" }],
    ] as const) {
      const again = await call(app, "POST", path, cookie, body);
      expect(again.statusCode).toBe(409);
      expect(again.json().error.code).toBe("totp_already_enabled");
    }
  });

  it("yeni oturum: şifre yetmez, kod gerekir; kullanılmış kod yeniden geçmez", async () => {
    tick(60);
    const cookie = await login(app, admin);
    expect((await me(app, cookie)).totp).toEqual({ enabled: true, verified: false });
    const gated = await call(app, "GET", "/api/admin/settings", cookie);
    expect(gated.statusCode).toBe(403);
    expect(gated.json().error.code).toBe("totp_required");
    // Kurulum yaptıktan sonra geliştirme kipinde de kod istenir.
    const devCookie = await login(devApp, admin);
    expect((await call(devApp, "GET", "/api/admin/settings", devCookie)).statusCode).toBe(403);

    const used = code();
    const ok = await call(app, "POST", "/api/auth/totp/verify", cookie, { code: used });
    expect(ok.statusCode).toBe(200);
    expect(ok.json<{ user: User }>().user.totp).toEqual({ enabled: true, verified: true });
    expect((await call(app, "GET", "/api/admin/settings", cookie)).statusCode).toBe(200);
    // Doğrulama oturuma bağlı: diğer oturum hâlâ kapalı ve aynı kodu kullanamaz.
    expect((await call(devApp, "GET", "/api/admin/settings", devCookie)).statusCode).toBe(403);
    const replay = await call(devApp, "POST", "/api/auth/totp/verify", devCookie, { code: used });
    expect(replay.statusCode).toBe(400);
    expect(replay.json().error.code).toBe("invalid_totp");
    // Sonraki kodla o da açılır.
    tick(30);
    expect(
      (await call(devApp, "POST", "/api/auth/totp/verify", devCookie, { code: code() })).statusCode,
    ).toBe(200);
  });

  it("doğrulama süresi dolunca kod yeniden istenir; çıkışla birlikte düşer", async () => {
    tick(60);
    const cookie = await login(app, admin);
    await call(app, "POST", "/api/auth/totp/verify", cookie, { code: code() });
    expect((await call(app, "GET", "/api/admin/settings", cookie)).statusCode).toBe(200);
    tick(11 * 3600);
    expect((await call(app, "GET", "/api/admin/settings", cookie)).statusCode).toBe(200);
    tick(2 * 3600);
    const expired = await call(app, "GET", "/api/admin/settings", cookie);
    expect(expired.statusCode).toBe(403);
    expect(expired.json().error.code).toBe("totp_required");
    expect((await me(app, cookie)).totp).toEqual({ enabled: true, verified: false });

    await call(app, "POST", "/api/auth/totp/verify", cookie, { code: code() });
    await call(app, "POST", "/api/auth/logout", cookie);
    expect((await call(app, "GET", "/api/admin/settings", cookie)).statusCode).toBe(401);
  });

  it("çok sayıda yanlış kod: doğru kod da 429; pencere geçince açılır", async () => {
    tick(60);
    const cookie = await login(app, admin);
    for (let i = 0; i < LOGIN_LIMITS.perEmail; i++) {
      const bad = code() === "000000" ? "111111" : "000000";
      expect(
        (await call(app, "POST", "/api/auth/totp/verify", cookie, { code: bad })).statusCode,
      ).toBe(400);
    }
    const blocked = await call(app, "POST", "/api/auth/totp/verify", cookie, { code: code() });
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().error.code).toBe("too_many_attempts");
    tick(LOGIN_LIMITS.windowMs / 1000 + 30);
    expect(
      (await call(app, "POST", "/api/auth/totp/verify", cookie, { code: code() })).statusCode,
    ).toBe(200);
  });

  it("anahtar hiçbir yanıtta ve oturum kaydında yok; SESSION_SECRET değişirse sıfırlama gerekir", async () => {
    tick(60);
    const cookie = await login(app, admin);
    const bodies = [
      (await call(app, "GET", "/api/auth/me", cookie)).body,
      (await call(app, "POST", "/api/auth/totp/verify", cookie, { code: code() })).body,
      (await call(app, "GET", "/api/audit-log", cookie)).body,
    ].join("\n");
    expect(bodies).not.toContain(secret);
    expect(bodies).not.toContain((await adminRow()).totpSecret);
    expect(JSON.stringify(await db.select().from(sessions))).not.toContain(secret);

    // Başka SESSION_SECRET ile çalışan sunucu anahtarı açamaz.
    const other = await buildApp({
      db,
      config: {
        ...testConfig,
        ADMIN_TOTP_REQUIRED: true,
        SESSION_SECRET: "baska-bir-oturum-anahtari",
      },
      now: () => new Date(clock),
    });
    tick(30);
    const otherCookie = await login(other, admin);
    const res = await call(other, "POST", "/api/auth/totp/verify", otherCookie, { code: code() });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("totp_reset_required");
    await other.close();
  });
});

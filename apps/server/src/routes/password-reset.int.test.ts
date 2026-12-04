import { createHash } from "node:crypto";
import { AcceptInviteResponseSchema, PasswordResetInfoSchema } from "@kagz/shared";
import { eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { LoginLimiter } from "../auth/login-limiter";
import { SESSION_COOKIE } from "../auth/sessions";
import type { Db } from "../db/client";
import { auditLog, passwordResets, users } from "../db/schema";
import type { MailMessage, Mailer } from "../mail/mailer";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { TEST_PASSWORD, login, seedTestLeague, testConfig, type TestClub } from "../test/league";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let owner: TestClub;
let clock = Date.parse("2027-03-01T10:00:00Z");
const HOUR = 3_600_000;
const NEW_PASSWORD = "yepyeni-sifre-42";

/** Gönderilenleri tutan sahte gönderici; `fail` açıksa gönderim hata verir. */
const outbox: MailMessage[] = [];
let failSend = false;
const fakeMailer: Mailer = {
  send: async (message) => {
    outbox.push(message);
    if (failSend) throw new Error("SMTP bağlantısı kurulamadı");
  },
};

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

describe.runIf(HAS_TEST_DB)("şifremi unuttum (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [owner] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    app = await buildApp({
      db,
      config: testConfig,
      now: () => new Date(clock),
      mailer: fakeMailer,
      resetLimiter: new LoginLimiter(undefined, () => clock),
    });
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const request = (email: string, target = app) =>
    target.inject({ method: "POST", url: "/api/auth/password-resets", payload: { email } });
  const open = (token: string) =>
    app.inject({ method: "GET", url: `/api/auth/password-resets/${token}` });
  const reset = (token: string, password = NEW_PASSWORD) =>
    app.inject({
      method: "POST",
      url: `/api/auth/password-resets/${token}`,
      payload: { password },
    });
  const me = (cookie: string) =>
    app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie } });
  /** Son e-postadaki bağlantının kodu. */
  const lastToken = () => {
    const match = /\/reset-password\/([A-Za-z0-9_-]+)/.exec(outbox.at(-1)?.text ?? "");
    if (!match) throw new Error("E-postada bağlantı yok");
    return match[1]!;
  };
  const resetsOf = (email: string) =>
    db
      .select({ id: passwordResets.id, usedAt: passwordResets.usedAt })
      .from(passwordResets)
      .innerJoin(users, eq(users.id, passwordResets.userId))
      .where(eq(users.email, email));

  it("e-posta ayarlı değilse 503 email_disabled", async () => {
    const off = await buildApp({ db, config: testConfig, mailer: null });
    try {
      const res = await request(owner.email, off);
      expect(res.statusCode).toBe(503);
      expect(res.json()).toMatchObject({ error: { code: "email_disabled" } });
    } finally {
      await off.close();
    }
  });

  it("kayıtsız e-postaya da aynı yanıt; e-posta gitmez", async () => {
    const res = await request("kimse@test.local");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    expect(outbox).toHaveLength(0);
    expect(await db.select().from(passwordResets)).toHaveLength(0);
  });

  it("kayıtlı e-postaya tek kullanımlık bağlantı gider; veritabanında yalnızca özeti durur", async () => {
    // Büyük harf ve boşluk: sözleşme e-postayı küçültür.
    const res = await request(`  ${owner.email.toUpperCase()} `);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    expect(outbox).toHaveLength(1);
    const mail = outbox[0]!;
    expect(mail.to).toBe(owner.email);
    expect(mail.subject).toContain("şifre");
    const token = lastToken();
    expect(token.length).toBeGreaterThanOrEqual(40);
    expect(mail.text).toContain(`http://localhost:5173/reset-password/${token}`);
    expect(mail.html).toContain(`href="http://localhost:5173/reset-password/${token}"`);
    expect(mail.text).toContain("60 dakika");

    const rows = await resetsOf(owner.email);
    expect(rows).toEqual([{ id: sha256(token), usedAt: null }]);
    // Kod işlem kaydına yazılmaz.
    const audits = await db
      .select()
      .from(auditLog)
      .where(
        sql`${auditLog.before}::text like ${`%${token}%`} or ${auditLog.after}::text like ${`%${token}%`}`,
      );
    expect(audits).toHaveLength(0);
  });

  it("bağlantı açılınca hesap ve son geçerlilik zamanı döner", async () => {
    const res = await open(lastToken());
    expect(res.statusCode).toBe(200);
    expect(PasswordResetInfoSchema.parse(res.json())).toEqual({
      email: owner.email,
      expiresAt: new Date(clock + HOUR).toISOString(),
    });
    expect((await open("x".repeat(43))).statusCode).toBe(404);
  });

  it("yeni istek eski bağlantıyı geçersiz kılar", async () => {
    const old = lastToken();
    clock += 60_000;
    expect((await request(owner.email)).statusCode).toBe(200);
    const fresh = lastToken();
    expect(fresh).not.toBe(old);
    expect((await open(old)).json()).toMatchObject({ error: { code: "reset_not_found" } });
    expect((await open(fresh)).statusCode).toBe(200);
    expect(await resetsOf(owner.email)).toHaveLength(1);
  });

  it("süresi dolan bağlantı 410", async () => {
    const token = lastToken();
    clock += HOUR;
    const res = await open(token);
    expect(res.statusCode).toBe(410);
    expect(res.json()).toMatchObject({ error: { code: "reset_expired" } });
    expect((await reset(token)).statusCode).toBe(410);
  });

  it("yeni şifre: diğer oturumlar kapanır, bu cihazda oturum açılır, bağlantı harcanır", async () => {
    clock += 2 * HOUR; // istek sınırı penceresi boşalsın
    const oldSession = await login(app, owner.email);
    expect((await request(owner.email)).statusCode).toBe(200);
    const token = lastToken();

    const short = await reset(token, "kisa");
    expect(short.statusCode).toBe(400);

    const res = await reset(token);
    expect(res.statusCode).toBe(200);
    const body = AcceptInviteResponseSchema.parse(res.json());
    expect(body.user.email).toBe(owner.email);
    const cookie = res.cookies.find((c) => c.name === SESSION_COOKIE);
    expect(cookie).toBeDefined();
    expect((await me(`${SESSION_COOKIE}=${cookie!.value}`)).json()).toMatchObject({
      user: { email: owner.email },
    });
    expect((await me(oldSession)).json()).toEqual({ user: null });

    // Eski şifre artık geçmez, yenisi geçer.
    await expect(login(app, owner.email, TEST_PASSWORD)).rejects.toThrow(/401/);
    await login(app, owner.email, NEW_PASSWORD);

    // Bağlantı bir kez kullanılır.
    expect((await open(token)).json()).toMatchObject({ error: { code: "reset_not_found" } });
    expect((await reset(token, "baska-bir-sifre")).statusCode).toBe(404);
    const [row] = await resetsOf(owner.email);
    expect(row?.usedAt).not.toBeNull();
  });

  it("gönderim hatası yanıtı değiştirmez", async () => {
    clock += 2 * HOUR;
    failSend = true;
    try {
      const sent = outbox.length;
      const res = await request(owner.email);
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ ok: true });
      expect(outbox).toHaveLength(sent + 1);
    } finally {
      failSend = false;
    }
  });

  it("istekler e-posta ve IP başına saatlik sınırlı (kayıtsız e-posta da sayılır)", async () => {
    clock += 2 * HOUR;
    // E-posta başına 3.
    for (let i = 0; i < 3; i++) expect((await request("biri@test.local")).statusCode).toBe(200);
    const blocked = await request("biri@test.local");
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json()).toMatchObject({ error: { code: "too_many_attempts" } });
    expect(Number(blocked.headers["retry-after"])).toBe(3600);

    // IP başına 10: bu IP'den 3 istek sayıldı, reddedilen sayılmaz.
    for (let i = 0; i < 7; i++) {
      expect((await request(`kisi${i}@test.local`)).statusCode).toBe(200);
    }
    expect((await request("son@test.local")).statusCode).toBe(429);

    // Bir saat sonra yine istenebilir.
    clock += HOUR;
    expect((await request("biri@test.local")).statusCode).toBe(200);
  });
});

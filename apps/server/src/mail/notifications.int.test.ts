import { CreatedInviteSchema, DEFAULT_EMAIL_PREFERENCES, EmailSettingsSchema } from "@kagz/shared";
import { and, asc, eq, isNull, like } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  auctions,
  auditLog,
  emailOutbox,
  fixtures,
  inboxMessages,
  settings,
  users,
} from "../db/schema";
import { runDueAuctions } from "../league/auction";
import { startSeason } from "../league/service";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import type { MailMessage, Mailer } from "./mailer";
import {
  deliverEmails,
  queueMatchStarting,
  queueTacticReminders,
  queueTransferWaves,
  runEmailJobs,
} from "./notifications";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const SITE = "http://localhost:5173";
const inDays = (d: number) => new Date(Date.now() + d * DAY).toISOString().slice(0, 10);

/** Gönderilenleri tutan sahte gönderici; `failSend` açıksa hata verir. */
const sent: MailMessage[] = [];
let failSend = false;
const fakeMailer: Mailer = {
  send: async (message) => {
    if (failSend) throw new Error("SMTP bağlantısı kurulamadı");
    sent.push(message);
  },
};

describe.runIf(HAS_TEST_DB)("e-posta bildirimleri (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let cookieA: string;
  let cookieB: string;
  let adminCookie: string;
  let clock = Date.now();

  const call = (
    method: "GET" | "PUT" | "POST",
    url: string,
    cookie?: string,
    payload?: unknown,
    target = app,
  ) =>
    target.inject({
      method,
      url: `/api${url}`,
      headers: cookie ? { cookie } : {},
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });
  const userIdOf = async (email: string) =>
    (await db.select({ id: users.id }).from(users).where(eq(users.email, email)))[0]!.id;
  const pendingOf = async (email: string) =>
    db
      .select()
      .from(emailOutbox)
      .where(and(eq(emailOutbox.userId, await userIdOf(email)), isNull(emailOutbox.sentAt)))
      .orderBy(asc(emailOutbox.id));
  const sentTo = (email: string) => sent.filter((m) => m.to === email);

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
    await db.insert(settings).values([
      { key: "league.teams", value: 4 },
      { key: "auction.windowHours", value: 48 },
      { key: "auction.waveHours", value: 24 },
    ]);
    app = await buildApp({
      db,
      config: testConfig,
      now: () => new Date(clock),
      mailer: fakeMailer,
    });
    cookieA = await login(app, A.email);
    cookieB = await login(app, B.email);
    adminCookie = await login(app, await addAdmin(db));
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("tercihler: varsayılan hepsi açık; yalnızca gönderilen tür değişir; girişsiz 401", async () => {
    expect((await call("GET", "/me/email")).statusCode).toBe(401);
    const res = await call("GET", "/me/email", cookieA);
    expect(res.statusCode).toBe(200);
    expect(EmailSettingsSchema.parse(res.json())).toEqual({
      enabled: true,
      email: A.email,
      preferences: DEFAULT_EMAIL_PREFERENCES,
    });

    const put = await call("PUT", "/me/email", cookieB, { announcement: false });
    expect(put.statusCode).toBe(200);
    expect(EmailSettingsSchema.parse(put.json()).preferences).toEqual({
      ...DEFAULT_EMAIL_PREFERENCES,
      announcement: false,
    });
    expect((await call("PUT", "/me/email", cookieB, { unknown: true })).statusCode).toBe(400);
    expect((await call("PUT", "/me/email", cookieB, { tactic: "evet" })).statusCode).toBe(400);
    // A'nın tercihi değişmedi.
    const again = EmailSettingsSchema.parse((await call("GET", "/me/email", cookieA)).json());
    expect(again.preferences.announcement).toBe(true);

    // SMTP ayarlı değilse `enabled: false` (tercih yine kaydedilir).
    const off = await buildApp({ db, config: testConfig, mailer: null });
    try {
      const offCookie = await login(off, A.email);
      const offRes = await call("PUT", "/me/email", offCookie, { outbid: false }, off);
      expect(offRes.statusCode).toBe(200);
      expect(EmailSettingsSchema.parse(offRes.json())).toMatchObject({
        enabled: false,
        preferences: { outbid: false },
      });
      await call("PUT", "/me/email", offCookie, { outbid: true }, off);
    } finally {
      await off.close();
    }
  });

  it("davet: istenirse e-postayla gider (`emailed`); kod kayda ve hataya yazılmaz", async () => {
    sent.length = 0;
    const plain = CreatedInviteSchema.parse(
      (
        await call("POST", "/admin/invites", adminCookie, {
          email: "yeni1@test.local",
          displayName: "Yeni Bir",
        })
      ).json(),
    );
    expect(plain.emailed).toBeUndefined();
    expect(sent).toHaveLength(0);

    const mailed = CreatedInviteSchema.parse(
      (
        await call("POST", "/admin/invites", adminCookie, {
          email: "yeni2@test.local",
          displayName: "Yeni İki",
          sendEmail: true,
        })
      ).json(),
    );
    expect(mailed.emailed).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe("yeni2@test.local");
    expect(sent[0]!.text).toContain(`${SITE}/invite/${mailed.token}`);
    expect(sent[0]!.html).toContain("Yeni İki");

    // Gönderim hata verirse davet yine üretilir, `emailed: false`.
    failSend = true;
    try {
      const failed = CreatedInviteSchema.parse(
        (
          await call("POST", "/admin/invites", adminCookie, {
            email: "yeni3@test.local",
            displayName: "Yeni Üç",
            sendEmail: true,
          })
        ).json(),
      );
      expect(failed.emailed).toBe(false);
      expect(failed.token).toBeTruthy();
    } finally {
      failSend = false;
    }

    // E-posta kapalıysa `emailed: false`.
    const off = await buildApp({ db, config: testConfig, mailer: null });
    try {
      const offAdmin = await login(off, "yonetici@test.local");
      const res = await call(
        "POST",
        "/admin/invites",
        offAdmin,
        { email: "yeni4@test.local", displayName: "Yeni Dört", sendEmail: true },
        off,
      );
      expect(CreatedInviteSchema.parse(res.json()).emailed).toBe(false);
    } finally {
      await off.close();
    }

    const audits = await db.select().from(auditLog).where(eq(auditLog.action, "invite.create"));
    expect(JSON.stringify(audits)).not.toContain(mailed.token);
  });

  it("duyuru: kapatmayan herkese ayrı e-postayla gider", async () => {
    sent.length = 0;
    const body = { title: "Sunucu güncellendi", body: "Yeni taktik paketi açıldı.\nİyi oyunlar." };
    expect((await call("POST", "/admin/announcements", adminCookie, body)).statusCode).toBe(200);
    expect(await pendingOf(A.email)).toHaveLength(1);

    const summary = await deliverEmails(db, fakeMailer, SITE, new Date(clock));
    expect(summary.failed).toBe(0);
    const toA = sentTo(A.email);
    expect(toA).toHaveLength(1);
    expect(toA[0]!.subject).toBe("KAGZ Süper Lig duyurusu: Sunucu güncellendi");
    expect(toA[0]!.text).toContain(`${SITE}/news`);
    expect(toA[0]!.text).toContain(`${SITE}/profile`);
    // B duyuruları kapattı: gitmez, satırı silinir.
    expect(sentTo(B.email)).toHaveLength(0);
    expect(await pendingOf(B.email)).toHaveLength(0);
    // Gönderilen satır ikinci kez gitmez.
    await deliverEmails(db, fakeMailer, SITE, new Date(clock));
    expect(sentTo(A.email)).toHaveLength(1);
  });

  it("transfer dönemi ve teklif geçildi: hatırlatmalar saatte tek e-postada birleşir", async () => {
    await startSeason(db, { startsOn: inDays(10), actor: null });
    const [summer] = await db.select().from(auctions).where(eq(auctions.kind, "summer"));
    expect(await runDueAuctions(db, summer!.startsAt)).toHaveLength(1);
    clock = summer!.startsAt.getTime() + MINUTE;

    // Dönem açıldı: kulübü olan herkese bir kez (aynı dalga ikinci kez yazılmaz).
    expect(await queueTransferWaves(db, new Date(clock))).toBe(3);
    expect(await queueTransferWaves(db, new Date(clock))).toBe(0);

    // A önde, B geçer: A'ya "teklifin geçildi"; B tekrar geçilirse bekleyen tek hatırlatma kalır.
    const state = await call("GET", "/auction", cookieA);
    const lot = (state.json() as { lots: { id: string; minNextBid: number }[] }).lots.at(-1)!;
    const bid = (cookie: string, amount: number) =>
      call("POST", `/auction/lots/${lot.id}/bids`, cookie, { amount });
    expect((await bid(cookieA, lot.minNextBid)).statusCode).toBe(200);
    expect((await bid(cookieB, lot.minNextBid * 2)).statusCode).toBe(200);
    expect((await bid(cookieA, lot.minNextBid * 3)).statusCode).toBe(200);
    expect((await bid(cookieB, lot.minNextBid * 4)).statusCode).toBe(200);
    const outbidA = (await pendingOf(A.email)).filter((r) => r.topic === "outbid");
    expect(outbidA).toHaveLength(1);
    expect(outbidA[0]!.body).toContain("€");
    expect((await pendingOf(B.email)).filter((r) => r.topic === "outbid")).toHaveLength(1);

    sent.length = 0;
    await deliverEmails(db, fakeMailer, SITE, new Date(clock));
    const toA = sentTo(A.email);
    expect(toA).toHaveLength(1);
    expect(toA[0]!.subject).toBe("KAGZ Süper Lig: 2 hatırlatma");
    expect(toA[0]!.text).toContain("transfer dönemi açıldı");
    expect(toA[0]!.text).toContain("teklifin geçildi");
    expect(toA[0]!.text).toContain(`${SITE}/auction`);

    // Bir saat dolmadan yeni hatırlatma bekler; dolunca gider.
    expect((await bid(cookieA, lot.minNextBid * 5)).statusCode).toBe(200);
    expect(await pendingOf(B.email)).toHaveLength(1);
    sent.length = 0;
    await deliverEmails(db, fakeMailer, SITE, new Date(clock + 30 * MINUTE));
    expect(sentTo(B.email)).toHaveLength(0);
    await deliverEmails(db, fakeMailer, SITE, new Date(clock + HOUR));
    expect(sentTo(B.email)).toHaveLength(1);
    expect(sentTo(B.email)[0]!.subject).toBe("KAGZ Süper Lig: Teklifin geçildi");
  });

  it("taktik hatırlatması: kilitten belirli saat önce, o maç için kaydetmeyene", async () => {
    const [first] = await db
      .select()
      .from(fixtures)
      .where(eq(fixtures.status, "scheduled"))
      .orderBy(asc(fixtures.scheduledAt))
      .limit(1);
    const lock = 60 * MINUTE; // league.tacticLockMinutes varsayılanı
    const before = (ms: number) => new Date(first!.scheduledAt.getTime() - lock - ms);
    // Henüz erken (3 saatten fazla var).
    expect(await queueTacticReminders(db, before(3 * HOUR + MINUTE))).toBe(0);
    // İlk haftada 4 kulüp oynar; bot kulübe gitmez: üç menajere birer hatırlatma.
    expect(await queueTacticReminders(db, before(3 * HOUR - MINUTE))).toBe(3);
    // Aynı maç için ikinci kez yazılmaz.
    expect(await queueTacticReminders(db, before(2 * HOUR))).toBe(0);
    const rows = await db.select().from(emailOutbox).where(like(emailOutbox.key, "tactic:%"));
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.path === "/tactic")).toBe(true);
    expect(rows[0]!.body).toContain("otomatik");
  });

  it("maç başlıyor: maça 15 dakika kala iki menajere bir kez, beklemeden; mesaj kutusuna yazılmaz", async () => {
    const [first] = await db
      .select()
      .from(fixtures)
      .where(eq(fixtures.status, "scheduled"))
      .orderBy(asc(fixtures.scheduledAt))
      .limit(1);
    const before = (minutes: number) => new Date(first!.scheduledAt.getTime() - minutes * MINUTE);
    // push.matchLeadMinutes (15) dolmadan yazılmaz.
    expect(await queueMatchStarting(db, before(20))).toBe(0);
    // İlk haftada 4 kulüp oynar; bot kulübe gitmez: üç menajere birer e-posta.
    expect(await queueMatchStarting(db, before(10))).toBe(3);
    expect(await queueMatchStarting(db, before(5))).toBe(0);
    const rows = await db.select().from(emailOutbox).where(like(emailOutbox.key, "match:%"));
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.topic === "match" && r.path?.startsWith("/matches/"))).toBe(true);
    expect(rows[0]!.title).toBe("Maçın 10 dakika sonra başlıyor");
    // Telefona ayrıca gittiği için mesaj kutusuna düşmez (aynı haber iki kez bildirilmesin).
    expect(
      await db.select().from(inboxMessages).where(like(inboxMessages.key, "match:%")),
    ).toHaveLength(0);

    // Kapatan menajere gitmez; diğerlerine saatlik birleştirmeyi beklemeden ayrı e-posta gider.
    const bId = await userIdOf(B.email);
    const bWanted = rows.some((r) => r.userId === bId);
    expect((await call("PUT", "/me/email", cookieB, { match: false })).statusCode).toBe(200);
    sent.length = 0;
    await deliverEmails(db, fakeMailer, SITE, before(9));
    const matchMails = sent.filter((m) => m.subject.startsWith("Maçın 10 dakika sonra başlıyor: "));
    expect(matchMails).toHaveLength(bWanted ? 2 : 3);
    expect(matchMails.some((m) => m.to === B.email)).toBe(false);
    expect(matchMails[0]!.text).toContain(`${SITE}/matches/`);
    await call("PUT", "/me/email", cookieB, { match: true });
  });

  it("gönderilemeyen yeniden denenir, 5 denemede bırakılır; e-posta kapalıysa bekleyenler silinir", async () => {
    await db.delete(emailOutbox);
    await call("POST", "/admin/announcements", adminCookie, {
      title: "Bakım",
      body: "Gece bakım var.",
    });
    const pending = await pendingOf(A.email);
    expect(pending).toHaveLength(1);
    failSend = true;
    try {
      for (let i = 1; i <= 4; i++) {
        const s = await deliverEmails(db, fakeMailer, SITE, new Date(clock));
        expect(s.failed).toBeGreaterThan(0);
        expect((await pendingOf(A.email))[0]!.attempts).toBe(i);
      }
      await deliverEmails(db, fakeMailer, SITE, new Date(clock));
      expect(await pendingOf(A.email)).toHaveLength(0);
    } finally {
      failSend = false;
    }

    await call("POST", "/admin/announcements", adminCookie, {
      title: "Bakım bitti",
      body: "Her şey yolunda.",
    });
    expect(await pendingOf(A.email)).toHaveLength(1);
    const summary = await runEmailJobs(db, null, SITE, new Date(clock));
    // E-posta kapalıyken de hatırlatmalar mesaj kutusu için üretilir; hiçbiri gönderilmez.
    expect(summary).toMatchObject({ sent: 0 });
    expect(summary.dropped).toBeGreaterThan(0);
    expect(await pendingOf(A.email)).toHaveLength(0);
  });
});

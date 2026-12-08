import { PushSettingsSchema, type PushPayload } from "@kagz/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { inboxMessages, pushLog, pushSubscriptions, settings, users } from "../db/schema";
import { localDayHour } from "../league/seal";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { runPushJobs } from "./notify";
import type { PushDevice, PushSender } from "./sender";

const DEVICE_A = "https://fcm.googleapis.com/fcm/send/device-a";
const DEVICE_GONE = "https://fcm.googleapis.com/fcm/send/device-gone";
const keys = { p256dh: "BPublicKeyOfTheBrowser", auth: "authsecret" };

/** Sahte gönderici: gönderilenleri tutar; adı "gone" içeren cihaz artık yok. */
function fakeSender() {
  const sent: { device: PushDevice; payload: PushPayload }[] = [];
  const sender: PushSender = {
    publicKey: "BTestPublicKey",
    async send(device, payload) {
      if (device.endpoint.includes("gone")) return "gone";
      sent.push({ device, payload });
      return "ok";
    },
  };
  return { sender, sent };
}

/** Telefon bildirimi (GAME_DESIGN › Teknik notlar › Telefon bildirimi). */
describe.runIf(HAS_TEST_DB)("telefon bildirimi (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let cookieA: string;
  let userA: string;
  const { sender, sent } = fakeSender();

  const set = (key: string, value: unknown) =>
    db
      .insert(settings)
      .values({ key, value })
      .onConflictDoUpdate({ target: settings.key, set: { value } });
  const call = (method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
    app.inject({
      method,
      url: `/api${url}`,
      headers: { cookie: cookieA },
      ...(payload ? { payload } : {}),
    });
  const message = (topic: "outbid" | "trade" | "training" | "announcement", key: string) =>
    db.insert(inboxMessages).values({ userId: userA, topic, key, title: key, body: "Metin" });

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    app = await buildApp({ db, config: testConfig, push: sender });
    cookieA = await login(app, A.email);
    userA = (await db.select({ id: users.id }).from(users).where(eq(users.email, A.email)))[0]!.id;
    // Sessiz saat yok (gece kuralı ayrıca denenir).
    await set("push.quietHours", { start: 0, end: 0 });
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("cihaz kaydı, tercih; maç ve mesaj bildirimi; saatlik sınır; geçersiz cihaz silinir", async () => {
    const empty = PushSettingsSchema.parse((await call("GET", "/me/push")).json());
    expect(empty).toMatchObject({ enabled: true, publicKey: "BTestPublicKey", devices: 0 });

    // Bilinmeyen servis adresi reddedilir.
    expect(
      (await call("POST", "/me/push/devices", { endpoint: "https://evil.example/x", keys }))
        .statusCode,
    ).toBe(400);
    for (const endpoint of [DEVICE_A, DEVICE_GONE]) {
      expect((await call("POST", "/me/push/devices", { endpoint, keys })).statusCode).toBe(200);
    }
    // Aynı cihaz yeniden kaydedilince çoğalmaz.
    const twice = await call("POST", "/me/push/devices", { endpoint: DEVICE_A, keys });
    expect(PushSettingsSchema.parse(twice.json()).devices).toBe(2);

    const off = await call("PUT", "/me/push", { trade: false });
    expect(PushSettingsSchema.parse(off.json()).preferences).toMatchObject({
      trade: false,
      outbid: true,
    });

    // Maça 10 dakika var (eşik 15); telefona gitmeyen tür, kapalı tür ve bir duyuru.
    const fixtureId = await addFixture(db, A.id, B.id, 10);
    await message("training", "t1");
    await message("trade", "k1");
    await message("announcement", "d1");

    const first = await runPushJobs(db, sender, new Date());
    expect(first).toEqual({ sent: 2, skipped: 1, removedDevices: 1 });
    expect(sent.map((s) => s.payload.tag)).toEqual([
      `match:${fixtureId}`,
      expect.stringMatching(/^inbox:/),
    ]);
    expect(sent[0]!.payload).toMatchObject({ path: `/matches/${fixtureId}` });
    expect(sent[0]!.payload.title).toMatch(/^Maçın \d+ dakika sonra başlıyor$/);
    expect(sent[1]!.payload).toMatchObject({ title: "d1", path: "/inbox" });
    expect(await db.select().from(pushSubscriptions)).toHaveLength(1);

    // İkinci çalışma aynı şeyleri göndermez.
    expect(await runPushJobs(db, sender, new Date())).toEqual({
      sent: 0,
      skipped: 0,
      removedDevices: 0,
    });

    // Saatlik sınır: 4'ün 2'si kullanıldı; üç yeni mesajdan biri kalır.
    await message("outbid", "o1");
    await message("outbid", "o2");
    await message("outbid", "o3");
    expect(await runPushJobs(db, sender, new Date())).toMatchObject({ sent: 2, skipped: 1 });

    // Gece: yalnızca maç.
    const hour = localDayHour(new Date(), "Europe/Istanbul").hour;
    await set("push.quietHours", { start: hour, end: (hour + 1) % 24 });
    await set("push.maxPerHour", 60);
    await message("announcement", "d2");
    const nightFixture = await addFixture(db, B.id, A.id, 5, "scheduled", 2);
    const night = await runPushJobs(db, sender, new Date());
    expect(night).toMatchObject({ sent: 1, skipped: 1 });
    expect(sent.at(-1)!.payload.tag).toBe(`match:${nightFixture}`);

    // Cihazı silince bildirim gitmez.
    const removed = await call("POST", "/me/push/devices/remove", { endpoint: DEVICE_A });
    expect(PushSettingsSchema.parse(removed.json()).devices).toBe(0);
    await message("announcement", "d3");
    expect(await runPushJobs(db, sender, new Date())).toEqual({
      sent: 0,
      skipped: 0,
      removedDevices: 0,
    });
    expect((await db.select().from(pushLog)).every((r) => r.userId === userA)).toBe(true);
  });

  it("anahtarlar yoksa bildirim kapalı: cihaz kaydedilmez, iş bir şey yapmaz", async () => {
    const closed = await buildApp({ db, config: testConfig, push: null });
    try {
      const cookie = await login(closed, B.email);
      const res = await closed.inject({ method: "GET", url: "/api/me/push", headers: { cookie } });
      expect(PushSettingsSchema.parse(res.json())).toMatchObject({
        enabled: false,
        publicKey: null,
      });
      const add = await closed.inject({
        method: "POST",
        url: "/api/me/push/devices",
        headers: { cookie },
        payload: { endpoint: DEVICE_A, keys },
      });
      expect(add.statusCode).toBe(503);
    } finally {
      await closed.close();
    }
    expect(await runPushJobs(db, null, new Date())).toEqual({
      sent: 0,
      skipped: 0,
      removedDevices: 0,
    });
  });
});

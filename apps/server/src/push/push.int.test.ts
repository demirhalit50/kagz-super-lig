import {
  DEFAULT_PUSH_PREFERENCES,
  LEAGUE_VOICE_ROOM_ID,
  PushSettingsSchema,
  matchVoiceRoomId,
  type PushPayload,
} from "@kagz/shared";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  auctionLots,
  auctions,
  clubs,
  fixtures,
  inboxMessages,
  players,
  pushLog,
  pushSubscriptions,
  settings,
  tournamentEntries,
  tournaments,
  users,
  voiceNotices,
} from "../db/schema";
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

  it("cihaz kaydı, tercih; maç ve mesaj bildirimi; saatlik sınır; gece ertelenir; geçersiz cihaz silinir", async () => {
    const empty = PushSettingsSchema.parse((await call("GET", "/me/push")).json());
    expect(empty).toMatchObject({ enabled: true, publicKey: "BTestPublicKey", devices: 0 });
    // Bütün türler (yeniler de) varsayılan açık.
    expect(empty.preferences).toEqual(DEFAULT_PUSH_PREFERENCES);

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

    const off = await call("PUT", "/me/push", { trade: false, voice: false });
    expect(PushSettingsSchema.parse(off.json()).preferences).toMatchObject({
      trade: false,
      voice: false,
      outbid: true,
      training: true,
    });
    await call("PUT", "/me/push", { voice: true });

    // Maça 10 dakika var (eşik 15); antrenman raporu (mesaj kutusundaki her tür telefona gider),
    // kapalı tür ve bir duyuru.
    const fixtureId = await addFixture(db, A.id, B.id, 10);
    await message("training", "t1");
    await message("trade", "k1");
    await message("announcement", "d1");

    const first = await runPushJobs(db, sender, new Date());
    expect(first).toEqual({ sent: 3, skipped: 1, removedDevices: 1 });
    expect(sent.map((s) => s.payload.tag)).toEqual([
      `match:${fixtureId}`,
      expect.stringMatching(/^inbox:/),
      expect.stringMatching(/^inbox:/),
    ]);
    expect(sent[0]!.payload).toMatchObject({ path: `/matches/${fixtureId}` });
    expect(sent[0]!.payload.title).toMatch(/^Maçın \d+ dakika sonra başlıyor$/);
    expect(sent[1]!.payload).toMatchObject({ title: "t1", path: "/inbox" });
    expect(sent[2]!.payload).toMatchObject({ title: "d1", path: "/inbox" });
    expect(await db.select().from(pushSubscriptions)).toHaveLength(1);

    // İkinci çalışma aynı şeyleri göndermez.
    expect(await runPushJobs(db, sender, new Date())).toEqual({
      sent: 0,
      skipped: 0,
      removedDevices: 0,
    });

    // Saatlik sınır: 4'ün 3'ü kullanıldı; üç yeni mesajdan ikisi kalır.
    await message("outbid", "o1");
    await message("outbid", "o2");
    await message("outbid", "o3");
    expect(await runPushJobs(db, sender, new Date())).toMatchObject({ sent: 1, skipped: 2 });

    // Gece (sessiz saat şu anki saat): yalnızca maç gider, duyuru bekler.
    const now = new Date();
    const hour = localDayHour(now, "Europe/Istanbul").hour;
    await set("push.quietHours", { start: hour, end: (hour + 1) % 24 });
    await set("push.maxPerHour", 60);
    await message("announcement", "d2");
    const nightFixture = await addFixture(db, B.id, A.id, 5, "scheduled", 2);
    const night = await runPushJobs(db, sender, now);
    expect(night).toMatchObject({ sent: 1, skipped: 0 });
    expect(sent.at(-1)!.payload.tag).toBe(`match:${nightFixture}`);
    // Sessiz saat bitince (61 dk sonra; mesaj 30 dakikadan eski) gece düşen duyuru gider.
    const morning = await runPushJobs(db, sender, new Date(now.getTime() + 61 * 60_000));
    expect(morning).toMatchObject({ sent: 1, skipped: 0 });
    expect(sent.at(-1)!.payload).toMatchObject({ title: "d2" });
    await db.update(fixtures).set({ status: "cancelled" }).where(eq(fixtures.id, nightFixture));
    await set("push.quietHours", { start: 0, end: 0 });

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

  it("boş ses odasına giren: herkese (giren hariç) bildirim; bayatı, kapalısı ve gece gitmez", async () => {
    expect((await call("POST", "/me/push/devices", { endpoint: DEVICE_A, keys })).statusCode).toBe(
      200,
    );
    const [b] = await db
      .select({ id: users.id, name: users.displayName })
      .from(users)
      .where(eq(users.email, B.email));
    const notice = (roomId: string, userId: string, minutesAgo: number) =>
      db
        .insert(voiceNotices)
        .values({ roomId, userId, createdAt: new Date(Date.now() - minutesAgo * 60_000) })
        .returning({ id: voiceNotices.id });
    const clubName = async (id: string) =>
      (await db.select({ name: clubs.name }).from(clubs).where(eq(clubs.id, id)))[0]!.name;
    // Önceki testte cihazsızken düşen mesajlar bu testi karıştırmasın.
    await db.delete(inboxMessages);
    const before = sent.length;

    const [league] = await notice(LEAGUE_VOICE_ROOM_ID, b!.id, 1);
    await notice(LEAGUE_VOICE_ROOM_ID, userA, 1); // A'nın kendi girişi A'ya gitmez.
    await notice(LEAGUE_VOICE_ROOM_ID, b!.id, 6); // Bayat: 5 dakikadan eski.
    const fixtureId = await addFixture(db, A.id, B.id, 60, "scheduled", 3);
    const [match] = await notice(matchVoiceRoomId(fixtureId), b!.id, 2);
    expect(await runPushJobs(db, sender, new Date())).toMatchObject({ sent: 2, skipped: 0 });
    expect(sent.slice(before).map((s) => s.payload)).toEqual([
      {
        title: `${b!.name} ses odasında`,
        body: `${await clubName(A.id)} – ${await clubName(B.id)} maç odası`,
        path: `/matches/${fixtureId}`,
        tag: `voice:${match!.id}`,
      },
      {
        title: `${b!.name} ses odasında`,
        body: "Lig ses odası",
        path: "/voice",
        tag: `voice:${league!.id}`,
      },
    ]);

    // Tür kapalıysa gitmez.
    await call("PUT", "/me/push", { voice: false });
    await notice(LEAGUE_VOICE_ROOM_ID, b!.id, 0);
    expect(await runPushJobs(db, sender, new Date())).toMatchObject({ sent: 0, skipped: 1 });
    await call("PUT", "/me/push", { voice: true });

    // Gece: ses odası bildirimi gitmez, sabaha da kalmaz (bayatlar).
    const now = new Date();
    const hour = localDayHour(now, "Europe/Istanbul").hour;
    await set("push.quietHours", { start: hour, end: (hour + 1) % 24 });
    await notice(LEAGUE_VOICE_ROOM_ID, b!.id, 0);
    expect(await runPushJobs(db, sender, now)).toMatchObject({ sent: 0, skipped: 0 });
    expect(await runPushJobs(db, sender, new Date(now.getTime() + 61 * 60_000))).toMatchObject({
      sent: 0,
      skipped: 0,
    });
    await set("push.quietHours", { start: 0, end: 0 });
  });

  it("Salı Turnuvası: kayıt kapanmadan önce katılmamış menajere bir kez; katılana ve erkene gitmez", async () => {
    expect((await call("POST", "/me/push/devices", { endpoint: DEVICE_A, keys })).statusCode).toBe(
      200,
    );
    const now = new Date();
    const at = (min: number) => new Date(now.getTime() + min * 60_000);
    // Başlama anı benzersizdir: kapanış aynı olsa da başlangıçlar ayrı.
    const open = (closesIn: number, startsAfter = 60) =>
      db
        .insert(tournaments)
        .values({
          season: 1,
          seed: "tohum",
          seedHash: "ozet",
          status: "open",
          entryClosesAt: at(closesIn),
          startsAt: at(closesIn + startsAfter),
        })
        .returning({ id: tournaments.id });
    const mine = (id: string) =>
      sent.filter((s) => s.payload.tag === `tournament:${id}`).map((s) => s.payload);

    const [early] = await open(120); // Kapanmasına 2 saat var: henüz erken.
    const [soon] = await open(30);
    const [joined] = await open(30, 61);
    await db.insert(tournamentEntries).values({ tournamentId: joined!.id, clubId: A.id });
    await runPushJobs(db, sender, now);
    await runPushJobs(db, sender, now); // İkinci çalışma aynı bildirimi yinelemez.
    expect(mine(early!.id)).toEqual([]);
    expect(mine(joined!.id)).toEqual([]);
    expect(mine(soon!.id)).toEqual([
      {
        title: "Salı Turnuvası",
        body: "Kayıt 30 dakika sonra kapanıyor. Katılmak için dokun.",
        path: "/tournament",
        tag: `tournament:${soon!.id}`,
      },
    ]);
    await db.delete(tournaments);
  });

  it("transfer dalgası bitiyor: bitişe 10 dakika kala herkese bir kez; uzatma yinelemez, oyuncusu kalmayan ve gece gitmez", async () => {
    expect((await call("POST", "/me/push/devices", { endpoint: DEVICE_A, keys })).statusCode).toBe(
      200,
    );
    // Saatlik sınıra önceki testlerin bildirimleri karışmasın: bir ay sonrası.
    const now = new Date(Date.now() + 30 * 24 * 3_600_000);
    const at = (min: number) => new Date(now.getTime() + min * 60_000);
    const HOUR = 60;
    const pool = await db.select({ id: players.id }).from(players).limit(8);
    let next = 0;
    // Dalga 12 saat, dönem 72 saat (6 dalga; varsayılan ayarlar).
    const window = async (endsIn: number, wave: number) => {
      const startsAt = at(endsIn - wave * 12 * HOUR);
      const [auction] = await db
        .insert(auctions)
        .values({
          season: 1,
          kind: "winter",
          startsAt,
          endsAt: at(endsIn + (6 - wave) * 12 * HOUR),
          status: "open",
        })
        .returning({ id: auctions.id });
      return { id: auction!.id, opensAt: at(endsIn - 12 * HOUR) };
    };
    const lot = (
      w: { id: string; opensAt: Date },
      endsIn: number,
      status: "open" | "sold" = "open",
    ) =>
      db.insert(auctionLots).values({
        auctionId: w.id,
        playerId: pool[next++]!.id,
        origin: "league",
        basePrice: 500_000,
        salary: 100_000,
        contractSeasons: 1,
        opensAt: w.opensAt,
        endsAt: at(endsIn),
        status,
      });
    const mine = (id: string) =>
      sent.filter((s) => s.payload.tag?.startsWith(`waveEnding:${id}:`)).map((s) => s.payload);

    const third = await window(8, 3); // 3. dalga 8 dakika sonra bitiyor.
    await lot(third, 8);
    await lot(third, 8);
    await lot(third, 8, "sold");
    const fourth = { id: third.id, opensAt: at(8) }; // Henüz açılmamış dalga.
    await lot(fourth, 8 + 12 * HOUR);
    const last = await window(5, 6);
    await lot(last, 5);
    const early = await window(30, 2); // Bitmesine yarım saat var: henüz erken.
    await lot(early, 30);
    const soldOut = await window(5, 4); // Oyuncusu kalmamış dalga.
    await lot(soldOut, 5, "sold");

    // Gece sessiz saatte gitmez (ertelenmez de: sabaha dalga bitmiş olur).
    const hour = localDayHour(now, "Europe/Istanbul").hour;
    await set("push.quietHours", { start: hour, end: (hour + 1) % 24 });
    await runPushJobs(db, sender, now);
    expect(mine(third.id)).toEqual([]);
    await set("push.quietHours", { start: 0, end: 0 });

    await runPushJobs(db, sender, now);
    await runPushJobs(db, sender, now); // İkinci çalışma aynı bildirimi yinelemez.
    expect(mine(third.id)).toEqual([
      {
        title: "Transfer: 3. dalga bitiyor",
        body: "2 oyuncunun açık artırması 8 dakika sonra bitiyor. Önde olsan da son dakikada geçilebilirsin.",
        path: "/auction",
        tag: `waveEnding:${third.id}:3`,
      },
    ]);
    expect(mine(last.id).map((p) => [p.title, p.tag])).toEqual([
      ["Transfer: son dalga bitiyor", `waveEnding:${last.id}:6`],
    ]);
    expect(mine(early.id)).toEqual([]);
    expect(mine(soldOut.id)).toEqual([]);

    // Son dakika teklifi bitişi uzatır: aynı dalga için ikinci bildirim gitmez.
    await db
      .update(auctionLots)
      .set({ endsAt: at(15) })
      .where(and(eq(auctionLots.auctionId, third.id), eq(auctionLots.opensAt, third.opensAt)));
    await runPushJobs(db, sender, at(9));
    expect(mine(third.id)).toHaveLength(1);

    await db.delete(auctions);
  });
});

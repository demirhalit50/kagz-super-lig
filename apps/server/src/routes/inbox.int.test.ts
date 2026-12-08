import { InboxSchema, InboxUnreadSchema } from "@kagz/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { emailOutbox, emailPreferences, inboxMessages, users } from "../db/schema";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { login, seedTestLeague, testConfig, type TestClub } from "../test/league";

const HOUR = 3_600_000;

/** Mesaj kutusu (GAME_DESIGN › Teknik notlar › Mesaj kutusu). */
describe.runIf(HAS_TEST_DB)("mesaj kutusu (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let cookieA: string;
  let cookieB: string;
  const clock = Date.now();

  const call = (method: "GET" | "POST", url: string, cookie: string, payload?: object) =>
    app.inject({
      method,
      url: `/api${url}`,
      headers: { cookie },
      ...(payload ? { payload } : {}),
    });

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    app = await buildApp({ db, config: testConfig, now: () => new Date(clock) });
    cookieA = await login(app, A.email);
    cookieB = await login(app, B.email);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("dostluk teklifi karşı tarafın kutusuna düşer; okundu işaretlenir; e-posta kapalıyken de", async () => {
    const [userB] = await db.select({ id: users.id }).from(users).where(eq(users.email, B.email));
    // B dostluk e-postalarını kapattı: mesaj kutusu yine dolar.
    await db.insert(emailPreferences).values({ userId: userB!.id, friendly: false });

    const empty = InboxSchema.parse((await call("GET", "/me/inbox", cookieB)).json());
    expect(empty).toEqual({ messages: [], unread: 0 });

    const res = await call("POST", `/clubs/${A.id}/friendlies`, cookieA, {
      opponentClubId: B.id,
      scheduledAt: new Date(clock + 6 * HOUR).toISOString(),
    });
    expect(res.statusCode).toBe(200);
    const friendlyId = (res.json() as { id: string }).id;

    const inbox = InboxSchema.parse((await call("GET", "/me/inbox", cookieB)).json());
    expect(inbox.unread).toBe(1);
    expect(inbox.messages[0]).toMatchObject({
      topic: "friendly",
      read: false,
      path: "/friendlies",
    });
    expect(inbox.messages[0]!.title).toContain("dostluk maçı teklif etti");
    // Gönderenin kutusu boş; başkasının kutusu görünmez.
    expect(InboxSchema.parse((await call("GET", "/me/inbox", cookieA)).json()).unread).toBe(0);
    // E-posta kuyruğuna da yazıldı (gönderirken tercihe göre düşer).
    const queued = await db.select().from(emailOutbox).where(eq(emailOutbox.userId, userB!.id));
    expect(queued.map((q) => q.topic)).toEqual(["friendly"]);

    // Kabul: gönderene mesaj.
    expect(
      (await call("POST", `/clubs/${B.id}/friendlies/${friendlyId}/accept`, cookieB)).statusCode,
    ).toBe(200);
    const unreadA = InboxUnreadSchema.parse(
      (await call("GET", "/me/inbox/unread", cookieA)).json(),
    );
    expect(unreadA.unread).toBe(1);

    // Tek mesaj okundu, sonra hepsi.
    const read = InboxSchema.parse(
      (await call("POST", "/me/inbox/read", cookieB, { ids: [inbox.messages[0]!.id] })).json(),
    );
    expect(read).toMatchObject({ unread: 0, messages: [{ read: true }] });
    InboxSchema.parse((await call("POST", "/me/inbox/read", cookieA, {})).json());
    expect(
      InboxUnreadSchema.parse((await call("GET", "/me/inbox/unread", cookieA)).json()),
    ).toEqual({ unread: 0 });
    // Başkasının mesajı okundu yapılamaz (yalnızca kendi kutusu).
    const [own] = await db.select().from(inboxMessages).where(eq(inboxMessages.userId, userB!.id));
    expect(own!.readAt).not.toBeNull();

    // Silme: başkasının mesajı silinmez; seçilen ya da okunmuşların hepsi silinir.
    const bId = String(own!.id);
    InboxSchema.parse((await call("POST", "/me/inbox/delete", cookieA, { ids: [bId] })).json());
    expect(await db.select().from(inboxMessages).where(eq(inboxMessages.id, own!.id))).toHaveLength(
      1,
    );
    expect((await call("POST", "/me/inbox/delete", cookieB, {})).statusCode).toBe(400);
    const left = InboxSchema.parse(
      (await call("POST", "/me/inbox/delete", cookieB, { read: true })).json(),
    );
    expect(left.messages.filter((m) => m.read)).toEqual([]);
    expect(await db.select().from(inboxMessages).where(eq(inboxMessages.id, own!.id))).toHaveLength(
      0,
    );
  });
});

import {
  AdminTrollsSchema,
  NewsPageSchema,
  PlaceTrollResultSchema,
  TrollEffectsSchema,
  TrollShopSchema,
  type PlaceTrollBody,
} from "@kagz/shared";
import { desc, eq, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { hashPassword } from "../auth/password";
import type { Db } from "../db/client";
import { auditLog, clubs, news, players, users } from "../db/schema";
import { walletTransactions } from "../db/schema-social";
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
/** A trol yapar; B trol yer; C ayna alır; D menajersiz (bot) kulüp. */
let A: TestClub;
let B: TestClub;
let C: TestClub;
let D: TestClub;
let aUserId: string;
let clock = new Date();
const cookies: Record<"A" | "B" | "C" | "guest" | "admin", string> = {
  A: "",
  B: "",
  C: "",
  guest: "",
  admin: "",
};
const GUEST = "misafir-trol@test.local";
const HOUR = 3_600_000;

describe.runIf(HAS_TEST_DB)("kara market: trol (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C, D] = (await seedTestLeague(db, 4)) as [TestClub, TestClub, TestClub, TestClub];
    await db.insert(users).values({
      email: GUEST,
      passwordHash: await hashPassword(TEST_PASSWORD),
      displayName: "Misafir",
      role: "guest",
    });
    const admin = await addAdmin(db);
    app = await buildApp({ db, config: testConfig, now: () => clock });
    for (const [k, email] of [
      ["A", A.email],
      ["B", B.email],
      ["C", C.email],
      ["guest", GUEST],
      ["admin", admin],
    ] as const) {
      cookies[k] = await login(app, email);
    }
    await db.update(clubs).set({ ownerUserId: null }).where(eq(clubs.id, D.id));
    const [a] = await db.select({ id: users.id }).from(users).where(eq(users.email, A.email));
    aUserId = a!.id;
    const [c] = await db.select({ id: users.id }).from(users).where(eq(users.email, C.email));
    // A'ya bol jeton, C'ye ayna parası (başlangıç jetonu ayrıca yazılır).
    await db.insert(walletTransactions).values([
      { userId: aUserId, kind: "matchWin", amount: 10_000, dedupeKey: "test:bonus:A", at: clock },
      { userId: c!.id, kind: "matchWin", amount: 1000, dedupeKey: "test:bonus:C", at: clock },
    ]);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const call = (who: keyof typeof cookies, method: "GET" | "POST", url: string, payload?: object) =>
    app.inject({ method, url: `/api${url}`, headers: { cookie: cookies[who] }, payload });
  const troll = (who: keyof typeof cookies, body: Partial<PlaceTrollBody>) =>
    call(who, "POST", "/market/trolls", { hours: 24, anonymous: false, ...body });
  const shop = async (who: keyof typeof cookies) =>
    TrollShopSchema.parse((await call(who, "GET", "/market/trolls")).json());
  const codeOf = (res: { json: () => { error: { code: string } } }) => res.json().error.code;
  const newsItems = async () =>
    NewsPageSchema.parse((await call("B", "GET", "/news")).json()).items;

  it("misafir trol ve savunma yapamaz; hatalı istekler", async () => {
    let res = await troll("guest", { kind: "pinkKit", targetClubId: B.id });
    expect([res.statusCode, codeOf(res)]).toEqual([403, "club_required"]);
    res = await call("guest", "POST", "/market/defenses/mirror");
    expect([res.statusCode, codeOf(res)]).toEqual([403, "club_required"]);

    res = await troll("A", { kind: "pinkKit", targetClubId: A.id });
    expect([res.statusCode, codeOf(res)]).toEqual([400, "own_club"]);
    res = await troll("A", { kind: "managerNickname", targetClubId: B.id, text: " " });
    expect([res.statusCode, codeOf(res)]).toEqual([400, "invalid_troll"]);
    res = await troll("A", { kind: "managerNickname", targetClubId: B.id, text: "siktir" });
    expect([res.statusCode, codeOf(res)]).toEqual([400, "invalid_troll"]);
    res = await troll("A", {
      kind: "playerNickname",
      targetClubId: B.id,
      text: "Kaz",
      playerId: C.first[0],
    });
    expect([res.statusCode, codeOf(res)]).toEqual([400, "invalid_troll"]);
    res = await troll("A", {
      kind: "pinkKit",
      targetClubId: "00000000-0000-4000-8000-000000000000",
    });
    expect([res.statusCode, codeOf(res)]).toEqual([404, "not_found"]);
    res = await troll("A", { kind: "managerNickname", targetClubId: D.id, text: "Hoca" });
    expect([res.statusCode, codeOf(res)]).toEqual([409, "no_manager"]);
    // B'nin 1000 jetonu var; anonim yalan haber 1600.
    res = await troll("B", {
      kind: "fakeNews",
      targetClubId: C.id,
      templateId: "resign",
      anonymous: true,
    });
    expect(res.statusCode).toBe(409);
    expect(codeOf(res)).toBe("insufficient_balance");
  });

  it("trol: jeton düşer; sürerken yazar gizli; aynı türden ikinci trol 409", async () => {
    const res = await troll("A", { kind: "managerNickname", targetClubId: B.id, text: "Uykucu" });
    expect(res.statusCode).toBe(200);
    const { troll: t, reflected } = PlaceTrollResultSchema.parse(res.json());
    expect(reflected).toBe(false);
    expect(t).toMatchObject({ targetClubId: B.id, text: "Uykucu", mine: true, status: "active" });
    expect(t.author?.userId).toBe(aUserId);
    expect((await shop("A")).balance).toBe(11_000 - 300);

    const received = (await shop("B")).received;
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ mine: false, author: null });
    // Yazar hiçbir yanıtta yok (ham JSON'da da).
    const effects = await call("C", "GET", "/trolls/active");
    expect(TrollEffectsSchema.parse(effects.json())).toHaveLength(1);
    expect(effects.body).not.toContain(aUserId);
    expect((await call("B", "GET", "/market/trolls")).body).not.toContain(aUserId);
    // Trol yenen menajerin mesaj kutusuna (oradan telefona) yazılır; yapanın adı yok.
    const inbox = await call("B", "GET", "/me/inbox");
    const note = inbox.json().messages.find((m: { topic: string }) => m.topic === "trolled");
    expect(note).toMatchObject({
      title: "Kulübüne trol yapıldı",
      body: "Menajere lakap: “Uykucu”",
      path: "/club",
    });
    expect(inbox.body).not.toContain(aUserId);

    const again = await troll("C", { kind: "managerNickname", targetClubId: B.id, text: "Başka" });
    expect([again.statusCode, codeOf(again)]).toEqual([409, "troll_active"]);
  });

  it("kalkan yok (kaldırıldı): satılmaz, mağazada görünmez", async () => {
    const res = await call("B", "POST", "/market/defenses/shield");
    expect(res.statusCode).toBe(400);
    const b = await shop("B");
    expect(b.defenses).toEqual({ mirrorUntil: null });
    expect(b.rules).not.toHaveProperty("shieldPrice");
  });

  it("ayna: trol yapana döner, en iyi oyuncusuna gider, yazar açıklanır, ayna tükenir", async () => {
    expect((await call("C", "POST", "/market/defenses/mirror")).statusCode).toBe(200);
    const twice = await call("C", "POST", "/market/defenses/mirror");
    expect([twice.statusCode, codeOf(twice)]).toEqual([409, "defense_active"]);
    const res = await troll("A", {
      kind: "playerNickname",
      targetClubId: C.id,
      text: "Kütük",
      playerId: C.first[9],
      anonymous: true,
    });
    expect(res.statusCode).toBe(200);
    const { troll: t, reflected } = PlaceTrollResultSchema.parse(res.json());
    expect(reflected).toBe(true);
    const [best] = await db
      .select({ id: players.id })
      .from(players)
      .where(eq(players.clubId, A.id))
      .orderBy(desc(players.currentAbility), players.id)
      .limit(1);
    expect(t).toMatchObject({ targetClubId: A.id, playerId: best!.id, reflected: true });

    const a = await shop("A");
    expect(a.received[0]).toMatchObject({ reflected: true, author: { userId: aUserId } });
    expect((await shop("C")).defenses.mirrorUntil).toBeNull();
    // Anonim ve iki kat: 300 × 2.
    expect(a.balance).toBe(11_000 - 300 - 600);
  });

  let fakeNewsId: string;

  it("yalan haber: akışta gerçek gibi; açıklanınca damga (anonimse adsız)", async () => {
    const res = await troll("A", {
      kind: "fakeNews",
      targetClubId: D.id,
      templateId: "crisis",
      extra: "Kaynaklar emin.",
      anonymous: true,
    });
    expect(res.statusCode).toBe(200);
    const [club] = await db.select({ name: clubs.name }).from(clubs).where(eq(clubs.id, D.id));
    const title = `${club!.name} soyunma odasında kriz`;
    let item = (await newsItems()).find((n) => n.title === title);
    expect(item).toMatchObject({ body: "Kaynaklar emin.", clubIds: [D.id], kind: "headline" });
    expect(item).not.toHaveProperty("fake");
    fakeNewsId = item!.id;

    // Admin yazarı görür (anonim olsa da).
    const list = AdminTrollsSchema.parse((await call("admin", "GET", "/admin/trolls")).json());
    expect(list.find((t) => t.kind === "fakeNews")!.author.userId).toBe(aUserId);
    expect((await call("A", "GET", "/admin/trolls")).statusCode).toBe(403);

    clock = new Date(clock.getTime() + 25 * HOUR);
    item = (await newsItems()).find((n) => n.id === fakeNewsId);
    expect(item!.fake).toEqual({ authorName: null });
    const sent = (await shop("A")).sent.find((t) => t.kind === "fakeNews")!;
    expect(sent.status).toBe("expired");
    // Süresi biten anonim olmayan trolün yazarı açıklanır.
    const nick = (await shop("B")).received.find((t) => t.kind === "managerNickname")!;
    expect(nick).toMatchObject({ status: "expired", author: { userId: aUserId } });
  });

  it("admin trolü kaldırır: yalan haber silinir, işlem kaydına düşer", async () => {
    const res = await troll("A", { kind: "fakeNews", targetClubId: D.id, templateId: "diet" });
    const { troll: t } = PlaceTrollResultSchema.parse(res.json());
    const before = (await newsItems()).length;

    const url = `/admin/trolls/${t.id}/remove`;
    expect((await call("B", "POST", url, { reason: "Fazla ileri gitti" })).statusCode).toBe(403);
    expect((await call("admin", "POST", url, { reason: "Fazla ileri gitti" })).statusCode).toBe(
      200,
    );
    expect((await newsItems()).length).toBe(before - 1);
    expect((await call("admin", "POST", url, { reason: "Fazla ileri gitti" })).statusCode).toBe(
      404,
    );
    expect((await shop("A")).sent.find((x) => x.id === t.id)!.status).toBe("removed");

    const [log] = await db.select().from(auditLog).where(eq(auditLog.action, "troll.remove"));
    expect(log).toMatchObject({
      target: t.id,
      before: { kind: "fakeNews", authorId: aUserId },
      after: { removed: true, newsDeleted: true, reason: "Fazla ileri gitti" },
    });
    // Önceki (açıklanmış) yalan haber yerinde.
    const left = await db
      .select({ id: news.id })
      .from(news)
      .where(inArray(news.id, [fakeNewsId]));
    expect(left).toHaveLength(1);
  });
});

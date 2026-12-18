import { MatchDecorSchema, StadiumDecorStatusSchema } from "@kagz/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { auditLog, clubs, facilities, users } from "../db/schema";
import { walletTransactions } from "../db/schema-social";
import { fakeJpeg, fakePng } from "../test/decor-images";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import {
  addAdmin,
  addFixture,
  login,
  seedTestLeague,
  testConfig,
  type TestClub,
} from "../test/league";
import { freezeMatchDecor } from "./stadium-decor";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let B: TestClub;
let C: TestClub;
const cookies: Record<"A" | "B" | "admin", string> = { A: "", B: "", admin: "" };

describe.runIf(HAS_TEST_DB)("stadyum süsleri (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
    const admin = await addAdmin(db);
    app = await buildApp({ db, config: testConfig });
    cookies.A = await login(app, A.email);
    cookies.B = await login(app, B.email);
    cookies.admin = await login(app, admin);
    // A'ya bol jeton: süs eşyaları alınabilsin.
    const [a] = await db.select({ id: users.id }).from(users).where(eq(users.email, A.email));
    await db.insert(walletTransactions).values({
      userId: a!.id,
      kind: "payout",
      amount: 50000,
      dedupeKey: "test:decor:grant",
    });
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const call = (
    who: keyof typeof cookies,
    method: "GET" | "POST" | "PUT",
    url: string,
    payload?: object,
  ) => app.inject({ method, url: `/api${url}`, headers: { cookie: cookies[who] }, payload });
  const codeOf = (res: { json: () => { error: { code: string } } }) => res.json().error.code;
  const save = (who: keyof typeof cookies, decor: object) =>
    call(who, "PUT", "/clubs/mine/stadium-decor", { decor });
  const setStadium = async (clubId: string, level: number) => {
    await db.delete(facilities).where(eq(facilities.clubId, clubId));
    await db.insert(facilities).values({ clubId, type: "stadium", level });
  };

  it("seviye 1: kale arkası ve 1 pano açık, temel pankart bedava, kurallar ve fiyatlar", async () => {
    const res = await call("A", "GET", "/clubs/mine/stadium-decor");
    expect(res.statusCode).toBe(200);
    const status = StadiumDecorStatusSchema.parse(res.json());
    expect(status).toMatchObject({
      level: 1,
      rights: { banners: 1, boards: 1, leds: 0, shows: 0 },
      decor: {},
      closed: [],
      owned: ["decor-banner-basic"],
      customBannerUrl: null,
      rules: {
        bannerMaxLength: 40,
        boardMaxLength: 36,
        prices: { common: 500, select: 1000, rare: 2000, legendary: 6000, epic: 15000 },
      },
    });
  });

  it("kaydetme: hak, sahiplik, tür ve uzunluk denetlenir; küfür filtresi yok", async () => {
    let res = await save("A", {
      endBanner1: { itemId: "decor-banner-basic", text: "  Hakem nerede  " },
      board1: { itemId: null, text: "x".repeat(36) },
    });
    expect(res.statusCode).toBe(200);
    expect(StadiumDecorStatusSchema.parse(res.json()).decor.endBanner1).toEqual({
      itemId: "decor-banner-basic",
      text: "Hakem nerede",
    });
    res = await save("A", { sideNorth: { itemId: "decor-banner-basic", text: "a" } });
    expect([res.statusCode, codeOf(res)]).toEqual([409, "place_locked"]);
    res = await save("A", { endBanner1: { itemId: "decor-banner-flag", text: null } });
    expect([res.statusCode, codeOf(res)]).toEqual([409, "not_owned"]);
    res = await save("A", { board1: { itemId: "decor-led-red", text: null } });
    expect([res.statusCode, codeOf(res)]).toEqual([400, "wrong_kind"]);
    res = await save("A", { board1: { itemId: null, text: "x".repeat(37) } });
    expect([res.statusCode, codeOf(res)]).toEqual([400, "text_too_long"]);
  });

  it("satın alma: süs eşyası jetonla alınır, temel pankart satılmaz", async () => {
    let res = await call("A", "POST", "/market/cosmetics/decor-show-fireworks/buy");
    expect(res.statusCode).toBe(200);
    res = await call("A", "POST", "/market/cosmetics/decor-banner-custom/buy");
    expect(res.statusCode).toBe(200);
    res = await call("A", "POST", "/market/cosmetics/decor-banner-basic/buy");
    expect([res.statusCode, codeOf(res)]).toEqual([409, "already_owned"]);
    const status = StadiumDecorStatusSchema.parse(
      (await call("A", "GET", "/clubs/mine/stadium-decor")).json(),
    );
    expect(status.owned).toEqual(
      expect.arrayContaining(["decor-show-fireworks", "decor-banner-custom"]),
    );
    expect(status.balance).toBe(1000 + 50000 - 15000 - 6000);
  });

  it("özel pankart görseli: 1024×256 PNG ya da JPEG yüklenir, yanlış ölçü reddedilir", async () => {
    let res = await call("A", "PUT", "/clubs/mine/stadium-decor/image", {
      mime: "image/png",
      base64: fakePng(512, 512).toString("base64"),
    });
    expect([res.statusCode, codeOf(res)]).toEqual([400, "bad_decor_image"]);
    res = await call("B", "PUT", "/clubs/mine/stadium-decor/image", {
      mime: "image/png",
      base64: fakePng(1024, 256).toString("base64"),
    });
    expect([res.statusCode, codeOf(res)]).toEqual([409, "not_owned"]);
    res = await call("A", "PUT", "/clubs/mine/stadium-decor/image", {
      mime: "image/jpeg",
      base64: fakeJpeg(1024, 256).toString("base64"),
    });
    expect(res.statusCode).toBe(200);
    const url = StadiumDecorStatusSchema.parse(res.json()).customBannerUrl!;
    expect(url).toBe(`/api/clubs/${A.id}/stadium-banner?v=1`);
    const img = await app.inject({ method: "GET", url });
    expect(img.statusCode).toBe(200);
    expect(img.headers["content-type"]).toBe("image/jpeg");
  });

  it("seviye 5: her yer açık; seviye düşünce süs silinmez, kapanır ve maça kopyalanmaz", async () => {
    await setStadium(A.id, 5);
    let res = await save("A", {
      endBanner1: { itemId: "decor-banner-custom", text: "Hakem nerede" },
      endBanner2: { itemId: "decor-banner-basic", text: "İkinci" },
      board1: { itemId: null, text: "Pano" },
      led2: { itemId: null, text: "Kayan yazı" },
      show1: { itemId: "decor-show-fireworks", text: "yok sayılır" },
    });
    expect(res.statusCode).toBe(200);
    expect(StadiumDecorStatusSchema.parse(res.json()).decor.show1).toEqual({
      itemId: "decor-show-fireworks",
      text: null,
    });

    await setStadium(A.id, 3);
    const status = StadiumDecorStatusSchema.parse(
      (await call("A", "GET", "/clubs/mine/stadium-decor")).json(),
    );
    expect(status.closed).toEqual(["endBanner2", "led2"]);
    // Kapalı yerin süsü olduğu gibi gönderilirse kalır.
    res = await save("A", { ...status.decor, board1: { itemId: null, text: "Yeni pano" } });
    expect(res.statusCode).toBe(200);

    // Ev sahibi A (seviye 3), deplasman B (süssüz), C bot değil ama süssüz.
    const fixtureId = await addFixture(db, A.id, B.id, 60, "scheduled", 1);
    await freezeMatchDecor(db, { id: fixtureId, homeClubId: A.id, awayClubId: B.id });
    const decor = MatchDecorSchema.parse(
      (await call("B", "GET", `/matches/${fixtureId}/decor`)).json(),
    );
    expect(decor.away).toBeNull();
    expect(Object.keys(decor.home!.decor).sort()).toEqual(["board1", "endBanner1", "show1"]);
    expect(decor.home!.customBannerUrl).toBe(`/api/clubs/${A.id}/stadium-banner?v=1`);

    // Deplasmanda yalnızca kale arkası ve 1 efekt.
    const away = await addFixture(db, C.id, A.id, 90, "scheduled", 2);
    await freezeMatchDecor(db, { id: away, homeClubId: C.id, awayClubId: A.id });
    const d2 = MatchDecorSchema.parse((await call("A", "GET", `/matches/${away}/decor`)).json());
    expect(d2.home).toBeNull();
    expect(Object.keys(d2.away!.decor).sort()).toEqual(["endBanner1", "show1"]);

    // Donmamış maç: iki taraf null; olmayan maç 404.
    const later = await addFixture(db, A.id, C.id, 120, "scheduled", 3);
    expect((await call("A", "GET", `/matches/${later}/decor`)).json()).toEqual({
      home: null,
      away: null,
    });
    expect((await call("A", "GET", "/matches/yok/decor")).statusCode).toBe(404);
  });

  it("bot kulübün süsü maça kopyalanmaz", async () => {
    await db.update(clubs).set({ ownerUserId: null }).where(eq(clubs.id, C.id));
    const f = await addFixture(db, C.id, B.id, 150, "scheduled", 4);
    await freezeMatchDecor(db, { id: f, homeClubId: C.id, awayClubId: B.id });
    expect((await call("A", "GET", `/matches/${f}/decor`)).json()).toEqual({
      home: null,
      away: null,
    });
  });

  it("admin yazıyı ve görseli siler; donmuş kopyalardan da kalkar, işlem kaydına düşer", async () => {
    const fixtureId = await addFixture(db, A.id, B.id, 200, "scheduled", 5);
    await freezeMatchDecor(db, { id: fixtureId, homeClubId: A.id, awayClubId: B.id });

    let res = await call("A", "POST", `/admin/clubs/${A.id}/stadium-decor/clear`, {
      target: "endBanner1",
      reason: "Uygunsuz yazı",
    });
    expect(res.statusCode).toBe(403);
    res = await call("admin", "POST", `/admin/clubs/${A.id}/stadium-decor/clear`, {
      target: "endBanner1",
      reason: "Uygunsuz yazı",
    });
    expect(res.statusCode).toBe(200);
    res = await call("admin", "POST", `/admin/clubs/${A.id}/stadium-decor/clear`, {
      target: "image",
      reason: "Uygunsuz görsel",
    });
    expect(res.statusCode).toBe(200);
    res = await call("admin", "POST", `/admin/clubs/${A.id}/stadium-decor/clear`, {
      target: "image",
      reason: "Uygunsuz görsel",
    });
    expect([res.statusCode, codeOf(res)]).toEqual([404, "not_found"]);

    const decor = MatchDecorSchema.parse(
      (await call("A", "GET", `/matches/${fixtureId}/decor`)).json(),
    );
    expect(decor.home!.decor.endBanner1).toEqual({ itemId: "decor-banner-custom", text: null });
    expect(decor.home!.customBannerUrl).toBeNull();
    const status = StadiumDecorStatusSchema.parse(
      (await call("A", "GET", "/clubs/mine/stadium-decor")).json(),
    );
    expect(status.decor.endBanner1?.text).toBeNull();
    expect(status.customBannerUrl).toBeNull();

    const logs = await db.select().from(auditLog).where(eq(auditLog.action, "club.decor.clear"));
    expect(logs).toHaveLength(2);
    expect(logs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ before: { place: "endBanner1", text: "Hakem nerede" } }),
      ]),
    );
  });
});

import { ClubLooksSchema, CosmeticShopSchema, ManagerLookSchema } from "@kagz/shared";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { hashPassword } from "../auth/password";
import type { Db } from "../db/client";
import { auditLog, users } from "../db/schema";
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
let A: TestClub;
let B: TestClub;
let aUserId: string;
const cookies: Record<"A" | "B" | "guest" | "admin", string> = {
  A: "",
  B: "",
  guest: "",
  admin: "",
};
const GUEST = "misafir-market@test.local";

describe.runIf(HAS_TEST_DB)("kara market: kozmetik (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    await db.insert(users).values({
      email: GUEST,
      passwordHash: await hashPassword(TEST_PASSWORD),
      displayName: "Misafir",
      role: "guest",
    });
    const admin = await addAdmin(db);
    app = await buildApp({ db, config: testConfig });
    cookies.A = await login(app, A.email);
    cookies.B = await login(app, B.email);
    cookies.guest = await login(app, GUEST);
    cookies.admin = await login(app, admin);
    const [a] = await db.select({ id: users.id }).from(users).where(eq(users.email, A.email));
    aUserId = a!.id;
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
  const buy = (who: keyof typeof cookies, itemId: string) =>
    call(who, "POST", `/market/cosmetics/${itemId}/buy`);
  const codeOf = (res: { json: () => { error: { code: string } } }) => res.json().error.code;

  it("giriş ister; vitrin kurallar ve başlangıç jetonuyla", async () => {
    expect((await app.inject({ method: "GET", url: "/api/market/cosmetics" })).statusCode).toBe(
      401,
    );
    const shop = CosmeticShopSchema.parse((await call("A", "GET", "/market/cosmetics")).json());
    expect(shop).toMatchObject({
      rules: { prices: { common: 500, rare: 2000, legendary: 6000 }, bannerMaxLength: 40 },
      balance: 1000,
      owned: [],
      look: { avatar: null, bannerText: null },
    });
  });

  it("satın alma: jeton düşer, ikinci kez alınmaz, yetmezse 409, olmayan eşya 404", async () => {
    let res = await buy("A", "avatar-cap");
    expect(res.statusCode).toBe(200);
    expect(CosmeticShopSchema.parse(res.json())).toMatchObject({
      balance: 500,
      owned: ["avatar-cap"],
    });
    const [tx] = await db
      .select()
      .from(walletTransactions)
      .where(and(eq(walletTransactions.userId, aUserId), eq(walletTransactions.kind, "purchase")));
    expect(tx).toMatchObject({ amount: -500, refId: "avatar-cap" });

    res = await buy("A", "avatar-cap");
    expect([res.statusCode, codeOf(res)]).toEqual([409, "already_owned"]);
    res = await buy("A", "avatar-lion");
    expect([res.statusCode, codeOf(res)]).toEqual([409, "insufficient_balance"]);
    res = await buy("A", "yok-boyle-esya");
    expect([res.statusCode, codeOf(res)]).toEqual([404, "not_found"]);

    // Bakiye yetene kadar: 500 → 0.
    expect((await buy("A", "banner-cloth")).statusCode).toBe(200);
    const shop = CosmeticShopSchema.parse((await call("A", "GET", "/market/cosmetics")).json());
    expect(shop.balance).toBe(0);
    expect(shop.owned).toEqual(["avatar-cap", "banner-cloth"]);
  });

  it("misafir kişisel eşya alır, kulüp eşyası alamaz", async () => {
    const res = await buy("guest", "emblem-star");
    expect([res.statusCode, codeOf(res)]).toEqual([409, "club_required"]);
    expect((await buy("guest", "name-red")).statusCode).toBe(200);
  });

  it("takma: sahip olunmayan, yanlış tür ve küfürlü pankart reddedilir; null çıkarır", async () => {
    let res = await call("A", "PUT", "/me/look", { frame: "frame-gold" });
    expect([res.statusCode, codeOf(res)]).toEqual([409, "not_owned"]);
    res = await call("A", "PUT", "/me/look", { frame: "avatar-cap" });
    expect([res.statusCode, codeOf(res)]).toEqual([400, "wrong_slot"]);
    res = await call("A", "PUT", "/me/look", { bannerText: "siktir git" });
    expect([res.statusCode, codeOf(res)]).toEqual([400, "banner_text_rejected"]);
    res = await call("A", "PUT", "/me/look", { bannerText: "x".repeat(41) });
    expect([res.statusCode, codeOf(res)]).toEqual([400, "banner_text_rejected"]);

    res = await call("A", "PUT", "/me/look", {
      avatar: "avatar-cap",
      banner: "banner-cloth",
      bannerText: "  Şampiyon geliyor  ",
    });
    expect(res.statusCode).toBe(200);
    expect(ManagerLookSchema.parse(res.json())).toMatchObject({
      avatar: "avatar-cap",
      banner: "banner-cloth",
      bannerText: "Şampiyon geliyor",
    });
    // Gönderilmeyen alan değişmez, null çıkarır.
    const look = ManagerLookSchema.parse(
      (await call("A", "PUT", "/me/look", { avatar: null })).json(),
    );
    expect(look).toMatchObject({ avatar: null, banner: "banner-cloth" });
  });

  it("kulüp görünümleri: menajeri olan kulüpler, misafir yok", async () => {
    const looks = ClubLooksSchema.parse((await call("B", "GET", "/looks")).json());
    expect(looks.map((l) => l.clubId).sort()).toEqual([A.id, B.id].sort());
    expect(looks.find((l) => l.clubId === A.id)!.look.bannerText).toBe("Şampiyon geliyor");
    expect(looks.find((l) => l.clubId === B.id)!.look.banner).toBeNull();
  });

  it("admin pankart yazısını siler; işlem kaydına düşer; yalnızca admin", async () => {
    const url = `/admin/looks/${aUserId}/clear-banner`;
    expect((await call("B", "POST", url, { reason: "Uygunsuz yazı" })).statusCode).toBe(403);
    const missing = await call("admin", "POST", "/admin/looks/yok/clear-banner", {
      reason: "Uygunsuz yazı",
    });
    expect(missing.statusCode).toBe(404);

    expect((await call("admin", "POST", url, { reason: "Uygunsuz yazı" })).statusCode).toBe(200);
    const shop = CosmeticShopSchema.parse((await call("A", "GET", "/market/cosmetics")).json());
    expect(shop.look).toMatchObject({ banner: "banner-cloth", bannerText: null });
    const [log] = await db.select().from(auditLog).where(eq(auditLog.action, "look.clearBanner"));
    expect(log).toMatchObject({
      target: aUserId,
      before: { bannerText: "Şampiyon geliyor" },
      after: { bannerText: null, reason: "Uygunsuz yazı" },
    });
  });
});

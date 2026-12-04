import { ClubSchema, CreatedBotClubSchema, StandingsSchema, type Club } from "@kagz/shared";
import { eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { auditLog, clubs, facilities, fixtures, players, settings } from "../db/schema";
import { seasonClubIds, startSeason } from "../league/service";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, login, seedTestLeague, testConfig, type TestClub } from "../test/league";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let adminCookie: string;
let userCookie: string;

const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
const bot = (over: Record<string, unknown> = {}) => ({
  name: "Kars Kalesi",
  shortName: "krs",
  primaryColor: "#123456",
  secondaryColor: "#FEDCBA",
  stadiumName: "Kale Arena",
  strength: "weak",
  ...over,
});

describe.runIf(HAS_TEST_DB)("admin bot takım oluşturma (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A] = (await seedTestLeague(db, 4)) as [TestClub, TestClub, TestClub, TestClub];
    const admin = await addAdmin(db);
    app = await buildApp({ db, config: testConfig });
    adminCookie = await login(app, admin);
    userCookie = await login(app, A.email);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const create = (payload: unknown, cookie: string | null = adminCookie) =>
    app.inject({
      method: "POST",
      url: "/api/admin/clubs",
      headers: cookie ? { cookie } : {},
      payload: payload as object,
    });
  const listClubs = async () =>
    (await app.inject({ method: "GET", url: "/api/clubs" })).json<Club[]>();

  it("yalnızca admin; geçersiz gövde 400", async () => {
    expect((await create(bot(), null)).statusCode).toBe(401);
    expect((await create(bot(), userCookie)).statusCode).toBe(403);
    expect((await create(bot({ strength: "efsane" }))).statusCode).toBe(400);
    expect((await create(bot({ primaryColor: "mavi" }))).statusCode).toBe(400);
    expect((await create(bot({ isBot: false }))).statusCode).toBe(400);
    expect(await db.select().from(clubs)).toHaveLength(4);
  });

  it("sezon başlamadan: kulüp, seçilen güçte kadro ve tesislerle oluşur; işlem kaydına geçer", async () => {
    const res = await create(bot());
    expect(res.statusCode).toBe(200);
    const created = CreatedBotClubSchema.parse(res.json());
    expect(created).toMatchObject({ strength: "weak", playerCount: 20, joinsSeason: 1 });
    expect(created.club).toMatchObject({
      name: "Kars Kalesi",
      shortName: "KRS",
      ownerName: null,
      isBot: true,
      stadiumName: "Kale Arena",
    });
    // Henüz hiç sezon yok: herkesle birlikte ilk sezona girer, "sonradan katılacak" değildir.
    expect(created.club.joinsSeason).toBeUndefined();
    // Zayıf = 62 MY (`bot.strength.weak`); üretici hedefe en çok 1 MY uzak kalır.
    expect(Math.abs(created.startingElevenAbility - 62)).toBeLessThanOrEqual(1.05);
    // MY tabanı (`generator.squadMinAbility`, 60): kimse altında değil.
    const abilities = await db
      .select({ currentAbility: players.currentAbility })
      .from(players)
      .where(eq(players.clubId, created.club.id));
    expect(Math.min(...abilities.map((p) => p.currentAbility))).toBeGreaterThanOrEqual(60);
    // Gizli değerler yanıtta yok.
    for (const secret of ["potential", "growthRate", "agingProfile"]) {
      expect(res.body).not.toContain(secret);
    }

    const squad = await db.select().from(players).where(eq(players.clubId, created.club.id));
    expect(squad).toHaveLength(20);
    expect(squad.every((p) => p.squad === "first")).toBe(true);
    const built = await db.select().from(facilities).where(eq(facilities.clubId, created.club.id));
    expect(built.map((f) => f.type).sort()).toEqual(["academy", "stadium"]);

    const [entry] = await db.select().from(auditLog).where(eq(auditLog.action, "club.create"));
    expect(entry).toMatchObject({
      target: created.club.id,
      before: null,
      after: {
        name: "Kars Kalesi",
        shortName: "KRS",
        strength: "weak",
        startingElevenAbility: created.startingElevenAbility,
        joinsSeason: 1,
      },
    });
    const listed = (await listClubs()).find((c) => c.id === created.club.id);
    expect(ClubSchema.parse(listed)).toEqual(created.club);
  });

  it("ad ve kısaltma ligde tekildir (büyük/küçük harf ayrımı olmadan)", async () => {
    for (const body of [
      bot({ name: "KARS KALESİ", shortName: "XYZ" }),
      bot({ name: "Başka Kulüp", shortName: "Krs" }),
      bot({ name: "test kulübü 1", shortName: "QQQ" }),
    ]) {
      const res = await create(body);
      expect(res.statusCode).toBe(409);
      expect(res.json().error.code).toBe("club_name_taken");
    }
    expect(await db.select().from(clubs)).toHaveLength(5);
  });

  it("sezon sürerken oluşturulan bot fikstüre girmez; sonraki sezon katılır", async () => {
    // 5 kulüp → 12'ye dolgu botlarıyla tamamlanır.
    const first = await startSeason(db, { startsOn: inDays(2), actor: null });
    expect(first).toMatchObject({ season: 1, fixtureCount: 132 });

    const res = await create(bot({ name: "Sonradan Gelen", shortName: "SNG", strength: "strong" }));
    expect(res.statusCode).toBe(200);
    const late = CreatedBotClubSchema.parse(res.json());
    expect(late.joinsSeason).toBe(2);
    expect(late.club.joinsSeason).toBe(2);
    expect(Math.abs(late.startingElevenAbility - 74)).toBeLessThanOrEqual(1.05);

    // Bu sezonun fikstüründe ve puan tablosunda yok; kulüp listesinde katılacağı sezonla görünür.
    expect(await seasonClubIds(db, 1)).not.toContain(late.club.id);
    const table = StandingsSchema.parse(
      (await app.inject({ method: "GET", url: "/api/standings" })).json(),
    );
    expect(table.rows).toHaveLength(12);
    expect(table.rows.map((r) => r.clubId)).not.toContain(late.club.id);
    const all = await listClubs();
    expect(all).toHaveLength(13);
    expect(all.filter((c) => c.joinsSeason !== undefined).map((c) => c.id)).toEqual([late.club.id]);
    const detail = await app.inject({ method: "GET", url: `/api/clubs/${late.club.id}` });
    expect(detail.json().club.joinsSeason).toBe(2);

    // Sezon biter, yenisi başlar: 13 kulüp tek sayı olduğu için bir dolgu botu daha eklenir (14).
    await db.update(fixtures).set({ status: "played" });
    const second = await startSeason(db, { startsOn: inDays(120), actor: null });
    expect(second).toMatchObject({ season: 2, fixtureCount: 14 * 13 });
    expect(await seasonClubIds(db, 2)).toContain(late.club.id);
    expect((await listClubs()).every((c) => c.joinsSeason === undefined)).toBe(true);
  }, 120_000);

  it("kulüp sayısı `league.maxClubs` ile sınırlı", async () => {
    const [{ n }] = (await db.select({ n: sql<number>`count(*)::int` }).from(clubs)) as [
      { n: number },
    ];
    await db.insert(settings).values({ key: "league.maxClubs", value: n });
    const res = await create(bot({ name: "Sığmayan", shortName: "SGM" }));
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("league_full");
    expect(await db.select().from(clubs)).toHaveLength(n);
  });
});

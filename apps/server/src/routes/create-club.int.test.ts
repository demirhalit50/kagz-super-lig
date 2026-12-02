import { ClubSchema, CreatedClubSchema, type Club, type User } from "@kagz/shared";
import { and, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { auditLog, clubs, facilities, fixtures, players, settings, users } from "../db/schema";
import { clubStrengths, startSeason } from "../league/service";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, login, seedTestLeague, testConfig, type TestClub } from "../test/league";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
/** A'nın sahibi var; B sahipsiz (eski sahibi kulüpsüz menajer: kulübünü kendisi kuracak). */
let A: TestClub;
let B: TestClub;
let founderCookie: string;
let adminCookie: string;

const BODY = {
  name: "Işıklar Spor",
  shortName: "ışk",
  stadiumName: "Işıklar Parkı",
  primaryColor: "#112233",
  secondaryColor: "#FFCC00",
  kitPattern: "sash",
} as const;

describe.runIf(HAS_TEST_DB)("menajerin kulüp kurması (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    await db.update(clubs).set({ ownerUserId: null, isBot: true }).where(eq(clubs.id, B.id));
    app = await buildApp({ db, config: testConfig });
    founderCookie = await login(app, B.email);
    adminCookie = await login(app, await addAdmin(db));
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const create = (cookie: string | undefined, payload: unknown) =>
    app.inject({
      method: "POST",
      url: "/api/clubs",
      headers: cookie ? { cookie } : {},
      payload: payload as object,
    });
  const errorCode = (res: { json: () => unknown }) =>
    (res.json() as { error: { code: string } }).error.code;
  const clubCount = async () =>
    (await db.select({ n: sql<number>`count(*)::int` }).from(clubs))[0]!.n;

  it("geçersiz istek: giriş yok, aynı renkler, kısaltmada rakam, alınmış ad ya da kısaltma", async () => {
    expect((await create(undefined, BODY)).statusCode).toBe(401);
    expect(
      (await create(founderCookie, { ...BODY, secondaryColor: BODY.primaryColor })).statusCode,
    ).toBe(400);
    expect((await create(founderCookie, { ...BODY, shortName: "A1" })).statusCode).toBe(400);
    expect((await create(founderCookie, { ...BODY, kitPattern: "polka" })).statusCode).toBe(400);

    // Ad ve kısaltma büyük/küçük harf ayrımı olmadan tekildir.
    const name = await create(founderCookie, { ...BODY, name: "TEST KULÜBÜ 1" });
    expect(name.statusCode).toBe(409);
    expect(errorCode(name)).toBe("club_name_taken");
    // Kulübü olan ikinci kulübü kuramaz.
    const owner = await create(await login(app, A.email), BODY);
    expect(owner.statusCode).toBe(409);
    expect(errorCode(owner)).toBe("user_has_club");
    expect(await clubCount()).toBe(2);
  });

  it("kulüpsüz menajer kulübünü kurar: sahibi olur, kadro lig ortalamasına yakın üretilir", async () => {
    const average =
      [...(await clubStrengths(db)).values()].reduce((s, v) => s + v, 0) /
      (await clubStrengths(db)).size;
    const res = await create(founderCookie, BODY);
    expect(res.statusCode).toBe(200);
    const created = CreatedClubSchema.parse(res.json());
    expect(created.club).toMatchObject({
      name: "Işıklar Spor",
      shortName: "IŞK",
      stadiumName: "Işıklar Parkı",
      primaryColor: "#112233",
      secondaryColor: "#FFCC00",
      kitPattern: "sash",
      isBot: false,
      ownerName: "Sahip 2",
    });
    // Hiç sezon başlamadı: kulüp herkesle birlikte ilk sezona girer.
    expect(created.club.joinsSeason).toBeUndefined();
    expect(created.playerCount).toBe(20);
    expect(Math.abs(created.startingElevenAbility - average)).toBeLessThanOrEqual(1.5);

    const [row] = await db.select().from(clubs).where(eq(clubs.id, created.club.id));
    const [founder] = await db.select().from(users).where(eq(users.email, B.email));
    expect(row).toMatchObject({ ownerUserId: founder!.id, isBot: false, kitPattern: "sash" });
    const squad = await db
      .select()
      .from(players)
      .where(and(eq(players.clubId, created.club.id), eq(players.squad, "first")));
    expect(squad).toHaveLength(20);
    expect(await db.select().from(facilities).where(eq(facilities.clubId, row!.id))).toHaveLength(
      2,
    );
    const me = (
      await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie: founderCookie } })
    ).json<{ user: User }>();
    expect(me.user.clubId).toBe(created.club.id);

    const [audit] = await db.select().from(auditLog).where(eq(auditLog.action, "club.found"));
    expect(audit).toMatchObject({
      target: created.club.id,
      actorUserId: founder!.id,
      after: {
        name: "Işıklar Spor",
        shortName: "IŞK",
        owner: "Sahip 2",
        startingElevenAbility: created.startingElevenAbility,
      },
    });

    // Kulüp listesinde forma tipi yalnızca seçilmiş kulüpte döner (diğerleri düz).
    const list = z
      .array(ClubSchema)
      .parse((await app.inject({ method: "GET", url: "/api/clubs" })).json()) as Club[];
    expect(list.find((c) => c.id === created.club.id)!.kitPattern).toBe("sash");
    expect("kitPattern" in list.find((c) => c.id === A.id)!).toBe(false);
    // Kısaltma da tekildir (Türkçe büyük/küçük harf: "ışk" = "IŞK").
    const short = await create(adminCookie, { ...BODY, name: "Farklı Ad", shortName: "ışk" });
    expect(short.statusCode).toBe(409);
    expect(errorCode(short)).toBe("club_name_taken");
    // İkinci kez kuramaz.
    expect(
      errorCode(await create(founderCookie, { ...BODY, name: "Başka", shortName: "BSK" })),
    ).toBe("user_has_club");
  });

  it("sezon sürerken kurulan kulüp sonraki sezondan katılır; lig doluysa kurulamaz", async () => {
    await db.insert(settings).values({ key: "league.teams", value: 4 });
    await startSeason(db, {
      startsOn: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10),
      actor: null,
    });
    const before = (await db.select().from(fixtures)).length;
    const res = await create(adminCookie, {
      ...BODY,
      name: "Sonradan Gelenler",
      shortName: "SGL",
      kitPattern: "plain",
    });
    expect(res.statusCode).toBe(200);
    const created = CreatedClubSchema.parse(res.json());
    expect(created.club).toMatchObject({ joinsSeason: 2, kitPattern: "plain" });
    expect(await db.select().from(fixtures)).toHaveLength(before);
    const [audit] = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "club.found"))
      .orderBy(sql`${auditLog.id} desc`)
      .limit(1);
    expect((audit!.after as { joinsSeason: number }).joinsSeason).toBe(2);

    await db
      .insert(settings)
      .values({ key: "league.maxClubs", value: await clubCount() })
      .onConflictDoUpdate({ target: settings.key, set: { value: await clubCount() } });
    await db.update(clubs).set({ ownerUserId: null, isBot: true }).where(eq(clubs.id, A.id));
    const full = await create(await login(app, A.email), {
      ...BODY,
      name: "Yer Yok",
      shortName: "YRY",
    });
    expect(full.statusCode).toBe(409);
    expect(errorCode(full)).toBe("league_full");
  });
});

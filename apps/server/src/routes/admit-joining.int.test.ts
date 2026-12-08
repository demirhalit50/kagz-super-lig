import { AdmitJoiningResponseSchema, CreatedBotClubSchema, JoiningClubsSchema } from "@kagz/shared";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { auditLog, budgetTransactions, fixtures, seasons, settings, users } from "../db/schema";
import { coupons } from "../db/schema-social";
import { seasonClubIds, startSeason } from "../league/service";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, login, seedTestLeague, testConfig, type TestClub } from "../test/league";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let clubsOf: TestClub[];
let adminCookie: string;
let ownerCookie: string;

const REASON = "Sonradan katılan arkadaşlar bu sezon oynasın";
const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);

describe.runIf(HAS_TEST_DB)("bekleyen kulüpleri lige al (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    clubsOf = await seedTestLeague(db, 4);
    await db.insert(settings).values([
      { key: "league.teams", value: 4 },
      { key: "auction.enabled", value: false },
    ]);
    app = await buildApp({ db, config: testConfig });
    adminCookie = await login(app, await addAdmin(db));
    ownerCookie = await login(app, clubsOf[0]!.email);
    await startSeason(db, { startsOn: inDays(7), actor: null });
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const call = (method: "GET" | "POST", url: string, payload?: unknown, cookie = adminCookie) =>
    app.inject({
      method,
      url: `/api${url}`,
      headers: cookie ? { cookie } : {},
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });
  const errorCode = (res: Awaited<ReturnType<typeof call>>) => res.json().error.code as string;
  const status = async () =>
    JoiningClubsSchema.parse((await call("GET", "/admin/seasons/current/joining")).json());
  const admit = (body: object) => call("POST", "/admin/seasons/current/admit-joining", body);
  const leagueFixtures = () =>
    db
      .select()
      .from(fixtures)
      .where(and(eq(fixtures.season, 1), eq(fixtures.competition, "league")))
      .orderBy(asc(fixtures.round), asc(fixtures.id));

  it("yalnızca admin; bekleyen yoksa kapalı", async () => {
    expect(
      (await call("GET", "/admin/seasons/current/joining", undefined, ownerCookie)).statusCode,
    ).toBe(403);
    expect(
      (
        await call(
          "POST",
          "/admin/seasons/current/admit-joining",
          { season: 1, reason: REASON },
          ownerCookie,
        )
      ).statusCode,
    ).toBe(403);
    expect(await status()).toEqual({ season: 1, started: false, clubs: [] });
    const none = await admit({ season: 1, reason: REASON });
    expect(none.statusCode).toBe(409);
    expect(errorCode(none)).toBe("no_joining_clubs");
  });

  it("bekleyen kulüp girer: aynı başlangıç günü ve kura tuzu, bütçe korunur, açık iddia iade", async () => {
    const created = await call("POST", "/admin/clubs", {
      name: "Geç Gelen",
      shortName: "GGL",
      primaryColor: "#123456",
      secondaryColor: "#FEDCBA",
      stadiumName: "Geç Arena",
      strength: "weak",
    });
    const newcomer = CreatedBotClubSchema.parse(created.json()).club.id;
    expect(await seasonClubIds(db, 1)).not.toContain(newcomer);
    expect((await status()).clubs).toEqual([{ id: newcomer, name: "Geç Gelen" }]);

    const [user] = await db.select({ id: users.id }).from(users).limit(1);
    const target = (await leagueFixtures())[0]!;
    const [coupon] = await db
      .insert(coupons)
      .values({
        userId: user!.id,
        stake: 40,
        selections: [
          {
            fixtureId: target.id,
            market: "result" as const,
            pick: "home",
            banko: false,
            odds: 2,
            playerName: null,
          },
        ],
      })
      .returning({ id: coupons.id });
    const moneyBefore = (
      await db.select({ id: budgetTransactions.id }).from(budgetTransactions)
    ).map((t) => t.id);
    const [old] = await db.select().from(seasons).where(eq(seasons.season, 1));

    const wrong = await admit({ season: 2, reason: REASON });
    expect(wrong.statusCode).toBe(409);
    expect(errorCode(wrong)).toBe("season_mismatch");
    expect((await admit({ season: 1, reason: "kısa" })).statusCode).toBe(400);

    const res = await admit({ season: 1, reason: REASON });
    expect(res.statusCode).toBe(200);
    // 5 kulüp, çift devre: 20 lig maçı.
    expect(AdmitJoiningResponseSchema.parse(res.json())).toEqual({
      season: 1,
      fixtureCount: 20,
      joined: 1,
    });
    expect(await seasonClubIds(db, 1)).toContain(newcomer);
    const [row] = await db.select().from(seasons).where(eq(seasons.season, 1));
    expect(row).toMatchObject({ startsOn: old!.startsOn, drawSalt: old!.drawSalt });

    const moneyAfter = await db.select().from(budgetTransactions);
    expect(moneyBefore.every((id) => moneyAfter.some((t) => t.id === id))).toBe(true);
    expect(moneyAfter.some((t) => t.clubId === newcomer && t.kind === "leagueShare")).toBe(true);

    const [settled] = await db
      .select()
      .from(coupons)
      .where(inArray(coupons.id, [coupon!.id]));
    expect([settled!.status, settled!.payout]).toEqual(["won", 40]);

    const [audit] = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "season.admitJoining"));
    expect(audit).toMatchObject({
      target: "1",
      after: { clubs: ["Geç Gelen"], joined: 1, fixtureCount: 20, reason: REASON },
    });
    expect(await status()).toEqual({ season: 1, started: false, clubs: [] });
  }, 60_000);

  it("sezon başladıysa (bir maç kilitlendiyse) kapalı", async () => {
    await call("POST", "/admin/clubs", {
      name: "Daha Geç",
      shortName: "DGC",
      primaryColor: "#654321",
      secondaryColor: "#ABCDEF",
      stadiumName: "Geç Saha",
      strength: "weak",
    });
    const first = (await leagueFixtures())[0]!;
    await db.update(fixtures).set({ status: "locked" }).where(eq(fixtures.id, first.id));
    expect(await status()).toMatchObject({ season: 1, started: true });
    const res = await admit({ season: 1, reason: REASON });
    expect(res.statusCode).toBe(409);
    expect(errorCode(res)).toBe("season_started");
  });
});

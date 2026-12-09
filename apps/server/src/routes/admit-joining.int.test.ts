import { AdmitJoiningResponseSchema, CreatedBotClubSchema, JoiningClubsSchema } from "@kagz/shared";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  auditLog,
  budgetTransactions,
  cupRounds,
  fixtures,
  seasons,
  settings,
  users,
} from "../db/schema";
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
    expect(await status()).toEqual({ season: 1, started: false, clubs: [], midSeason: null });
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
      midSeason: null,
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
    expect(await status()).toEqual({ season: 1, started: false, clubs: [], midSeason: null });
  }, 60_000);

  it("sezon başladıysa: oynanmış maçlar kalır, herkes herkesle iki kez, eksikler ek günlere", async () => {
    const created = await call("POST", "/admin/clubs", {
      name: "Daha Geç",
      shortName: "DGC",
      primaryColor: "#654321",
      secondaryColor: "#ABCDEF",
      stadiumName: "Geç Saha",
      strength: "weak",
    });
    const newcomer = CreatedBotClubSchema.parse(created.json()).club.id;
    const before = await leagueFixtures();
    // 1. hafta kilitlendi: sezon başladı.
    const locked = before.filter((f) => f.round === 1);
    await db
      .update(fixtures)
      .set({ status: "locked" })
      .where(
        inArray(
          fixtures.id,
          locked.map((f) => f.id),
        ),
      );
    // İleri tarihli bir maç admin tarafından iptal edilmiş (oynanmamış say): gününde kalır.
    const cancelled = before.find((f) => f.round === 4)!;
    await db.update(fixtures).set({ status: "cancelled" }).where(eq(fixtures.id, cancelled.id));
    const preview = await status();
    expect(preview).toMatchObject({ season: 1, started: true });
    expect(preview.midSeason).toMatchObject({ playedRounds: 1, added: 10, cup: "redraw" });

    const res = await admit({ season: 1, reason: REASON });
    expect(res.statusCode).toBe(200);
    const body = AdmitJoiningResponseSchema.parse(res.json());
    expect(body).toMatchObject({ season: 1, joined: 1, fixtureCount: 10 });
    expect(body.midSeason).toEqual(preview.midSeason);

    const after = await leagueFixtures();
    // Var olan maçlar silinmez; kilitli hafta olduğu gibi kalır.
    for (const f of before) expect(after.some((a) => a.id === f.id)).toBe(true);
    for (const f of locked) {
      expect(after.find((a) => a.id === f.id)).toMatchObject({
        round: 1,
        scheduledAt: f.scheduledAt,
      });
    }
    expect(after.find((a) => a.id === cancelled.id)).toMatchObject({
      status: "cancelled",
      scheduledAt: cancelled.scheduledAt,
    });
    // Altı kulüp, çift devre: her sıralı ikili bir kez.
    const members = await seasonClubIds(db, 1);
    expect(members).toHaveLength(6);
    expect(after).toHaveLength(30);
    expect(new Set(after.map((f) => `${f.homeClubId}>${f.awayClubId}`)).size).toBe(30);
    // Her maç günü bir hafta; bir kulüp bir günde bir maç; numaralar tarih sırasıyla.
    const days = [...new Set(after.map((f) => f.scheduledAt.getTime()))].sort((a, b) => a - b);
    for (const [i, day] of days.entries()) {
      const games = after.filter((f) => f.scheduledAt.getTime() === day);
      expect(new Set(games.map((f) => f.round))).toEqual(new Set([i + 1]));
      const clubIds = games.flatMap((f) => [f.homeClubId, f.awayClubId]);
      expect(new Set(clubIds).size).toBe(clubIds.length);
    }
    expect(days.length).toBe(10 + body.midSeason!.extraMatchdays);
    expect(new Date(days.at(-1)!).toISOString()).toBe(body.midSeason!.endsAt);

    // Yeni kulüp sezon başı işlerini aldı ve kupaya girdi (1. tur oynanmamıştı).
    const money = await db
      .select()
      .from(budgetTransactions)
      .where(eq(budgetTransactions.clubId, newcomer));
    expect(money.some((t) => t.kind === "leagueShare")).toBe(true);
    const cup = await db
      .select()
      .from(fixtures)
      .where(and(eq(fixtures.season, 1), eq(fixtures.competition, "cup")));
    const [firstRound] = await db
      .select()
      .from(cupRounds)
      .where(and(eq(cupRounds.season, 1), eq(cupRounds.position, 0)));
    const entrants = [
      ...cup.flatMap((f) => [f.homeClubId, f.awayClubId]),
      ...firstRound!.byeClubIds,
    ];
    expect(entrants).toContain(newcomer);
    expect(new Set(entrants).size).toBe(6);

    const audits = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "season.admitJoining"));
    expect(audits.at(-1)).toMatchObject({
      after: { clubs: ["Daha Geç"], joined: 1, fixtureCount: 10, midSeason: body.midSeason },
    });
    expect(await status()).toEqual({ season: 1, started: true, clubs: [], midSeason: null });
  }, 60_000);

  it("ligin kalan maçı yoksa kapalı", async () => {
    await call("POST", "/admin/clubs", {
      name: "En Geç",
      shortName: "ENG",
      primaryColor: "#111111",
      secondaryColor: "#EEEEEE",
      stadiumName: "Son Saha",
      strength: "weak",
    });
    await db
      .update(fixtures)
      .set({ status: "locked" })
      .where(and(eq(fixtures.season, 1), eq(fixtures.competition, "league")));
    expect(await status()).toMatchObject({ season: 1, started: true, midSeason: null });
    const res = await admit({ season: 1, reason: REASON });
    expect(res.statusCode).toBe(409);
    expect(errorCode(res)).toBe("season_started");
  });
});

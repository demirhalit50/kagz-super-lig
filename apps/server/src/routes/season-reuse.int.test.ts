import { SeasonPlanSchema, StartSeasonResponseSchema } from "@kagz/shared";
import { and, asc, desc, eq, isNotNull } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  auctions,
  auditLog,
  budgetTransactions,
  clubs,
  fixtures,
  players,
  seasons,
  settings,
} from "../db/schema";
import { runMatchday } from "../jobs/matchday";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, login, seedTestLeague, testConfig, type TestClub } from "../test/league";

/**
 * Yeni sezon formunda sezon numarası ve bot sayısı (GAME_DESIGN › Yeni sezonun numarası,
 * Eksikleri dolduran botlar; Halit kararı, 2026-12-04).
 */
describe.runIf(HAS_TEST_DB)("sezon numarası ve bot sayısı (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let humans: TestClub[];
  let adminCookie: string;

  const REASON = "Arkadaşlar akşam katılacak";
  const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    humans = await seedTestLeague(db, 3);
    await db.insert(settings).values([
      { key: "cup.enabled", value: false },
      { key: "league.maxClubs", value: 5 },
    ]);
    app = await buildApp({ db, config: testConfig });
    adminCookie = await login(app, await addAdmin(db));
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const call = (method: "GET" | "POST", url: string, payload?: unknown) =>
    app.inject({
      method,
      url: `/api${url}`,
      headers: { cookie: adminCookie },
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });
  const errorCode = (res: Awaited<ReturnType<typeof call>>) => res.json().error.code as string;
  const start = (body: object) => call("POST", "/admin/seasons", { startsOn: inDays(7), ...body });
  const cancel = (season: number) =>
    call("POST", "/admin/seasons/current/cancel", { season, reason: REASON });
  const plan = async () => SeasonPlanSchema.parse((await call("GET", "/admin/season-plan")).json());
  const leagueFixtures = (season: number) =>
    db
      .select()
      .from(fixtures)
      .where(and(eq(fixtures.season, season), eq(fixtures.competition, "league")));
  const shares = async (season: number) =>
    (
      await db
        .select()
        .from(budgetTransactions)
        .where(
          and(
            eq(budgetTransactions.kind, "leagueShare"),
            eq(budgetTransactions.reference, `season:${season}`),
          ),
        )
    ).length;

  it("bot sayısını admin seçer: 0 bot, tek sayıda kulüp (bay haftası)", async () => {
    const first = await plan();
    expect(first).toMatchObject({ season: 1, reusableFrom: null, clubCount: 3, maxClubs: 5 });

    const res = await start({ bots: 0 });
    expect(res.statusCode).toBe(200);
    expect(StartSeasonResponseSchema.parse(res.json())).toEqual({ season: 1, fixtureCount: 6 });
    expect(await db.select().from(clubs)).toHaveLength(3);
  });

  it("iptal edilmemiş sezonun numarası seçilemez; bir sonrakinden büyüğü de", async () => {
    expect((await plan()).reusableFrom).toBeNull();
    // Sezon sürerken: numara yeniden kullanılamaz.
    expect(errorCode(await start({ season: 1 }))).toBe("season_not_reusable");
    expect((await start({ season: 3 })).statusCode).toBe(400);
    expect((await start({ bots: -1 })).statusCode).toBe(400);
  });

  it("iptal edilen sezon maç günü işiyle kapanmaz; yeni sezon başlarken kapanır", async () => {
    expect((await cancel(1)).statusCode).toBe(200);
    const summary = await runMatchday(db, { now: new Date() });
    expect(summary.seasonEnded).toBeNull();
    const [row] = await db.select().from(seasons).where(eq(seasons.season, 1));
    expect(row?.endedAt).toBeNull();
    expect(await plan()).toMatchObject({ season: 2, reusableFrom: 1 });

    // Toplam `league.maxClubs`ı aşan bot sayısı reddedilir; hiçbir şey değişmez.
    const full = await start({ bots: 3 });
    expect(full.statusCode).toBe(409);
    expect(errorCode(full)).toBe("league_full");

    const res = await start({ season: 2, bots: 1 });
    expect(StartSeasonResponseSchema.parse(res.json())).toEqual({ season: 2, fixtureCount: 12 });
    const [ended] = await db.select().from(seasons).where(eq(seasons.season, 1));
    expect(ended?.endedAt).not.toBeNull();
    expect(await db.select().from(clubs).where(eq(clubs.isBot, true))).toHaveLength(1);
  });

  it("1. ve 2. sezon iptal edilince yeni sezon yeniden 1 olur; son sezon kapanmaz", async () => {
    // Son sezonun durumu: transfer dönemleri (iptal anında yaz açık, eskisi bitmiş; açılmamış kış
    // dönemi iptalde silinir), sözleşme, arma işareti.
    await db
      .update(auctions)
      .set({ status: "closed" })
      .where(and(eq(auctions.season, 1), eq(auctions.kind, "summer")));
    const [summer2] = await db
      .update(auctions)
      .set({ status: "open" })
      .where(and(eq(auctions.season, 2), eq(auctions.kind, "summer")))
      .returning();
    expect((await cancel(2)).statusCode).toBe(200);
    expect(await plan()).toMatchObject({ season: 3, reusableFrom: 1, clubCount: 4 });
    expect(
      (await db.select().from(auctions).where(eq(auctions.season, 2))).map((w) => w.kind),
    ).toEqual(["summer"]);
    const club = humans[0]!;
    await db.update(clubs).set({ crestChangedSeason: 2 }).where(eq(clubs.id, club.id));
    const [contracted] = await db
      .select()
      .from(players)
      .where(and(eq(players.clubId, club.id), isNotNull(players.contractUntilSeason)))
      .orderBy(asc(players.id))
      .limit(1);
    expect(contracted!.contractUntilSeason).toBeGreaterThanOrEqual(2);
    expect(await shares(1)).toBe(3);
    expect(await shares(2)).toBe(4);

    const res = await start({ season: 1, bots: 0 });
    expect(res.statusCode).toBe(200);
    expect(StartSeasonResponseSchema.parse(res.json())).toEqual({ season: 1, fixtureCount: 12 });

    // Yalnızca yeni 1. sezon kalır; eski maçlar ve sezon kayıtları silindi.
    expect(await leagueFixtures(1)).toHaveLength(12);
    expect(await leagueFixtures(2)).toHaveLength(0);
    const rows = await db.select().from(seasons);
    expect(rows.map((r) => [r.season, r.cancelledAt, r.endedAt])).toEqual([[1, null, null]]);
    expect(await plan()).toMatchObject({ season: 2, reusableFrom: null });

    // 2. sezonun sezon sonu çalışmadı (yaş değişmedi); sözleşme kalan süresiyle kaydı.
    const [after] = await db.select().from(players).where(eq(players.id, contracted!.id));
    expect(after!.age).toBe(contracted!.age);
    expect(after!.contractUntilSeason).toBe(contracted!.contractUntilSeason! - 1);
    const [clubAfter] = await db.select().from(clubs).where(eq(clubs.id, club.id));
    expect(clubAfter!.crestChangedSeason).toBe(1);

    // Para kalır: son sezonun ortak geliri bu sezona sayılır, yeniden ödenmez.
    expect(await shares(1)).toBe(7);
    expect(await shares(2)).toBe(0);

    // Açık yaz dönemi sürer ve yeni sezonun olur; kış yeni takvimle kurulur.
    const windows = await db.select().from(auctions).orderBy(asc(auctions.kind));
    expect(windows.map((w) => [w.season, w.kind, w.status])).toEqual([
      [1, "summer", "open"],
      [1, "winter", "scheduled"],
    ]);
    expect(windows[0]!.id).toBe(summer2!.id);

    const [audit] = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "season.start"))
      .orderBy(desc(auditLog.id))
      .limit(1);
    expect(audit?.after).toMatchObject({ season: 1, reusedSeasons: [1, 2] });
  }, 60_000);
});

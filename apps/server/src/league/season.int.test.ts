import { createHash } from "node:crypto";
import { startingElevenStrength } from "@kagz/engine";
import {
  StandingsSchema,
  computeStandings,
  generateDoubleRoundRobin,
  type Fixture,
  type Standings,
} from "@kagz/shared";
import { asc, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { auditLog, clubs, facilities, fixtures, players, seasons, settings } from "../db/schema";
import {
  GENESIS_DIGEST,
  drawOrder,
  drawSeed,
  genesisDigest,
  seasonDigest,
} from "../domain/fixture-draw";
import { matchdayDates } from "../domain/matchdays";
import { HttpError } from "../http/errors";
import { runMatchday } from "../jobs/matchday";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { seedTestLeague, testConfig, type TestClub } from "../test/league";
import { startSeason } from "./service";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let humans: TestClub[];

const STARTS_ON = "2026-12-08"; // Salı
const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

describe.runIf(HAS_TEST_DB)("sezon, fikstür ve puan tablosu (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    humans = await seedTestLeague(db, 3);
    // Bu dosya ligin fikstürünü sınar; kupa ayrı testte (cup.int.test.ts). Maç günleri haftada iki
    // (varsayılan haftada bir, Cuma 22:00): devre arasının bir maç gününü atlaması da sınanır.
    await db.insert(settings).values([
      { key: "cup.enabled", value: false },
      { key: "league.matchdayCron", value: "0 21 * * 2,5" },
    ]);
    app = await buildApp({ db, config: testConfig });
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const get = (url: string) => app.inject({ method: "GET", url });
  const seasonFixtures = (season: number) =>
    db
      .select()
      .from(fixtures)
      .where(eq(fixtures.season, season))
      .orderBy(asc(fixtures.round), asc(fixtures.homeClubId));
  /** Kulübün A takım ilk 11 gücü. */
  const strengthOf = async (clubId: string) =>
    startingElevenStrength(
      await db
        .select({ position: players.position, currentAbility: players.currentAbility })
        .from(players)
        .where(sql`${players.clubId} = ${clubId} and ${players.squad} = 'first'`),
    );

  it("sezon başlamadan puan tablosu: bütün kulüpler sıfır puanla", async () => {
    const res = await get("/api/standings");
    expect(res.statusCode).toBe(200);
    const table = StandingsSchema.parse(res.json());
    expect(table.season).toBe(1);
    expect(table.rows.map((r) => r.clubId).sort()).toEqual(humans.map((h) => h.id).sort());
    expect(table.rows.every((r) => r.played === 0 && r.points === 0)).toBe(true);
    expect((await get("/api/fixtures")).json()).toEqual([]);
  });

  it("3 kulüple başlayan sezon 12 takıma botla tamamlanır; botlar ortalamanın 5 MY altında", async () => {
    const result = await startSeason(db, { startsOn: STARTS_ON, actor: null });
    expect(result).toMatchObject({ season: 1, fixtureCount: 132 });
    expect(result.botsCreated).toHaveLength(9);

    const all = await db.select().from(clubs);
    expect(all).toHaveLength(12);
    const bots = all.filter((c) => c.isBot);
    expect(bots.map((b) => b.name).sort()).toEqual([...result.botsCreated].sort());
    expect(bots.every((b) => b.ownerUserId === null)).toBe(true);

    const humanMean =
      (await Promise.all(humans.map((h) => strengthOf(h.id)))).reduce((s, v) => s + v, 0) / 3;
    for (const bot of bots) {
      const squad = await db.select().from(players).where(eq(players.clubId, bot.id));
      // 20 A takım oyuncusu + sezon başında kurulan 12 kişilik PAF kadrosu.
      expect(squad.filter((p) => p.squad === "first")).toHaveLength(20);
      expect(squad.filter((p) => p.squad === "paf")).toHaveLength(12);
      expect(Math.abs((await strengthOf(bot.id)) - (humanMean - 5))).toBeLessThan(1.5);
      const built = await db.select().from(facilities).where(eq(facilities.clubId, bot.id));
      expect(built.map((f) => f.type).sort()).toEqual(["academy", "stadium"]);
    }
  });

  it("fikstür: 22 hafta, herkes her hafta oynar, her eşleşme bir evde bir deplasmanda", async () => {
    const rows = await seasonFixtures(1);
    expect(rows).toHaveLength(132);
    const clubIds = (await db.select({ id: clubs.id }).from(clubs)).map((c) => c.id);
    for (let round = 1; round <= 22; round++) {
      const inRound = rows.filter((f) => f.round === round);
      expect(inRound).toHaveLength(6);
      expect(new Set(inRound.flatMap((f) => [f.homeClubId, f.awayClubId])).size).toBe(12);
    }
    const pairs = new Set(rows.map((f) => `${f.homeClubId}>${f.awayClubId}`));
    expect(pairs.size).toBe(132);
    for (const id of clubIds) {
      expect(rows.filter((f) => f.homeClubId === id)).toHaveLength(11);
      expect(rows.filter((f) => f.awayClubId === id)).toHaveLength(11);
    }
    expect(rows.every((f) => f.status === "scheduled")).toBe(true);
  });

  it("maçlar maç günlerine düşer (Salı ve Cuma 21:00 İstanbul)", async () => {
    const rows = await seasonFixtures(1);
    const dates = matchdayDates(STARTS_ON, "0 21 * * 2,5", "Europe/Istanbul", 22, {
      afterRound: 11,
      days: 4,
    });
    expect(dates[0]!.toISOString()).toBe("2026-12-08T18:00:00.000Z");
    for (const f of rows)
      expect(f.scheduledAt.toISOString()).toBe(dates[f.round - 1]!.toISOString());
    // Devre arası: 11. hafta Salı'ya düşer, Cuma atlanır; ikinci yarı bir hafta sonra başlar.
    expect(dates[11]!.getTime() - dates[10]!.getTime()).toBe(7 * 86_400_000);
    expect(dates[10]!.getTime() - dates[9]!.getTime()).toBeLessThan(5 * 86_400_000);
  });

  it("kura herkesçe yeniden hesaplanabilir; maç tohumları gizli, hash'leri kayıtlı", async () => {
    const rows = await seasonFixtures(1);
    const clubIds = (await db.select({ id: clubs.id }).from(clubs)).map((c) => c.id);
    const [season] = await db.select().from(seasons).where(eq(seasons.season, 1));
    // 1. sezonun kura tuzu rastgele (her sıfırlamada farklı kura) ve işlem kaydında yayımlanır.
    expect(season!.drawSalt).toMatch(/^[0-9a-f]{32}$/);
    const previous = genesisDigest(season!.drawSalt);
    const seed = drawSeed(1, clubIds, previous);
    expect(season).toMatchObject({ season: 1, startsOn: STARTS_ON, drawSeed: seed });

    const expected = generateDoubleRoundRobin(drawOrder(clubIds, seed));
    const key = (f: { round: number; home: string; away: string }) =>
      `${f.round}:${f.home}>${f.away}`;
    expect(
      rows.map((f) => key({ round: f.round, home: f.homeClubId, away: f.awayClubId })).sort(),
    ).toEqual(expected.map(key).sort());

    expect(new Set(rows.map((f) => f.seed)).size).toBe(132);
    for (const f of rows) expect(f.seedHash).toBe(sha256(f.seed));

    const [entry] = await db.select().from(auditLog).where(eq(auditLog.action, "season.start"));
    expect(entry).toMatchObject({ target: "1", actorUserId: null });
    expect(entry!.after).toMatchObject({
      season: 1,
      clubs: 12,
      rounds: 22,
      fixtures: 132,
      startsOn: STARTS_ON,
      firstMatchAt: "2026-12-08T18:00:00.000Z",
      drawSeed: seed,
      previousSeasonDigest: `${GENESIS_DIGEST}:${season!.drawSalt}`,
    });
    // Maç tohumları işlem kaydına ve fikstür listesine sızmaz.
    const publicText = JSON.stringify(entry) + (await get("/api/fixtures")).body;
    for (const f of rows.slice(0, 20)) expect(publicText).not.toContain(f.seed);
  });

  it("sezon sürerken yenisi başlatılamaz (409) ve hiçbir şey değişmez", async () => {
    await expect(startSeason(db, { startsOn: "2027-03-01", actor: null })).rejects.toMatchObject({
      status: 409,
      code: "season_in_progress",
    });
    await expect(startSeason(db, { startsOn: "2027-03-01", actor: null })).rejects.toBeInstanceOf(
      HttpError,
    );
    expect(await db.select().from(clubs)).toHaveLength(12);
    expect(await db.select().from(seasons)).toHaveLength(1);
  });

  it("maç oynanmadan puan tablosu kura sırasındadır", async () => {
    const clubIds = (await db.select({ id: clubs.id }).from(clubs)).map((c) => c.id);
    const [season] = await db.select().from(seasons).where(eq(seasons.season, 1));
    const table = (await get("/api/standings")).json<Standings>();
    expect(table.rows.map((r) => r.clubId)).toEqual(drawOrder(clubIds, season!.drawSeed));
  });

  it("iki hafta oynanınca puan tablosu ve fikstür listesi", async () => {
    const summary = await runMatchday(db, { upToRound: 2 });
    expect(summary.played).toHaveLength(12);

    const list = (await get("/api/fixtures")).json<Fixture[]>();
    expect(list).toHaveLength(132);
    expect(list.filter((f) => f.status === "played")).toHaveLength(12);
    expect(list.filter((f) => f.score !== null)).toHaveLength(12);
    expect((await get("/api/fixtures?round=1")).json()).toHaveLength(6);
    expect((await get(`/api/fixtures?clubId=${humans[0]!.id}`)).json<Fixture[]>()).toHaveLength(22);

    const res = await get("/api/standings");
    const table = StandingsSchema.parse(res.json());
    expect(table.rows).toHaveLength(12);
    expect(table.rows.map((r) => r.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(table.rows.every((r) => r.played === 2)).toBe(true);
    const prior = StandingsSchema.parse((await get("/api/standings?throughRound=1")).json());
    expect(prior.rows).toHaveLength(12);
    expect(prior.rows.every((r) => r.played === 1)).toBe(true);
    expect((await get("/api/standings?throughRound=0")).statusCode).toBe(400);
    for (let i = 1; i < table.rows.length; i++) {
      expect(table.rows[i]!.points).toBeLessThanOrEqual(table.rows[i - 1]!.points);
    }
    const goals = list.reduce((s, f) => s + (f.score ? f.score.home + f.score.away : 0), 0);
    expect(table.rows.reduce((s, r) => s + r.goalsFor, 0)).toBe(goals);
    // Sunucu shared'daki hesabı, sezonun kura sırasıyla kullanır.
    const clubIds = (await db.select({ id: clubs.id }).from(clubs)).map((c) => c.id);
    const [season] = await db.select().from(seasons).where(eq(seasons.season, 1));
    expect(table.rows).toEqual(computeStandings(drawOrder(clubIds, season!.drawSeed), list));
  }, 120_000);

  it("sezon bitince yeni sezon: kura önceki sezonun maç tohumlarına bağlı, bot eklenmez", async () => {
    // Kalan maçları oynanmış say (simülasyonsuz; puan tablosu skoru olmayan maçı saymaz).
    await db.execute(sql`update fixtures set status = 'played' where season = 1`);
    const seeds = (await seasonFixtures(1)).map((f) => f.seed);

    const result = await startSeason(db, { startsOn: "2027-03-02", actor: null });
    expect(result).toMatchObject({ season: 2, fixtureCount: 132, botsCreated: [] });
    const clubIds = (await db.select({ id: clubs.id }).from(clubs)).map((c) => c.id);
    expect(clubIds).toHaveLength(12);
    expect(result.drawSeed).toBe(drawSeed(2, clubIds, seasonDigest(seeds)));
    expect(result.drawSeed).not.toBe(drawSeed(2, clubIds, GENESIS_DIGEST));

    // Varsayılan artık 2. sezon; eski sezon `?season=1` ile.
    const now = (await get("/api/standings")).json<Standings>();
    expect(now.season).toBe(2);
    expect(now.rows.every((r) => r.played === 0)).toBe(true);
    const old = (await get("/api/standings?season=1")).json<Standings>();
    expect(old.season).toBe(1);
    expect(old.rows.every((r) => r.played === 2)).toBe(true);
    expect((await get("/api/standings?season=9")).statusCode).toBe(404);

    const current = (await get("/api/fixtures")).json<Fixture[]>();
    expect(current).toHaveLength(132);
    expect(current.every((f) => f.season === 2 && f.status === "scheduled")).toBe(true);
    const past = (await get("/api/fixtures?season=1")).json<Fixture[]>();
    expect(past).toHaveLength(132);
    expect(past.every((f) => f.season === 1)).toBe(true);
  });

  it("tek sayıda kulüp: bir bot daha eklenir, bay haftası olmaz", async () => {
    await db.execute(sql`update fixtures set status = 'played' where season = 2`);
    await seedTestLeague(db, 1, 3); // 13. kulüp
    const result = await startSeason(db, { startsOn: "2027-06-01", actor: null });
    expect(result.botsCreated).toHaveLength(1);
    expect(await db.select().from(clubs)).toHaveLength(14);
    const rows = await seasonFixtures(3);
    expect(rows).toHaveLength(14 * 13);
    expect(Math.max(...rows.map((f) => f.round))).toBe(26);
    for (let round = 1; round <= 26; round++) {
      expect(rows.filter((f) => f.round === round)).toHaveLength(7);
    }
  }, 120_000);
});

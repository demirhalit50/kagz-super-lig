import {
  ClubMuseumSchema,
  PlayerTeamOfWeekCountSchema,
  TeamOfWeekOverviewSchema,
} from "@kagz/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { matchEvents, matches, news } from "../db/schema";
import { teamOfWeekPicks } from "../db/schema-social";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { runDueTeamsOfWeek } from "./team-of-week";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let B: TestClub;
let played: string;
let cookie = "";
const DAY_MIN = 24 * 60;
const SHAPE = ["GK", "RB", "CB", "CB", "LB", "RM", "CM", "CM", "LM", "ST", "ST"];

describe.runIf(HAS_TEST_DB)("haftanın 11'i (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    app = await buildApp({ db, config: testConfig });
    cookie = await login(app, A.email);

    played = await addFixture(db, A.id, B.id, -2 * DAY_MIN, "played", 1);
    // 2. hafta oynanmadı: seçilmez.
    await addFixture(db, B.id, A.id, 5 * DAY_MIN, "scheduled", 2);
    const entries = (ids: readonly string[]) =>
      ids.map((playerId, slot) => ({
        slot,
        playerId,
        shirtNumber: null,
        name: "",
        position: SHAPE[slot]!,
      }));
    // A'nın oyuncuları 7.0–8.0, B'ninkiler 6.0–7.0. A'nın kalecisi 30. dakikada çıktı (yerine
    // A.first[11] girdi: 60 dakika, kaleci yerinde) ve 9 numara gol attı, 8 numara asist yaptı.
    const ratings = (club: TestClub, base: number) =>
      [...club.first.slice(0, 11), club.first[11]!].map((playerId, i) => ({
        playerId,
        rating: Math.round((base + i * 0.09) * 10) / 10,
      }));
    await db.insert(matches).values({
      fixtureId: played,
      homeScore: 1,
      awayScore: 0,
      stats: {} as never,
      lineups: { home: entries(A.first.slice(0, 11)), away: entries(B.first.slice(0, 11)) },
      ratings: { home: ratings(A, 7), away: ratings(B, 6).slice(0, 11) },
      engineInput: {},
      positions: [],
    });
    const ev = (seq: number, type: string, extra: Record<string, unknown>) => ({
      fixtureId: played,
      seq,
      t: seq * 60,
      minute: seq,
      type,
      side: "home" as const,
      snapshot: {} as never,
      ...extra,
    });
    await db
      .insert(matchEvents)
      .values([
        ev(30, "substitution", { playerId: A.first[11]!, targetPlayerId: A.first[0]! }),
        ev(50, "goal", { playerId: A.first[9]!, targetPlayerId: A.first[8]! }),
        ev(90, "fullTime", { side: null }),
      ]);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("biten hafta seçilir: 4-4-2, dakika sınırı, maçtaki yer; haber bir kez", async () => {
    expect(await runDueTeamsOfWeek(db, new Date())).toEqual(["1:-:1"]);
    const rows = await db.select().from(teamOfWeekPicks).orderBy(teamOfWeekPicks.slot);
    expect(rows).toHaveLength(11);
    expect(rows.map((r) => r.line)).toEqual([
      "GK",
      "DEF",
      "DEF",
      "DEF",
      "DEF",
      "MID",
      "MID",
      "MID",
      "MID",
      "FWD",
      "FWD",
    ]);
    // 30 dakika oynayan kaleci değil, yerine giren (60 dakika, kaleci yerinde) seçilir.
    expect(rows[0]).toMatchObject({ playerId: A.first[11], position: "GK", clubId: A.id });
    expect(rows.find((r) => r.playerId === A.first[9])).toMatchObject({ goals: 1, line: "FWD" });
    expect(rows.find((r) => r.playerId === A.first[8])).toMatchObject({ assists: 1, line: "MID" });
    expect(rows.every((r) => r.clubId === A.id)).toBe(true);

    const items = await db.select().from(news).where(eq(news.title, "1. haftanın 11'i"));
    expect(items).toHaveLength(1);
    expect(items[0]!.body).toContain("4-4-2");

    // İkinci çalışma bir şey yazmaz.
    expect(await runDueTeamsOfWeek(db, new Date())).toEqual([]);
    expect(await db.select().from(news).where(eq(news.title, "1. haftanın 11'i"))).toHaveLength(1);
  });

  it("uçlar: hafta listesi, oyuncu sayacı, müze sayacı", async () => {
    const get = async (url: string) => {
      const res = await app.inject({ method: "GET", url, headers: { cookie } });
      expect(res.statusCode).toBe(200);
      return res.json();
    };
    expect((await app.inject({ method: "GET", url: "/api/team-of-week" })).statusCode).toBe(401);
    const overview = TeamOfWeekOverviewSchema.parse(await get("/api/team-of-week"));
    expect(overview.weeks).toHaveLength(1);
    expect(overview.weeks[0]).toMatchObject({ season: 1, round: 1, division: null });
    expect(overview.weeks[0]!.picks).toHaveLength(11);

    const count = PlayerTeamOfWeekCountSchema.parse(
      await get(`/api/players/${A.first[9]}/team-of-week`),
    );
    expect(count).toEqual({ playerId: A.first[9], count: 1 });

    const museum = ClubMuseumSchema.parse(await get(`/api/clubs/${A.id}/museum`));
    expect(museum.teamOfWeekPicks).toBe(11);
  });
});

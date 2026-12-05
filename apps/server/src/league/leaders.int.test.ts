import { countGoalsAndAssists, SeasonLeadersSchema } from "@kagz/shared";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { fixtures, matchEvents } from "../db/schema";
import { runMatchday } from "../jobs/matchday";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, seedTestLeague, testConfig, type TestClub } from "../test/league";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let B: TestClub;

describe.runIf(HAS_TEST_DB)("gol ve asist krallığı (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    app = await buildApp({ db, config: testConfig });
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const leaders = async () => {
    const res = await app.inject({ method: "GET", url: "/api/leaders" });
    expect(res.statusCode).toBe(200);
    return SeasonLeadersSchema.parse(res.json());
  };

  it("yalnızca oynanmış lig maçları sayılır; sıralama ve oynanan maç doğru", async () => {
    const empty = await leaders();
    expect(empty).toMatchObject({ season: 1, division: null, scorers: [], assists: [] });

    const ids = [];
    for (let i = 0; i < 4; i++)
      ids.push(await addFixture(db, A.id, B.id, -10 + i, "scheduled", i + 1));
    expect((await runMatchday(db)).played).toHaveLength(4);
    // Biri kupa maçı sayılır: krallığa girmez.
    const [league, cupMatch] = [ids.slice(0, 3), ids[3]!];
    await db.update(fixtures).set({ competition: "cup" }).where(eq(fixtures.id, cupMatch));

    const events = await db
      .select({
        fixtureId: matchEvents.fixtureId,
        type: matchEvents.type,
        playerId: matchEvents.playerId,
        targetPlayerId: matchEvents.targetPlayerId,
      })
      .from(matchEvents)
      .where(
        and(inArray(matchEvents.fixtureId, league), inArray(matchEvents.type, ["goal", "ownGoal"])),
      )
      .orderBy(asc(matchEvents.fixtureId), asc(matchEvents.seq));
    const goals = new Map<string, number>();
    for (const id of league) {
      for (const [p, n] of countGoalsAndAssists(events.filter((e) => e.fixtureId === id)).goals) {
        goals.set(p, (goals.get(p) ?? 0) + n);
      }
    }

    const out = await leaders();
    const top = Math.max(0, ...goals.values());
    if (top === 0) {
      expect(out.scorers).toEqual([]);
      return;
    }
    expect(out.scorers[0]!.value).toBe(top);
    for (const s of out.scorers) {
      expect(s.value).toBe(goals.get(s.playerId));
      expect([A.id, B.id]).toContain(s.clubId);
      expect(s.matches).toBeGreaterThanOrEqual(1);
      expect(s.matches).toBeLessThanOrEqual(3);
    }
    for (let i = 1; i < out.scorers.length; i++) {
      expect(out.scorers[i - 1]!.value).toBeGreaterThanOrEqual(out.scorers[i]!.value);
    }
  });

  it("olmayan sezon 404", async () => {
    const res = await app.inject({ method: "GET", url: "/api/leaders?season=99" });
    expect(res.statusCode).toBe(404);
  });
});

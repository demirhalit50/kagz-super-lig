import { GoalOfWeekOverviewSchema, GoalOfWeekSchema, type GoalOfWeekOverview } from "@kagz/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { hashPassword } from "../auth/password";
import type { Db } from "../db/client";
import { fixtures, matchEvents, news, users } from "../db/schema";
import { goalOfWeekResults } from "../db/schema-social";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import {
  TEST_PASSWORD,
  addFixture,
  login,
  seedTestLeague,
  testConfig,
  type TestClub,
} from "../test/league";
import { closeDueGoalOfWeeks } from "./goal-of-week";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let B: TestClub;
let C: TestClub;
let played: string;
let nextWeek: string;
const cookies: Record<"A" | "B" | "guest", string> = { A: "", B: "", guest: "" };
const GUEST = "misafir-gotw@test.local";
const DAY_MIN = 24 * 60;

describe.runIf(HAS_TEST_DB)("haftanın golü (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
    await db.insert(users).values({
      email: GUEST,
      passwordHash: await hashPassword(TEST_PASSWORD),
      displayName: "Misafir",
      role: "guest",
    });
    app = await buildApp({ db, config: testConfig });
    cookies.A = await login(app, A.email);
    cookies.B = await login(app, B.email);
    cookies.guest = await login(app, GUEST);

    // İki hafta önce oynanmış A–B; gelecek hafta C–A.
    played = await addFixture(db, A.id, B.id, -14 * DAY_MIN, "played", 1);
    nextWeek = await addFixture(db, C.id, A.id, 7 * DAY_MIN, "scheduled", 2);
    const e = (seq: number, type: string, side: "home" | "away", extra = {}) => ({
      fixtureId: played,
      seq,
      t: seq * 30,
      minute: seq,
      type,
      side,
      playerId: side === "home" ? A.first[9]! : B.first[9]!,
      snapshot: {} as never,
      ...extra,
    });
    await db.insert(matchEvents).values([
      e(10, "shot", "home"),
      e(11, "goal", "home", { difficulty: 80, targetPlayerId: A.first[8]! }),
      e(20, "shot", "away"),
      e(21, "goal", "away", { difficulty: 60 }),
      // Penaltı golü ve kendi kalesine gol aday olamaz.
      e(30, "penalty", "away"),
      e(31, "shot", "away"),
      e(32, "goal", "away", { difficulty: 95 }),
      e(40, "ownGoal", "home"),
      e(41, "goal", "away", { playerId: A.first[3]! }),
    ]);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const overview = async (who: keyof typeof cookies): Promise<GoalOfWeekOverview> => {
    const res = await app.inject({
      method: "GET",
      url: "/api/goal-of-week",
      headers: { cookie: cookies[who] },
    });
    expect(res.statusCode).toBe(200);
    return GoalOfWeekOverviewSchema.parse(res.json());
  };
  const vote = (who: keyof typeof cookies, candidateId: string, week = 1) =>
    app.inject({
      method: "POST",
      url: "/api/goal-of-week/votes",
      headers: { cookie: cookies[who] },
      payload: { season: 1, week, candidateId },
    });
  const aGoal = () => `${played}-11`;
  const bGoal = () => `${played}-21`;

  it("giriş ister; adaylar zorluğa göre, penaltı ve kendi kalesine gol yok, oylar gizli", async () => {
    expect((await app.inject({ method: "GET", url: "/api/goal-of-week" })).statusCode).toBe(401);
    const { current, winners } = await overview("A");
    expect(winners).toEqual([]);
    expect(current).toMatchObject({
      season: 1,
      week: 1,
      status: "open",
      myVoteId: null,
      winnerId: null,
      totalVotes: null,
    });
    expect(current!.closesAt).toBe(
      (
        await db.select().from(fixtures).where(eq(fixtures.id, nextWeek))
      )[0]!.scheduledAt.toISOString(),
    );
    expect(current!.candidates.map((c) => [c.id, c.difficulty, c.clubId])).toEqual([
      [aGoal(), 80, A.id],
      [bGoal(), 60, B.id],
    ]);
    expect(current!.candidates[0]).toMatchObject({
      competition: "league",
      opponentClubId: B.id,
      minute: 11,
      votes: null,
    });
    expect(current!.candidates[0]!.assistName).not.toBeNull();
  });

  it("kendi golüne oy yok; oy değiştirilebilir; misafir oy verir; sayılar açıkken gizli", async () => {
    const own = await vote("A", aGoal());
    expect(own.statusCode).toBe(409);
    expect(own.json().error.code).toBe("own_club_goal");
    expect((await vote("A", `${played}-32`)).json().error.code).toBe("not_candidate");
    expect((await vote("A", bGoal(), 9)).statusCode).toBe(404);

    const ok = await vote("A", bGoal());
    expect(ok.statusCode).toBe(200);
    const week = GoalOfWeekSchema.parse(ok.json());
    expect(week.myVoteId).toBe(bGoal());
    expect(week.totalVotes).toBeNull();
    expect(week.candidates.every((c) => c.votes === null)).toBe(true);

    expect((await vote("B", aGoal())).statusCode).toBe(200);
    expect((await vote("guest", bGoal())).statusCode).toBe(200);
    expect((await vote("guest", aGoal())).statusCode).toBe(200);
    expect((await overview("guest")).current!.myVoteId).toBe(aGoal());
  });

  it("sonraki haftanın ilk maçı kilitlenince kapanır: sayılar açılır, kazanan ve tek haber", async () => {
    await db.update(fixtures).set({ status: "locked" }).where(eq(fixtures.id, nextWeek));
    const late = await vote("B", bGoal());
    expect(late.statusCode).toBe(409);
    expect(late.json().error.code).toBe("voting_closed");

    const { current, winners } = await overview("A");
    expect(current).toMatchObject({ status: "closed", winnerId: aGoal(), totalVotes: 3 });
    expect(current!.candidates.map((c) => c.votes)).toEqual([2, 1]);
    expect(winners.map((w) => [w.week, w.candidate.id])).toEqual([[1, aGoal()]]);

    const now = new Date();
    expect(await closeDueGoalOfWeeks(db, now)).toEqual(["1:1"]);
    expect(await closeDueGoalOfWeeks(db, now)).toEqual([]);
    const rows = await db.select().from(news).where(eq(news.fixtureId, played));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "headline", clubIds: [A.id], playerIds: [A.first[9]] });
    expect(rows[0]!.title).toContain("Haftanın golü");
  });

  it("donan sonuç maç olayları sonradan değişse de aynı kalır", async () => {
    await db.delete(matchEvents).where(eq(matchEvents.fixtureId, played));
    const { current } = await overview("B");
    expect(current).toMatchObject({ status: "closed", winnerId: aGoal(), totalVotes: 3 });
    expect(current!.myVoteId).toBe(aGoal());
    expect(await db.select().from(goalOfWeekResults)).toHaveLength(1);
  });
});

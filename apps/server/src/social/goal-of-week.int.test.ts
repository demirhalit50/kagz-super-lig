import { GoalOfWeekOverviewSchema, GoalOfWeekSchema, type GoalOfWeekOverview } from "@kagz/shared";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { hashPassword } from "../auth/password";
import type { Db } from "../db/client";
import { awardCandidates, fixtures, matchEvents, matches, news, users } from "../db/schema";
import { goalOfWeekResults } from "../db/schema-social";
import { runDueAwards } from "../league/awards";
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

  it("haftanın en sert şutu: isabetli en hızlı şut; auta giden, kafa ve kupa maçı giremez", async () => {
    const ball = (x: number) => ({ ball: [x, 340] }) as never;
    const e = (seq: number, type: string, side: "home" | "away", extra = {}) => ({
      fixtureId: played,
      seq,
      t: seq * 30,
      minute: seq,
      type,
      side,
      playerId: side === "home" ? A.first[9]! : B.first[9]!,
      snapshot: ball(500),
      ...extra,
    });
    await db
      .insert(matchEvents)
      .values([
        e(50, "shot", "home", { shotKind: "foot", snapshot: ball(700) }),
        e(51, "miss", "home"),
        e(52, "shot", "home", { shotKind: "foot", snapshot: ball(850) }),
        e(53, "save", "away"),
        e(54, "shot", "away", { shotKind: "foot", snapshot: ball(250) }),
        e(55, "save", "home"),
        e(56, "shot", "home", { shotKind: "header", snapshot: ball(960) }),
        e(57, "save", "away"),
      ]);
    // Maçın kaydı değişti: önbellek anahtarı maçların bitiş anıdır.
    await db.insert(matches).values({
      fixtureId: played,
      homeScore: 2,
      awayScore: 2,
      stats: {} as never,
      lineups: {} as never,
      engineInput: {},
      positions: [],
    });
    const { hardestShot } = await overview("A");
    expect(hardestShot).toMatchObject({
      week: 1,
      fixtureId: played,
      clubId: B.id,
      opponentClubId: A.id,
      playerId: B.first[9],
      outcome: "save",
      minute: 55,
      meters: 25,
    });
    expect(await overview("B")).toMatchObject({ hardestShot });
    await db.update(fixtures).set({ competition: "cup" }).where(eq(fixtures.id, played));
    expect((await overview("A")).hardestShot).toBeNull();
    await db.update(fixtures).set({ competition: "league" }).where(eq(fixtures.id, played));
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

  it("sezonun son haftası lig bitince kapanır: oy yok, en zor gol kazanır, Puskás adayı olur", async () => {
    // Son lig maç günü oynandı; sonrasında kurulan play-off beklenmez.
    await db.update(fixtures).set({ status: "played" }).where(eq(fixtures.id, nextWeek));
    const playoff = await addFixture(db, A.id, C.id, 8 * DAY_MIN, "scheduled", 3);
    await db.update(fixtures).set({ competition: "playoff" }).where(eq(fixtures.id, playoff));
    const e = (seq: number, side: "home" | "away", playerId: string, difficulty: number) => ({
      fixtureId: nextWeek,
      seq,
      t: seq * 30,
      minute: seq,
      type: "goal",
      side,
      playerId,
      difficulty,
      snapshot: {} as never,
    });
    await db
      .insert(matchEvents)
      .values([e(5, "home", C.first[9]!, 55), e(7, "away", A.first[7]!, 75)]);
    const lastGoal = `${nextWeek}-7`;

    const { current } = await overview("B");
    expect(current).toMatchObject({
      week: 2,
      status: "closed",
      winnerId: lastGoal,
      totalVotes: 0,
      closesAt: null,
    });
    const late = await vote("B", lastGoal, 2);
    expect(late.statusCode).toBe(409);
    expect(late.json().error.code).toBe("voting_closed");

    // Maç günü işinde bu adım ödül adımından önce çalışır: Puskás adayları son haftayı da görür.
    const now = new Date();
    expect(await closeDueGoalOfWeeks(db, now)).toEqual(["1:2"]);
    const [frozen] = await db
      .select()
      .from(goalOfWeekResults)
      .where(and(eq(goalOfWeekResults.season, 1), eq(goalOfWeekResults.week, 2)));
    expect(frozen).toMatchObject({ winnerId: lastGoal, totalVotes: 0, closesAt: null });
    expect((await runDueAwards(db, now)).opened).toEqual([1]);
    const puskas = await db
      .select()
      .from(awardCandidates)
      .where(and(eq(awardCandidates.season, 1), eq(awardCandidates.kind, "puskas")))
      .orderBy(awardCandidates.position);
    expect(puskas.map((c) => [c.playerId, c.goal?.week])).toEqual([
      [A.first[9], 1],
      [A.first[7], 2],
    ]);
  });
});

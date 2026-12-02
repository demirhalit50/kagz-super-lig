import { autoPickTactic } from "@kagz/engine";
import {
  DEFAULT_INSTRUCTIONS,
  OpponentAnalysisSchema,
  type Formation,
  type MatchDetail,
  type TeamInstructions,
} from "@kagz/shared";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { fixtures, players, tactics } from "../db/schema";
import { runMatchday } from "../jobs/matchday";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, login, seedTestLeague, testConfig, type TestClub } from "../test/league";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let B: TestClub;
let C: TestClub;
let cookieA: string;
let cookieB: string;
let cookieC: string;

const MINUTE = 60_000;
const get = (url: string, cookie?: string) =>
  app.inject({ method: "GET", url, headers: cookie ? { cookie } : {} });

/** B'nin taktiğini verilen formasyon ve talimatlarla kaydeder. */
async function setTactic(formation: Formation, instructions: TeamInstructions): Promise<void> {
  const squad = await db
    .select()
    .from(players)
    .where(and(eq(players.clubId, B.id), eq(players.squad, "first")));
  const tactic = autoPickTactic(
    squad.map((p) => ({ id: p.id, position: p.position, currentAbility: p.currentAbility })),
    formation,
    instructions,
  );
  await db
    .insert(tactics)
    .values({ clubId: B.id, tactic })
    .onConflictDoUpdate({ target: tactics.clubId, set: { tactic, updatedAt: new Date() } });
}

/** B'nin maçlarında oynadığı planlar (eskiden yeniye). */
const PLANS: { formation: Formation; instructions: TeamInstructions }[] = [
  { formation: "4-4-2", instructions: { ...DEFAULT_INSTRUCTIONS, pressing: 1 } },
  {
    formation: "4-3-3",
    instructions: { ...DEFAULT_INSTRUCTIONS, pressing: 5, onLoss: "press", offsideTrap: true },
  },
  {
    formation: "4-2-3-1",
    instructions: { ...DEFAULT_INSTRUCTIONS, mentality: 4, finalThird: "cross" },
  },
  {
    formation: "4-3-3",
    instructions: { ...DEFAULT_INSTRUCTIONS, defensiveLine: 5, finalThird: "throughBall" },
  },
];

describe.runIf(HAS_TEST_DB)("rakip analizi (gerçek veritabanı)", () => {
  let played: string[];

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
    app = await buildApp({ db, config: testConfig });
    cookieA = await login(app, A.email);
    cookieB = await login(app, B.email);
    cookieC = await login(app, C.email);

    // B dört maç oynar (ikisi evinde, ikisi deplasmanda); her maçtan önce planını değiştirir.
    played = [];
    for (const [i, plan] of PLANS.entries()) {
      await setTactic(plan.formation, plan.instructions);
      const home = i % 2 === 0;
      const id = await addFixture(
        db,
        home ? B.id : C.id,
        home ? C.id : B.id,
        -(PLANS.length - i) * 60,
        "scheduled",
        i + 1,
      );
      const summary = await runMatchday(db);
      expect(summary.played.map((p) => p.fixtureId)).toEqual([id]);
      played.push(id);
    }
    // A'nın sıradaki maçı B ile; B'nin o maç için planı (henüz gizli) yine değişik.
    await setTactic("5-3-2", { ...DEFAULT_INSTRUCTIONS, mentality: 1 });
    await addFixture(db, A.id, B.id, 3 * 24 * 60, "scheduled", 9);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("sıradaki rakibin son 3 maçı: formasyon, skor ve o maçtaki talimatlar (yeniden eskiye)", async () => {
    const res = await get(`/api/clubs/${A.id}/opponent-analysis`, cookieA);
    expect(res.statusCode).toBe(200);
    const analysis = OpponentAnalysisSchema.parse(res.json());
    expect(analysis.opponentClubId).toBe(B.id);
    // Dört maçtan son üçü; en eski maç (4-4-2, pres 1) listede yok.
    expect(analysis.matches.map((m) => m.fixtureId)).toEqual([played[3], played[2], played[1]]);

    for (const [k, m] of analysis.matches.entries()) {
      const index = 3 - k;
      const plan = PLANS[index]!;
      expect(m.formation).toBe(plan.formation);
      expect(m.instructions).toEqual(plan.instructions);
      expect(m.home).toBe(index % 2 === 0);
      expect(m.againstClubId).toBe(C.id);

      // Skor rakibin gözünden; maç raporuyla aynı.
      const detail = (await get(`/api/matches/${m.fixtureId}`, cookieA)).json<MatchDetail>();
      const score = detail.fixture.score!;
      expect(m.score).toEqual(
        m.home
          ? { for: score.home, against: score.away }
          : { for: score.away, against: score.home },
      );
      expect(m.playedAt).toBe(detail.fixture.scheduledAt);
    }
    // Sıradaki maçın planı (5-3-2) hiçbir yerde görünmez.
    expect(res.body).not.toContain("5-3-2");
  });

  it("yalnızca kulübün sahibi görür; sıradaki maçı olmayan kulüpte null", async () => {
    expect((await get(`/api/clubs/${A.id}/opponent-analysis`)).statusCode).toBe(401);
    expect((await get(`/api/clubs/${A.id}/opponent-analysis`, cookieB)).statusCode).toBe(403);
    expect((await get(`/api/clubs/${B.id}/opponent-analysis`, cookieA)).statusCode).toBe(403);
    expect(
      (await get("/api/clubs/00000000-0000-4000-8000-000000000000/opponent-analysis", cookieA))
        .statusCode,
    ).toBe(404);

    // B'nin sıradaki rakibi A: A hiç maç oynamadı, liste boş.
    const mine = await get(`/api/clubs/${B.id}/opponent-analysis`, cookieB);
    expect(OpponentAnalysisSchema.parse(mine.json())).toEqual({
      opponentClubId: A.id,
      matches: [],
    });
    // C'nin sıradaki maçı yok.
    const none = await get(`/api/clubs/${C.id}/opponent-analysis`, cookieC);
    expect(none.statusCode).toBe(200);
    expect(none.json()).toBeNull();
  });

  it("yayındaki maçın girdisi analizde görünmez; yayın bitince görünür", async () => {
    await setTactic("3-5-2", { ...DEFAULT_INSTRUCTIONS, tempo: 5, onLoss: "regroup" });
    const id = await addFixture(db, B.id, C.id, 30, "scheduled", 5);
    const kickoff = (
      await db.select().from(fixtures).where(eq(fixtures.id, id))
    )[0]!.scheduledAt.getTime();
    const start = await runMatchday(db, { now: new Date(kickoff - MINUTE), broadcast: true });
    expect(start.started).toEqual([id]);

    const during = OpponentAnalysisSchema.parse(
      (await get(`/api/clubs/${A.id}/opponent-analysis`, cookieA)).json(),
    );
    expect(during.matches.map((m) => m.fixtureId)).toEqual([played[3], played[2], played[1]]);

    await runMatchday(db, { now: new Date(kickoff + 180 * MINUTE), broadcast: true });
    const after = OpponentAnalysisSchema.parse(
      (await get(`/api/clubs/${A.id}/opponent-analysis`, cookieA)).json(),
    );
    expect(after.matches.map((m) => m.fixtureId)).toEqual([id, played[3], played[2]]);
    expect(after.matches[0]).toMatchObject({
      formation: "3-5-2",
      home: true,
      instructions: { tempo: 5, onLoss: "regroup" },
    });
  });
});

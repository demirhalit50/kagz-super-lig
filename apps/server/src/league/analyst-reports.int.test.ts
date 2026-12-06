import { AnalystMatchReportSchema, AnalystOpponentReportSchema } from "@kagz/shared";
import { eq, inArray, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { analysts, matchInputs, tactics } from "../db/schema";
import { runMatchday } from "../jobs/matchday";
import { SETTINGS } from "../settings/defaults";
import { analystCounterBonus } from "./analyst-effects";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, login, seedTestLeague, testConfig, type TestClub } from "../test/league";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let B: TestClub;
let cookieA: string;
let cookieB: string;
const played: string[] = [];

const setAnalyst = (matchReading: number, opponentScouting: number, observation: number) =>
  db
    .update(analysts)
    .set({ attributes: { matchReading, opponentScouting, observation } })
    .where(eq(analysts.clubId, A.id));

describe.runIf(HAS_TEST_DB)("analist raporları (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    app = await buildApp({ db, config: testConfig });
    cookieA = await login(app, A.email);
    cookieB = await login(app, B.email);
    for (let i = 0; i < 3; i++)
      played.push(await addFixture(db, A.id, B.id, -10 + i, "scheduled", i + 1));
    expect((await runMatchday(db)).played).toHaveLength(3);
    await addFixture(db, B.id, A.id, 48, "scheduled", 4);
    await db.insert(analysts).values({
      clubId: A.id,
      firstName: "Deniz",
      lastName: "Analiz",
      age: 40,
      attributes: { matchReading: 5, opponentScouting: 5, observation: 5 },
      salary: 100_000,
      contractUntilSeason: 2,
    });
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const report = (clubId: string, fixtureId: string, cookie: string) =>
    app.inject({
      method: "GET",
      url: `/api/clubs/${clubId}/analyst/reports/${fixtureId}`,
      headers: { cookie },
    });
  const opponent = (clubId: string, cookie: string) =>
    app.inject({
      method: "GET",
      url: `/api/clubs/${clubId}/analyst/opponent`,
      headers: { cookie },
    });

  it("yalnızca sahibine; analisti olmayana null", async () => {
    expect((await report(A.id, played[0]!, cookieB)).statusCode).toBe(403);
    const none = await report(B.id, played[0]!, cookieB);
    expect(none.statusCode).toBe(200);
    expect(none.json()).toBeNull();
    expect((await opponent(B.id, cookieB)).json()).toBeNull();
  });

  it("maç sonu raporu Maç okumaya göre derinleşir", async () => {
    await setAnalyst(5, 5, 5);
    const low = AnalystMatchReportSchema.parse((await report(A.id, played[0]!, cookieA)).json());
    expect(low.level).toBe(1);
    expect(low.summary).toMatch(/^\d+-\d+ /);
    expect(low.best).not.toBeNull();
    expect(low).toMatchObject({ goalsFor: null, tired: null, worked: null, suggestion: null });

    await setAnalyst(20, 5, 5);
    const high = AnalystMatchReportSchema.parse((await report(A.id, played[0]!, cookieA)).json());
    expect(high.level).toBe(3);
    expect(high.goalsFor).not.toBeNull();
    expect(high.goalsAgainst).not.toBeNull();
    expect(high.tired).not.toBeNull();
    expect(high.incidents).not.toBeNull();
    expect(high.worked).not.toBeNull();
    expect(high.didntWork).not.toBeNull();
    expect(typeof high.suggestion).toBe("string");
  });

  it("rakip raporu: son maçlardan dizilim; Gözlem kayıtlı taktikten bilgi açar", async () => {
    await setAnalyst(5, 5, 5);
    const low = AnalystOpponentReportSchema.parse((await opponent(A.id, cookieA)).json());
    expect(low).toMatchObject({
      opponentClubId: B.id,
      level: 1,
      weakFlank: null,
      counterSuggestion: null,
    });
    expect(low.formation).not.toBeNull();
    expect(low.dangerousPlayer).not.toBeNull();

    await setAnalyst(5, 20, 20);
    const high = AnalystOpponentReportSchema.parse((await opponent(A.id, cookieA)).json());
    expect(high.level).toBe(3);
    expect(typeof high.counterSuggestion).toBe("string");
    const [saved] = await db.select().from(tactics).where(eq(tactics.clubId, B.id));
    if (saved) {
      expect(Object.keys(high.revealed.instructions)).toHaveLength(5);
      expect(high.revealed.roles).toHaveLength(6);
      expect(high.revealed.hiddenLeft).toBe(5);
      expect(Object.keys(low.revealed.instructions)).toHaveLength(1);
      expect(low.revealed.roles).toHaveLength(0);
    } else {
      expect(high.revealed).toEqual({ instructions: {}, roles: [], hiddenLeft: 0 });
    }
  });

  it("karşı taktik çarpanı: yalnızca analist varken ve doğru karşı taktikte; Rakip analiziyle orantılı", async () => {
    // B son maçlarda yüksek hat oynadı (B deplasmandaydı).
    await db
      .update(matchInputs)
      .set({
        input: sql`jsonb_set(${matchInputs.input}, '{away,tactic,instructions,defensiveLine}', '5')`,
      })
      .where(inArray(matchInputs.fixtureId, played));
    const mid = {
      mentality: 3,
      pressing: 3,
      defensiveLine: 3,
      tempo: 3,
      width: 3,
      passingStyle: 3,
    };
    const later = new Date(Date.now() + 365 * 24 * 3_600_000);
    await setAnalyst(5, 20, 5);
    expect(await analystCounterBonus(db, A.id, B.id, { ...mid, passingStyle: 5 }, later)).toBe(
      SETTINGS["analyst.counterBonusMax"].default,
    );
    expect(await analystCounterBonus(db, A.id, B.id, mid, later)).toBe(0);
    await setAnalyst(5, 10, 5);
    expect(await analystCounterBonus(db, A.id, B.id, { ...mid, passingStyle: 5 }, later)).toBe(
      SETTINGS["analyst.counterBonusMax"].default / 2,
    );
    // Analisti olmayan B için hep 0.
    expect(await analystCounterBonus(db, B.id, A.id, { ...mid, width: 5 }, later)).toBe(0);
  });
});

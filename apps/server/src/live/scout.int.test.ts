import {
  LiveScoutSchema,
  LiveTacticStatusSchema,
  TEAM_INSTRUCTION_REVEAL_ORDER,
  type LiveScout,
  type MatchInput,
  type Tactic,
  type TeamInstructions,
} from "@kagz/shared";
import { asc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { analysts, fixtures, matchEvents, matchInputs } from "../db/schema";
import { revealTactic } from "../domain/analyst-report";
import { runMatchday } from "../jobs/matchday";
import { SETTINGS } from "../settings/defaults";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, login, seedTestLeague, testConfig, type TestClub } from "../test/league";

/**
 * Maç içi danışman (GAME_DESIGN › Analist › Maç içi danışman): analist rakibin o an geçerli
 * taktiğini Gözlem'i kadar görür; yalnızca maçın menajeri, yalnızca yayının saatine kadar.
 */

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let B: TestClub;
let C: TestClub;
let D: TestClub;
let cookieA: string;
let cookieB: string;
let cookieC: string;
let matchAB: string;
let matchCD: string;
let kickoff: number;
let clock = Date.now();
let analystA: string;

const MINUTE = 60_000;
const at = (msAfterKickoff: number) => {
  clock = kickoff + msAfterKickoff;
  return new Date(clock);
};
const observationRules = () => SETTINGS["analyst.observation"].default;

/** Senaryolar: aynı talimatın asıldan farklı değerleri (hangisi devreye girerse görünsün). */
const scenarioValues = (base: number) => [1, 2, 4, 5].filter((v) => v !== base);

describe.runIf(HAS_TEST_DB)("maç içi danışman (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C, D] = (await seedTestLeague(db, 4)) as [TestClub, TestClub, TestClub, TestClub];
    app = await buildApp({ db, config: testConfig, now: () => new Date(clock), liveTickMs: 0 });
    cookieA = await login(app, A.email);
    cookieB = await login(app, B.email);
    cookieC = await login(app, C.email);

    // D'nin kayıtlı taktiğinde skora göre senaryolar: maçın bir anında biri mutlaka devreye girer
    // (önde, geride ya da son 15 dakikada berabere). Taktik maçtan önce kilitlendiği için maç
    // eklenmeden kaydedilir.
    const cookieD = await login(app, D.email);
    const got = await app.inject({
      method: "GET",
      url: `/api/clubs/${D.id}/tactic`,
      headers: { cookie: cookieD },
    });
    const base = (got.json() as { matchTactic: { tactic: Tactic } }).matchTactic.tactic;
    const [win, lose, late] = scenarioValues(base.instructions.mentality);
    const saved = await app.inject({
      method: "PUT",
      url: `/api/clubs/${D.id}/tactic`,
      headers: { cookie: cookieD },
      payload: {
        ...base,
        scenarios: {
          winning: { mentality: win },
          losing: { mentality: lose },
          drawingLate: { mentality: late },
        },
      },
    });
    expect(saved.statusCode).toBe(200);

    matchAB = await addFixture(db, A.id, B.id, 30);
    matchCD = await addFixture(db, C.id, D.id, 30);
    kickoff = (
      await db.select().from(fixtures).where(eq(fixtures.id, matchAB))
    )[0]!.scheduledAt.getTime();

    const [a] = await db
      .insert(analysts)
      .values({
        clubId: A.id,
        firstName: "Deniz",
        lastName: "Gözcü",
        age: 40,
        attributes: { matchReading: 10, opponentScouting: 10, observation: 4 },
        salary: 100_000,
        contractUntilSeason: 2,
      })
      .returning();
    analystA = a!.id;
    await db.insert(analysts).values({
      clubId: C.id,
      firstName: "Ece",
      lastName: "Gözlem",
      age: 35,
      attributes: { matchReading: 10, opponentScouting: 10, observation: 4 },
      salary: 100_000,
      contractUntilSeason: 2,
    });

    await runMatchday(db, { now: at(-30 * MINUTE), broadcast: true });
    const summary = await runMatchday(db, { now: at(-MINUTE), broadcast: true });
    expect([...summary.started].sort()).toEqual([matchAB, matchCD].sort());
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const scout = (fixtureId: string, cookie?: string) =>
    app.inject({
      method: "GET",
      url: `/api/matches/${fixtureId}/live/scout`,
      headers: cookie ? { cookie } : {},
    });
  const ok = async (fixtureId: string, cookie: string): Promise<LiveScout> => {
    const res = await scout(fixtureId, cookie);
    expect(res.statusCode).toBe(200);
    return LiveScoutSchema.parse(res.json());
  };
  const input = async (fixtureId: string): Promise<MatchInput> =>
    (await db.select().from(matchInputs).where(eq(matchInputs.fixtureId, fixtureId)))[0]!.input;
  const setObservation = (observation: number) =>
    db
      .update(analysts)
      .set({ attributes: { matchReading: 10, opponentScouting: 10, observation } })
      .where(eq(analysts.id, analystA));
  const matchSeconds = async (fixtureId: string) => {
    const r = await app.liveRooms.open(fixtureId);
    if (typeof r === "string") throw new Error(r);
    return app.liveRooms.clock(r).matchSeconds;
  };

  it("yalnızca maçın menajerleri; analisti olmayana yalnızca kurallar", async () => {
    at(MINUTE);
    expect((await scout(matchAB)).statusCode).toBe(401);
    const spectator = await scout(matchAB, cookieC);
    expect(spectator.statusCode).toBe(403);
    expect(spectator.json().error.code).toBe("not_match_manager");

    const none = await ok(matchAB, cookieB);
    expect(none.scout).toBeNull();
    expect(none.rules).toEqual(SETTINGS["liveAdvice.rules"].default);
  });

  it("Gözlem eşikleri: rakibin talimatları sırayla, rolleri eşiklerde açılır", async () => {
    at(MINUTE);
    const opponent = (await input(matchAB)).away.tactic;
    for (const observation of [4, 12, 17, 20]) {
      await setObservation(observation);
      const s = await ok(matchAB, cookieA);
      expect(s.scout).not.toBeNull();
      expect(s.scout!.analystId).toBe(analystA);
      expect(s.scout!.at).toBeGreaterThan(0);
      expect(s.scout!.at).toBeLessThanOrEqual(Math.ceil(await matchSeconds(matchAB)));
      expect(s.scout!.revealed).toEqual(revealTactic(opponent, observation, observationRules()));
      const keys = Object.keys(s.scout!.revealed.instructions);
      expect(keys).toEqual(TEAM_INSTRUCTION_REVEAL_ORDER.slice(0, Math.floor(observation / 4)));
    }
    // Yalnızca rakip: kendi taktiğinin rolleri yok.
    const own = new Set((await input(matchAB)).home.tactic.lineup.map((s) => s.playerId));
    const s = await ok(matchAB, cookieA);
    expect(s.scout!.revealed.roles.length).toBeGreaterThan(0);
    expect(s.scout!.revealed.roles.some((r) => own.has(r.playerId))).toBe(false);
  });

  it("rakibin canlı değişikliği devreye girmeden görünmez, girince görünür", async () => {
    await setObservation(4);
    at(2 * MINUTE);
    const res = await app.inject({
      method: "GET",
      url: `/api/matches/${matchAB}/live/tactic`,
      headers: { cookie: cookieB },
    });
    const before = LiveTacticStatusSchema.parse(res.json());
    const mentality = before.instructions.mentality === 5 ? 1 : 5;
    const instructions: TeamInstructions = { ...before.instructions, mentality };
    const sent = await app.inject({
      method: "POST",
      url: `/api/matches/${matchAB}/live/tactic`,
      headers: { cookie: cookieB },
      payload: { instructions },
    });
    expect(sent.statusCode).toBe(200);
    const pending = LiveTacticStatusSchema.parse(sent.json()).pending!;

    // Emir kaydedildi ama devreye girmedi: analist hâlâ eskisini görür.
    const now = await ok(matchAB, cookieA);
    expect(now.scout!.revealed.instructions).toEqual({
      mentality: before.instructions.mentality,
    });

    // Emrin dakikası geçince yenisi.
    at((pending.minute + 1) * MINUTE);
    const later = await ok(matchAB, cookieA);
    expect(later.scout!.at).toBeGreaterThanOrEqual(pending.minute * 60);
    expect(later.scout!.revealed.instructions).toEqual({ mentality });
  });

  it("senaryo devreye girince analist o an geçerli talimatı görür", async () => {
    const away = (await input(matchCD)).away.tactic;
    const base = away.instructions.mentality;
    const scenarios = new Set(scenarioValues(base));
    const change = (
      await db
        .select()
        .from(matchEvents)
        .where(eq(matchEvents.fixtureId, matchCD))
        .orderBy(asc(matchEvents.seq))
    ).find((e) => e.type === "tacticChange" && e.side === "away");
    expect(change).toBeDefined();

    // Saat senaryonun anına kadar ilerletilir (gol duraklamaları yüzünden adım adım). Danışmanın
    // "o an"ı yayının tam saniyesidir (aşağı yuvarlanır), olayın anı ise kesirli olabilir (2967,3):
    // ham saniyeyle durulursa 2967,6'da olay geçmiş görünür, danışman haklı olarak 2967'yi gösterir.
    let ms = 0;
    let seenBefore = false;
    for (;;) {
      at(ms);
      const seconds = Math.floor(await matchSeconds(matchCD));
      if (seconds >= change!.t) break;
      if (!seenBefore && seconds >= change!.t - 60) {
        const s = await ok(matchCD, cookieC);
        expect(s.scout!.revealed.instructions).toEqual({ mentality: base });
        seenBefore = true;
      }
      ms += 5_000;
    }
    expect(seenBefore).toBe(true);
    const after = await ok(matchCD, cookieC);
    expect(after.scout!.at).toBeGreaterThanOrEqual(change!.t);
    expect(scenarios.has(after.scout!.revealed.instructions.mentality!)).toBe(true);
  });
});

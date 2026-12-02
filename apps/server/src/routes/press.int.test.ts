import { PressConferenceSchema, type PressConference } from "@kagz/shared";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { clubs, fixtures, matchInputs, pressQuestions, settings } from "../db/schema";
import { PRESS_TEMPLATES } from "../domain/press-questions";
import { runMatchday } from "../jobs/matchday";
import { answerDelta, pressRules } from "../league/press";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, login, seedTestLeague, testConfig, type TestClub } from "../test/league";

describe.runIf(HAS_TEST_DB)("basın toplantısı (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let cookieA: string;
  let cookieB: string;
  let round = 0;

  const get = (clubId: string, cookie?: string) =>
    app.inject({
      method: "GET",
      url: `/api/clubs/${clubId}/press-conference`,
      headers: cookie ? { cookie } : {},
    });
  const conference = async (clubId = A.id, cookie = cookieA): Promise<PressConference | null> => {
    const res = await get(clubId, cookie);
    expect(res.statusCode).toBe(200);
    return PressConferenceSchema.nullable().parse(res.json());
  };
  const answer = (
    body: { fixtureId: string; questionId: string; tone: string },
    cookie = cookieA,
  ) =>
    app.inject({
      method: "POST",
      url: `/api/clubs/${A.id}/press-conference/answers`,
      headers: { cookie },
      payload: body,
    });
  const errorCode = (res: { json: () => unknown }) =>
    (res.json() as { error: { code: string } }).error.code;
  /** A'nın sıradaki maçı (öncekiler oynanmış sayılır). */
  const nextMatch = async (inMinutes = 600) => {
    await db.update(fixtures).set({ status: "played" });
    return addFixture(db, A.id, B.id, inMinutes, "scheduled", ++round);
  };
  const setDeltas = (fixtureId: string, delta: number) =>
    db
      .update(pressQuestions)
      .set({ tone: delta === 0 ? "calm" : "harsh", delta, answeredAt: new Date() })
      .where(and(eq(pressQuestions.fixtureId, fixtureId), eq(pressQuestions.clubId, A.id)));
  const lockedInput = async (fixtureId: string) =>
    (await db.select().from(matchInputs).where(eq(matchInputs.fixtureId, fixtureId)))[0]!.input;

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    app = await buildApp({ db, config: testConfig });
    cookieA = await login(app, A.email);
    cookieB = await login(app, B.email);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  beforeEach(async () => {
    await db.update(fixtures).set({ status: "played" });
  });

  it("yalnızca kulübün sahibine açık; maç yoksa null", async () => {
    expect((await get(A.id)).statusCode).toBe(401);
    expect((await get(A.id, cookieB)).statusCode).toBe(403);
    expect(await conference()).toBeNull();
  });

  it("sıradaki maç için 3 soru, her birinde sakin / sert / trol cevap; rakibin adıyla", async () => {
    const id = await nextMatch();
    const c = (await conference())!;
    const [opponent] = await db.select().from(clubs).where(eq(clubs.id, B.id));
    expect(c).toMatchObject({
      fixtureId: id,
      opponentClubId: B.id,
      open: true,
      total: 0,
      morale: 0,
      rules: { harshSuccessChance: 0.7, trollSuccessChance: 0.5, threshold: 2, effect: 0.25 },
    });
    const [f] = await db.select().from(fixtures).where(eq(fixtures.id, id));
    expect(c.deadline).toBe(new Date(f!.scheduledAt.getTime() - 60 * 60_000).toISOString());
    expect(c.questions).toHaveLength(3);
    for (const q of c.questions) {
      expect(q.options.map((o) => o.tone)).toEqual(["calm", "harsh", "troll"]);
      expect(q.answer).toBeNull();
      for (const text of [q.text, ...q.options.map((o) => o.text)]) {
        expect(text).not.toMatch(/\{rakip\}|\{kulüp\}/);
      }
    }
    const templates = new Set(
      PRESS_TEMPLATES.map((t) => t.text.replaceAll("{rakip}", opponent!.name)),
    );
    expect(c.questions.some((q) => templates.has(q.text))).toBe(true);
    // Sorular sabittir: yeniden açınca aynı sorular.
    expect((await conference())!.questions).toEqual(c.questions);
  });

  it("cevap verilir ve değiştirilemez; puan kurala göre, sonuç kulübe görünür", async () => {
    const id = await nextMatch();
    const c = (await conference())!;
    const rules = await pressRules(db);
    const [q1, q2, q3] = c.questions as [
      (typeof c.questions)[0],
      (typeof c.questions)[0],
      (typeof c.questions)[0],
    ];

    const calm = await answer({ fixtureId: id, questionId: q1.id, tone: "calm" });
    expect(calm.statusCode).toBe(200);
    let after = PressConferenceSchema.parse(calm.json());
    expect(after.questions[0]!.answer).toEqual({ tone: "calm", delta: 0 });

    const harsh = await answer({ fixtureId: id, questionId: q2.id, tone: "harsh" });
    after = PressConferenceSchema.parse(harsh.json());
    const harshDelta = answerDelta(q2.id, "harsh", rules);
    expect(after.questions[1]!.answer).toEqual({ tone: "harsh", delta: harshDelta });

    const troll = await answer({ fixtureId: id, questionId: q3.id, tone: "troll" });
    after = PressConferenceSchema.parse(troll.json());
    const trollDelta = answerDelta(q3.id, "troll", rules);
    expect(after.total).toBe(harshDelta + trollDelta);
    expect(after.morale).toBe(
      harshDelta + trollDelta >= 2 ? 1 : harshDelta + trollDelta <= -2 ? -1 : 0,
    );

    const again = await answer({ fixtureId: id, questionId: q1.id, tone: "troll" });
    expect(again.statusCode).toBe(409);
    expect(errorCode(again)).toBe("already_answered");
    expect((await conference())!.questions[0]!.answer).toEqual({ tone: "calm", delta: 0 });
  });

  it("hatalar: başkasının kulübü, olmayan soru, eski maçın sorusu, kilit geçmiş", async () => {
    const old = await nextMatch();
    const oldQuestion = (await conference())!.questions[0]!;
    const id = await nextMatch();
    const c = (await conference())!;

    const other = await app.inject({
      method: "POST",
      url: `/api/clubs/${A.id}/press-conference/answers`,
      headers: { cookie: cookieB },
      payload: { fixtureId: id, questionId: c.questions[0]!.id, tone: "calm" },
    });
    expect(other.statusCode).toBe(403);

    const missing = await answer({
      fixtureId: id,
      questionId: "00000000-0000-4000-8000-000000000000",
      tone: "calm",
    });
    expect(missing.statusCode).toBe(404);

    const stale = await answer({ fixtureId: old, questionId: oldQuestion.id, tone: "calm" });
    expect(stale.statusCode).toBe(409);
    expect(errorCode(stale)).toBe("stale_fixture");
    const wrongFixture = await answer({
      fixtureId: old,
      questionId: c.questions[0]!.id,
      tone: "calm",
    });
    expect(errorCode(wrongFixture)).toBe("stale_fixture");

    // Maç 30 dakika sonra: kilit (60 dakika önce) geçti.
    await db
      .update(fixtures)
      .set({ scheduledAt: new Date(Date.now() + 30 * 60_000) })
      .where(eq(fixtures.id, id));
    expect((await conference())!.open).toBe(false);
    const closed = await answer({ fixtureId: id, questionId: c.questions[0]!.id, tone: "calm" });
    expect(closed.statusCode).toBe(409);
    expect(errorCode(closed)).toBe("press_closed");

    const badTone = await answer({ fixtureId: id, questionId: c.questions[0]!.id, tone: "kaba" });
    expect(badTone.statusCode).toBe(400);
  });

  it("kilitte moral maç girdisine yazılır: yüksek +0,25, düşük −0,25, normalse alan yok", async () => {
    for (const [delta, expected] of [
      [1, 0.25],
      [-1, -0.25],
      [0, undefined],
    ] as const) {
      const id = await nextMatch(30);
      await conference();
      await setDeltas(id, delta);
      await conference(B.id, cookieB);
      await runMatchday(db);
      const input = await lockedInput(id);
      expect(input.home.moraleBonus).toBe(expected);
      // Rakip toplantıya girdi ama cevap vermedi: morali normal.
      expect(input.away.moraleBonus).toBeUndefined();
    }
  });

  it("moral eşiği ayardan: tek +1 yetmez, eşik 1 olunca yeter", async () => {
    const id = await nextMatch(30);
    await conference();
    await db
      .update(pressQuestions)
      .set({ tone: "troll", delta: 1 })
      .where(and(eq(pressQuestions.fixtureId, id), eq(pressQuestions.position, 0)));
    expect((await conference())!.morale).toBe(0);
    await db.insert(settings).values({ key: "press.moraleThreshold", value: 1 });
    try {
      expect((await conference())!.morale).toBe(1);
      await runMatchday(db);
      expect((await lockedInput(id)).home.moraleBonus).toBe(0.25);
    } finally {
      await db.delete(settings).where(eq(settings.key, "press.moraleThreshold"));
    }
  });

  it("sonraki toplantıda son iki toplantının soruları tekrar sorulmaz", async () => {
    const used: number[][] = [];
    for (let i = 0; i < 4; i++) {
      const id = await nextMatch();
      await conference();
      used.push(
        (
          await db
            .select({ template: pressQuestions.template })
            .from(pressQuestions)
            .where(and(eq(pressQuestions.fixtureId, id), eq(pressQuestions.clubId, A.id)))
        ).map((r) => r.template),
      );
    }
    for (let i = 1; i < used.length; i++) {
      const recent = new Set([...(used[i - 1] ?? []), ...(used[i - 2] ?? [])]);
      expect(used[i]!.filter((t) => recent.has(t))).toEqual([]);
    }
  });
});

describe("cevabın puanı", () => {
  const rules = { harshSuccessChance: 0.7, trollSuccessChance: 0.5, threshold: 2, effect: 0.25 };
  it("sakin 0; sert ~%70, trol ~%50 olasılıkla +1; aynı cevap hep aynı sonuç", () => {
    let harsh = 0;
    let troll = 0;
    const n = 4000;
    for (let i = 0; i < n; i++) {
      const id = `soru-${i}`;
      expect(answerDelta(id, "calm", rules)).toBe(0);
      const h = answerDelta(id, "harsh", rules);
      expect([1, -1]).toContain(h);
      expect(answerDelta(id, "harsh", rules)).toBe(h);
      if (h === 1) harsh++;
      if (answerDelta(id, "troll", rules) === 1) troll++;
    }
    expect(harsh / n).toBeGreaterThan(0.67);
    expect(harsh / n).toBeLessThan(0.73);
    expect(troll / n).toBeGreaterThan(0.47);
    expect(troll / n).toBeLessThan(0.53);
  });
});

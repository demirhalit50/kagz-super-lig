import { PRESS_TONES, RivalriesSchema, rivalryKey, type CommentatorSettings } from "@kagz/shared";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { matchCommentaryPrompt } from "../ai/commentary";
import { runNews } from "../ai/news";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  budgetTransactions,
  fixtures,
  matchEvents,
  matchInputs,
  matches,
  pressQuestions,
  rivalryEntries,
  settings,
} from "../db/schema";
import { runMatchday } from "../jobs/matchday";
import { COMMENTATOR_DEFAULTS, SETTINGS } from "../settings/defaults";
import { fakeAiClient } from "../test/ai";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { carryOverTension, recordTension, tensionOf } from "./derby";
import { recordMatchFinance } from "./finance";

describe.runIf(HAS_TEST_DB)("derbiler (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let C: TestClub;
  let D: TestClub;
  let cookie: string;
  let round = 0;

  const listed = async () => {
    const res = await app.inject({ method: "GET", url: "/api/rivalries", headers: { cookie } });
    expect(res.statusCode).toBe(200);
    return RivalriesSchema.parse(res.json());
  };
  const carry = (a: string, b: string, points: number, season = 1) =>
    db.insert(rivalryEntries).values({
      season,
      clubLow: a < b ? a : b,
      clubHigh: a < b ? b : a,
      fixtureId: null,
      reason: "carryOver",
      points,
    });
  const fixtureRow = async (id: string) =>
    (await db.select().from(fixtures).where(eq(fixtures.id, id)))[0]!;

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C, D] = (await seedTestLeague(db, 4)) as [TestClub, TestClub, TestClub, TestClub];
    app = await buildApp({ db, config: testConfig });
    cookie = await login(app, A.email);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("kesinleşen maç gerginlik yazar: kartlar, sonuç, son dakika golleri, basında laf", async () => {
    const id = await addFixture(db, A.id, B.id, -1, "scheduled", ++round);
    // A sert ve trol, B sakin cevap verdi: 2 laf.
    const options = PRESS_TONES.map((tone) => ({ tone, text: tone }));
    await db.insert(pressQuestions).values([
      {
        fixtureId: id,
        clubId: A.id,
        position: 0,
        template: 0,
        text: "?",
        options,
        tone: "harsh",
        delta: 1,
      },
      {
        fixtureId: id,
        clubId: A.id,
        position: 1,
        template: 1,
        text: "?",
        options,
        tone: "troll",
        delta: -1,
      },
      {
        fixtureId: id,
        clubId: B.id,
        position: 0,
        template: 0,
        text: "?",
        options,
        tone: "calm",
        delta: 0,
      },
    ]);
    await runMatchday(db);

    const [m] = await db.select().from(matches).where(eq(matches.fixtureId, id));
    const events = await db.select().from(matchEvents).where(eq(matchEvents.fixtureId, id));
    const n = (pred: (e: (typeof events)[number]) => boolean) => events.filter(pred).length;
    const diff = Math.abs(m!.homeScore - m!.awayScore);
    const expected = (
      [
        ["redCard", n((e) => e.type === "redCard") * 3],
        ["yellowCard", n((e) => e.type === "yellowCard") * 1],
        ["closeResult", diff <= 1 ? 2 : 0],
        ["lateGoal", n((e) => e.type === "goal" && e.minute >= 80) * 2],
        ["thrashing", diff >= 4 ? 3 : 0],
        ["pressRemark", 2],
      ] as [string, number][]
    ).filter(([, p]) => p > 0);

    const r = (await listed()).rivalries.find(
      (x) => x.clubIds.join("|") === rivalryKey(A.id, B.id),
    )!;
    const total = expected.reduce((s, [, p]) => s + p, 0);
    expect(r.tension).toBe(total);
    expect(r.derby).toBe(total >= 10);
    expect(new Map(r.recent.map((e) => [e.reason, e.points]))).toEqual(new Map(expected));
    expect(r.recent.every((e) => e.fixtureId === id)).toBe(true);
    expect(r.recent.find((e) => e.reason === "pressRemark")!.count).toBe(2);
    expect((await listed()).rules).toEqual({
      threshold: 10,
      attendanceBonus: 0.15,
      cardMultiplier: 1.25,
    });
  });

  it("gerginlik eşiğe ulaşınca kilitte derbi: kart çarpanı girdiye, derbi işareti maça", async () => {
    await carry(C.id, D.id, 10);
    const derby = await addFixture(db, C.id, D.id, 30, "scheduled", ++round);
    const normal = await addFixture(db, D.id, A.id, 30, "scheduled", round + 1);
    await runMatchday(db);

    const inputOf = async (id: string) =>
      (await db.select().from(matchInputs).where(eq(matchInputs.fixtureId, id)))[0]!.input;
    expect((await fixtureRow(derby)).derby).toBe(true);
    expect((await inputOf(derby)).config.cardMultiplier).toBe(1.25);
    expect((await fixtureRow(normal)).derby).toBe(false);
    expect((await inputOf(normal)).config.cardMultiplier).toBeUndefined();
    const listedDerby = (await listed()).rivalries.find(
      (x) => x.clubIds.join("|") === rivalryKey(C.id, D.id),
    )!;
    expect(listedDerby).toMatchObject({ tension: 10, derby: true });
    expect(listedDerby.recent[0]).toEqual({
      fixtureId: null,
      reason: "carryOver",
      points: 10,
      count: 1,
    });
  });

  it("derbide stadyum daha dolu: bilet geliri doluluğa +%15 ile hesaplanır", async () => {
    const id = await addFixture(db, B.id, C.id, -1, "scheduled", ++round);
    await runMatchday(db);
    const ticketsOf = async () =>
      (
        await db
          .select()
          .from(budgetTransactions)
          .where(and(eq(budgetTransactions.reference, id), eq(budgetTransactions.kind, "tickets")))
      )[0]!.amount;
    const normal = await ticketsOf();
    // Aynı maçın parasını derbi olarak yeniden hesapla.
    await db.delete(budgetTransactions).where(eq(budgetTransactions.reference, id));
    await db.update(fixtures).set({ derby: true }).where(eq(fixtures.id, id));
    const [m] = await db.select().from(matches).where(eq(matches.fixtureId, id));
    await recordMatchFinance(
      db,
      await fixtureRow(id),
      { home: m!.homeScore, away: m!.awayScore },
      new Date(),
    );
    const derby = await ticketsOf();
    expect(derby).toBeGreaterThan(normal);
    // Fark en çok tam dolu stadyumun %15'i (1. seviye stadyum; bin €'ya yuvarlama payıyla).
    const fullHouse = SETTINGS["economy.tickets"].default.fullHouse;
    expect(derby - normal).toBeLessThanOrEqual(fullHouse * 0.15 + 1_000);
  });

  it("yeni sezona yarısı devreder (aşağı yuvarlanır); devreden olmayan eşleşme yazılmaz", async () => {
    await carry(A.id, C.id, 11, 7);
    await carry(B.id, D.id, 1, 7);
    expect(await carryOverTension(db, 8, new Date())).toBe(1);
    expect(await tensionOf(db, A.id, C.id, 8)).toBe(5);
    expect(await tensionOf(db, B.id, D.id, 8)).toBe(0);
  });

  it("aynı maç yeniden işlenirse kalemleri iki kez yazılmaz", async () => {
    const id = await addFixture(db, A.id, D.id, -1, "scheduled", ++round);
    await runMatchday(db);
    const before = await tensionOf(db, A.id, D.id, 1);
    const f = await fixtureRow(id);
    await recordTension(db, f, { score: { home: 1, away: 1 }, events: [] }, new Date());
    expect(await tensionOf(db, A.id, D.id, 1)).toBe(2);
    expect(before).toBeGreaterThanOrEqual(0);
  });

  it("spiker: derbide daha çok satır ve derbi notu; kilitten sonra derbi öncesi haber", async () => {
    await carry(A.id, C.id, 12);
    const id = await addFixture(db, C.id, A.id, 30, "scheduled", ++round);
    await runMatchday(db);
    expect((await fixtureRow(id)).derby).toBe(true);

    const ai = fakeAiClient((r) => ({
      text: JSON.stringify({ title: `Başlık ${r.model}`, body: "Gövde." }),
    }));
    const on: CommentatorSettings = { ...COMMENTATOR_DEFAULTS, enabled: true };
    await db.insert(settings).values({ key: "commentator", value: on });
    const summary = await runNews(db, { openrouter: ai }, new Date());
    expect(summary.written).toContain(`derbyPreview:${id}`);
    const request = ai.requests.find((r) => r.prompt.startsWith(`${round}. hafta derbisi`))!;
    expect(request.model).toBe(on.featuredModel);
    expect(request.prompt).toContain("Gerginlik puanı: 12.");
    expect(request.prompt).toContain("- Geçen sezondan (yarısı): 12 puan");

    // Maç oynanınca anlatım istemi derbi notunu taşır, satır sınırı ×1,5.
    await db
      .update(fixtures)
      .set({ scheduledAt: new Date(Date.now() - 60_000) })
      .where(eq(fixtures.id, id));
    await runMatchday(db);
    const prompt = (await matchCommentaryPrompt(db, id))!;
    expect(prompt.prompt).toContain("Bu maç bir DERBİ");
    expect(prompt.maxOutputTokens).toBe(45 * 120 + 200);
  });
});

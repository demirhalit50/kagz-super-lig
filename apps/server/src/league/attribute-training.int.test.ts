import { computeCurrentAbility } from "@kagz/engine";
import {
  AttributeTrainingSchema,
  attributeTrainingDays,
  attributeValue,
  visibleAttributes,
  type AttributeKey,
  type Attributes,
} from "@kagz/shared";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  attributeTraining,
  attributeTrainingResults,
  fixtures,
  playerHistory,
  players,
} from "../db/schema";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import {
  attributeTrainingDaysLeft,
  dailyAttributeProgress,
  runAttributeTraining,
} from "./attribute-training";
import { runDailyDevelopment, runDueAttributeTraining } from "./development";

const RULES = { points: 6, maxPlayers: 3, daysAtFullPoints: 28 };

describe("özellik antrenmanı süresi", () => {
  it("6 puanla 28 gün; puan yarıya inince iki katı", () => {
    expect(attributeTrainingDays(6, 6, 28)).toBe(28);
    expect(attributeTrainingDays(3, 6, 28)).toBe(56);
    expect(attributeTrainingDays(2, 6, 28)).toBe(84);
    expect(attributeTrainingDays(1, 6, 28)).toBe(168);
    expect(dailyAttributeProgress(6, RULES)).toBeCloseTo(1 / 28, 12);
    expect(attributeTrainingDaysLeft(0, 6, RULES)).toBe(28);
    expect(attributeTrainingDaysLeft(0.5, 6, RULES)).toBe(14);
    expect(attributeTrainingDaysLeft(0.5, 3, RULES)).toBe(28);
    expect(attributeTrainingDaysLeft(1, 2, RULES)).toBe(0);
  });
});

/** Lig saatiyle (Europe/Istanbul, UTC+3) bir an. */
const at = (day: string, time: string) => new Date(`${day}T${time}:00+03:00`);

describe.runIf(HAS_TEST_DB)("özellik antrenmanı (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let cookieA: string;
  let cookieB: string;
  /** A'nın saha oyuncuları (ilk 4) ve kalecisi. */
  let outfield: (typeof players.$inferSelect)[];
  let keeper: typeof players.$inferSelect;

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    app = await buildApp({ db, config: testConfig });
    cookieA = await login(app, A.email);
    cookieB = await login(app, B.email);
    const squad = await db.select().from(players).where(eq(players.clubId, A.id));
    outfield = squad.filter((p) => p.position !== "GK" && p.squad === "first").slice(0, 4);
    keeper = squad.find((p) => p.position === "GK")!;
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const url = (clubId: string, playerId?: string) =>
    `/api/clubs/${clubId}/attribute-training${playerId ? `/${playerId}` : ""}`;
  const call = (
    method: "GET" | "PUT" | "DELETE",
    path: string,
    cookie?: string,
    payload?: unknown,
  ) =>
    app.inject({
      method,
      url: path,
      headers: cookie ? { cookie } : {},
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });
  const save = (playerId: string, attribute: AttributeKey, points: number) =>
    call("PUT", url(A.id, playerId), cookieA, { attribute, points });
  const state = async () =>
    AttributeTrainingSchema.parse((await call("GET", url(A.id), cookieA)).json());
  const setAttr = async (playerId: string, key: AttributeKey, value: number) => {
    const [p] = await db.select().from(players).where(eq(players.id, playerId));
    const attributes = structuredClone(p!.attributes) as Attributes;
    for (const group of Object.values(attributes) as Record<string, number>[]) {
      if (key in group) group[key] = value;
    }
    await db
      .update(players)
      .set({ attributes, currentAbility: computeCurrentAbility(attributes, p!.position) })
      .where(eq(players.id, playerId));
  };

  it("yalnızca sahibi görür ve değiştirir; başta boş", async () => {
    expect((await call("GET", url(A.id))).statusCode).toBe(401);
    expect((await call("GET", url(A.id), cookieB)).statusCode).toBe(403);
    const put = await call("PUT", url(A.id, outfield[0]!.id), cookieB, {
      attribute: "pace",
      points: 2,
    });
    expect(put.statusCode).toBe(403);
    expect((await call("DELETE", url(A.id, outfield[0]!.id), cookieB)).statusCode).toBe(403);
    expect(await state()).toEqual({
      clubId: A.id,
      points: 6,
      maxPlayers: 3,
      daysAtFullPoints: 28,
      programs: [],
      recent: [],
    });
  });

  it("kurallar: kalecilik yalnızca kaleciye, 20'deki özellik çalışılmaz, başka kulübün oyuncusu yok", async () => {
    const p = outfield[0]!;
    const gk = await save(p.id, "reflexes", 2);
    expect(gk.statusCode).toBe(409);
    expect(gk.json().error.code).toBe("goalkeeping_attribute");
    expect((await save(keeper.id, "reflexes", 1)).statusCode).toBe(200);
    expect((await call("DELETE", url(A.id, keeper.id), cookieA)).statusCode).toBe(200);

    await setAttr(p.id, "pace", 20);
    const maxed = await save(p.id, "pace", 2);
    expect(maxed.statusCode).toBe(409);
    expect(maxed.json().error.code).toBe("attribute_maxed");
    await setAttr(p.id, "pace", 12);

    expect((await save(B.first[0]!, "pace", 2)).statusCode).toBe(404);
    expect((await save(p.id, "pace", 0)).statusCode).toBe(400);
    expect(
      (await call("PUT", url(A.id, p.id), cookieA, { attribute: "kondisyon", points: 2 }))
        .statusCode,
    ).toBe(400);
  });

  it("6 puan en çok 3 oyuncuya; puan değişince ilerleme korunur, özellik değişince sıfırlanır", async () => {
    const [p1, p2, p3, p4] = outfield as [
      (typeof outfield)[0],
      (typeof outfield)[0],
      (typeof outfield)[0],
      (typeof outfield)[0],
    ];
    expect((await save(p1.id, "pace", 3)).statusCode).toBe(200);
    expect((await save(p2.id, "passing", 2)).statusCode).toBe(200);
    const over = await save(p3.id, "vision", 2);
    expect(over.statusCode).toBe(409);
    expect(over.json().error).toMatchObject({ code: "not_enough_points" });
    expect(over.json().error.message).toContain("1");
    expect((await save(p3.id, "vision", 1)).statusCode).toBe(200);
    const fourth = await save(p4.id, "pace", 1);
    expect(fourth.statusCode).toBe(409);
    expect(fourth.json().error.code).toBe("too_many_players");

    let s = await state();
    const byId = (a: { playerId: string }, b: { playerId: string }) =>
      a.playerId.localeCompare(b.playerId);
    expect(
      s.programs.sort(byId).map((p) => [p.playerId, p.attribute, p.points, p.daysLeft]),
    ).toEqual(
      [
        { playerId: p1.id, row: [p1.id, "pace", 3, 56] },
        { playerId: p2.id, row: [p2.id, "passing", 2, 84] },
        { playerId: p3.id, row: [p3.id, "vision", 1, 168] },
      ]
        .sort(byId)
        .map((x) => x.row),
    );
    expect(s.programs.find((p) => p.playerId === p1.id)).toMatchObject({
      firstName: p1.firstName,
      position: p1.position,
      squad: "first",
      value: 12,
      progress: 0,
    });

    await db
      .update(attributeTraining)
      .set({ progress: 0.5 })
      .where(eq(attributeTraining.playerId, p1.id));
    expect((await save(p1.id, "pace", 4)).statusCode).toBe(409);
    expect((await save(p1.id, "pace", 2)).statusCode).toBe(200);
    s = await state();
    expect(s.programs.find((p) => p.playerId === p1.id)).toMatchObject({
      points: 2,
      progress: 0.5,
      daysLeft: 42,
    });
    expect((await save(p1.id, "strength", 2)).statusCode).toBe(200);
    s = await state();
    expect(s.programs.find((p) => p.playerId === p1.id)).toMatchObject({
      attribute: "strength",
      progress: 0,
    });

    expect((await call("DELETE", url(A.id, p3.id), cookieA)).statusCode).toBe(200);
    expect((await call("DELETE", url(A.id, p3.id), cookieA)).statusCode).toBe(404);
    expect((await state()).programs).toHaveLength(2);
    // Gizli değer yok.
    const res = await call("GET", url(A.id), cookieA);
    for (const hidden of ['potential"', "growthRate", "attributeProgress"]) {
      expect(res.body).not.toContain(hidden);
    }
  });

  it("antrenman günü: puanla ilerler; 1'e varınca özellik artar, potansiyel ve 20 sınırında artmaz", async () => {
    await db.delete(attributeTraining);
    const [p1, p2, p3, p4] = outfield as [
      (typeof outfield)[0],
      (typeof outfield)[0],
      (typeof outfield)[0],
      (typeof outfield)[0],
    ];
    await setAttr(p1.id, "pace", 12);
    await db.update(players).set({ potential: 100 }).where(eq(players.id, p1.id));
    await setAttr(p2.id, "passing", 20);
    // Potansiyel MY'nin altında: artış MY'yi düşüremeyeceği için her durumda sınıra dayanır.
    const [row3] = await db.select().from(players).where(eq(players.id, p3.id));
    await db
      .update(players)
      .set({ potential: row3!.currentAbility - 1 })
      .where(eq(players.id, p3.id));
    const almost = 1 - 1 / 28 + 1e-6;
    const now = new Date("2027-03-02T07:00:00+03:00");
    await db.insert(attributeTraining).values([
      { playerId: p1.id, clubId: A.id, attribute: "pace", points: 6, progress: almost },
      { playerId: p2.id, clubId: A.id, attribute: "passing", points: 6, progress: almost },
      { playerId: p3.id, clubId: A.id, attribute: "vision", points: 6, progress: almost },
      { playerId: p4.id, clubId: A.id, attribute: "pace", points: 2, progress: 0 },
    ]);

    const finished = await db.transaction((tx) =>
      runAttributeTraining(tx as unknown as Db, "2027-03-02", now),
    );
    expect(finished).toBe(3);
    const [after1] = await db.select().from(players).where(eq(players.id, p1.id));
    expect(attributeValue(after1!.attributes, "pace")).toBe(13);
    expect(after1!.currentAbility).toBe(computeCurrentAbility(after1!.attributes, p1.position));
    const [after2] = await db.select().from(players).where(eq(players.id, p2.id));
    expect(attributeValue(after2!.attributes, "passing")).toBe(20);
    const [after3] = await db.select().from(players).where(eq(players.id, p3.id));
    expect(after3!.attributes).toEqual(row3!.attributes);

    const left = await db.select().from(attributeTraining);
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject({ playerId: p4.id });
    expect(left[0]!.progress).toBeCloseTo(2 / (6 * 28), 12);

    const s = await state();
    expect(s.programs.map((p) => p.playerId)).toEqual([p4.id]);
    expect(new Map(s.recent.map((r) => [r.playerId, r]))).toEqual(
      new Map([
        [
          p1.id,
          {
            playerId: p1.id,
            firstName: p1.firstName,
            lastName: p1.lastName,
            attribute: "pace",
            outcome: "improved",
            day: "2027-03-02",
          },
        ],
        [p2.id, expect.objectContaining({ attribute: "passing", outcome: "capped" })],
        [p3.id, expect.objectContaining({ attribute: "vision", outcome: "capped" })],
      ]),
    );
  });

  it("kulüpten ayrılan oyuncunun antrenmanı biter; puanı geri gelir", async () => {
    const p4 = outfield[3]!;
    await db.update(players).set({ clubId: B.id }).where(eq(players.id, p4.id));
    expect((await state()).programs).toEqual([]);
    await db.transaction((tx) =>
      runAttributeTraining(tx as unknown as Db, "2027-03-03", new Date()),
    );
    expect(await db.select().from(attributeTraining)).toEqual([]);
    expect(
      (await db.select().from(attributeTrainingResults)).some((r) => r.playerId === p4.id),
    ).toBe(false);
    await db.update(players).set({ clubId: A.id }).where(eq(players.id, p4.id));
  });

  it("günlük gelişimle birlikte işlenir: artış günün kaydına girer", async () => {
    const p1 = outfield[0]!;
    // Sezon: 1. hafta 1 Mart, 2. hafta 4 Mart; günlük gelişim 2 Mart'ta başlar.
    for (const [day, round] of [
      ["2027-03-01", 1],
      ["2027-03-04", 2],
    ] as const) {
      const id = await addFixture(db, A.id, B.id, 0, "scheduled", round);
      await db
        .update(fixtures)
        .set({ scheduledAt: at(day, "18:00") })
        .where(eq(fixtures.id, id));
    }
    await setAttr(p1.id, "stamina", 10);
    await db
      .insert(attributeTraining)
      .values({ playerId: p1.id, clubId: A.id, attribute: "stamina", points: 6, progress: 0.99 });
    expect(await runDailyDevelopment(db, 1, at("2027-03-02", "07:00"))).not.toBeNull();
    const [now] = await db.select().from(players).where(eq(players.id, p1.id));
    expect(attributeValue(now!.attributes, "stamina")).toBeGreaterThanOrEqual(11);
    const [history] = await db
      .select()
      .from(playerHistory)
      .where(eq(playerHistory.playerId, p1.id));
    expect(history).toMatchObject({
      day: "2027-03-02",
      attributes: visibleAttributes(now!.attributes, now!.attributeProgress),
    });
    const [result] = await db
      .select()
      .from(attributeTrainingResults)
      .where(
        and(
          eq(attributeTrainingResults.day, "2027-03-02"),
          eq(attributeTrainingResults.attribute, "stamina"),
        ),
      );
    expect(result).toMatchObject({ playerId: p1.id, attribute: "stamina", outcome: "improved" });
  });

  it("sezon dışında da her sabah bir kez ilerler (günlük gelişim işlemeden)", async () => {
    const p2 = outfield[1]!;
    await db.delete(attributeTraining).where(eq(attributeTraining.playerId, p2.id));
    await db
      .insert(attributeTraining)
      .values({ playerId: p2.id, clubId: A.id, attribute: "pace", points: 6, progress: 0 });
    const progressOf = async () =>
      (await db.select().from(attributeTraining).where(eq(attributeTraining.playerId, p2.id)))[0]!
        .progress;
    // Sezonun ilk maç günü (1 Mart) gelmedi: günlük gelişim yok, özellik antrenmanı var.
    expect(await runDueAttributeTraining(db, at("2027-02-20", "05:00"))).toBeNull();
    expect(await runDailyDevelopment(db, 1, at("2027-02-20", "07:00"))).toBeNull();
    expect(await runDueAttributeTraining(db, at("2027-02-20", "07:00"))).toBe("2027-02-20");
    expect(await progressOf()).toBeCloseTo(1 / 28, 9);
    // Aynı gün ikinci kez işlenmez; ertesi gün yine ilerler.
    expect(await runDueAttributeTraining(db, at("2027-02-20", "09:00"))).toBeNull();
    expect(await runDueAttributeTraining(db, at("2027-02-21", "06:30"))).toBe("2027-02-21");
    expect(await progressOf()).toBeCloseTo(2 / 28, 9);
  });
});

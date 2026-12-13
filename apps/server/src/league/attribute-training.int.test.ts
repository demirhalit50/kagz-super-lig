import { computeCurrentAbility } from "@kagz/engine";
import {
  AttributeTrainingSchema,
  attributeTrainingDays,
  attributeValue,
  visibleAttributes,
  type AttributeKey,
  type AttributeProgress,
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
  settings,
} from "../db/schema";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import {
  attributeTrainingDaysLeft,
  dailyAttributeProgress,
  runAttributeTraining,
} from "./attribute-training";
import { runDailyDevelopment, runDueAttributeTraining } from "./development";

const RULES = { points: 6, maxPlayers: 3, daysAtFullPoints: 7 };

describe("özellik antrenmanı süresi", () => {
  it("6 puanla 7 gün; puan yarıya inince iki katı", () => {
    expect(attributeTrainingDays(6, 6, 7)).toBe(7);
    expect(attributeTrainingDays(3, 6, 7)).toBe(14);
    expect(attributeTrainingDays(2, 6, 7)).toBe(21);
    expect(attributeTrainingDays(1, 6, 7)).toBe(42);
    expect(dailyAttributeProgress(6, RULES)).toBeCloseTo(1 / 7, 12);
    expect(attributeTrainingDaysLeft(0, 6, RULES)).toBe(7);
    expect(attributeTrainingDaysLeft(0.5, 6, RULES)).toBe(4);
    expect(attributeTrainingDaysLeft(0.5, 3, RULES)).toBe(7);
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
    // Testin sayıları 7 günlük tura göre (varsayılan 2026-12-13'te 2 oldu); mekanizma aynı.
    await db.insert(settings).values({ key: "attributeTraining.daysAtFullPoints", value: 7 });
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
      daysAtFullPoints: 7,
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
        { playerId: p1.id, row: [p1.id, "pace", 3, 14] },
        { playerId: p2.id, row: [p2.id, "passing", 2, 21] },
        { playerId: p3.id, row: [p3.id, "vision", 1, 42] },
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
      daysLeft: 11,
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

  it("antrenman günü: günün payı hemen özelliğe işlenir; tam puan, 20 ve potansiyel sınırı", async () => {
    await db.delete(attributeTraining);
    const [p1, p2, p3, p4] = outfield as [
      (typeof outfield)[0],
      (typeof outfield)[0],
      (typeof outfield)[0],
      (typeof outfield)[0],
    ];
    const setProgress = (id: string, attributeProgress: AttributeProgress) =>
      db.update(players).set({ attributeProgress }).where(eq(players.id, id));
    const rowOf = async (id: string) =>
      (await db.select().from(players).where(eq(players.id, id)))[0]!;
    // p1: ilerlemesi dolmak üzere → bugün tam puan artar, antrenman sürer.
    await setAttr(p1.id, "pace", 12);
    await db.update(players).set({ potential: 100 }).where(eq(players.id, p1.id));
    await setProgress(p1.id, { pace: 0.98, passing: 0.5 });
    // p2: 19'dan 20'ye varır → antrenman biter (20'nin ara puanı yok).
    await setAttr(p2.id, "passing", 19);
    await db.update(players).set({ potential: 100 }).where(eq(players.id, p2.id));
    await setProgress(p2.id, { passing: 0.99 });
    // p3: potansiyel MY'nin altında → tam puan artamaz, özellik sınırda durur.
    await db
      .update(players)
      .set({ potential: (await rowOf(p3.id)).currentAbility - 1 })
      .where(eq(players.id, p3.id));
    await setProgress(p3.id, { vision: 0.98 });
    const row3 = await rowOf(p3.id);
    // p4: 2 puanla yavaş ilerler.
    await setAttr(p4.id, "pace", 10);
    await setProgress(p4.id, { pace: 0.1 });
    const now = new Date("2027-03-02T07:00:00+03:00");
    await db.insert(attributeTraining).values([
      { playerId: p1.id, clubId: A.id, attribute: "pace", points: 6, progress: 0.5 },
      { playerId: p2.id, clubId: A.id, attribute: "passing", points: 6, progress: 0.1 },
      { playerId: p3.id, clubId: A.id, attribute: "vision", points: 6, progress: 0.1 },
      { playerId: p4.id, clubId: A.id, attribute: "pace", points: 2, progress: 0 },
    ]);

    const finished = await db.transaction((tx) =>
      runAttributeTraining(tx as unknown as Db, "2027-03-02", now),
    );
    expect(finished).toBe(2);
    const after1 = await rowOf(p1.id);
    expect(attributeValue(after1.attributes, "pace")).toBe(13);
    expect(after1.attributeProgress.pace).toBeCloseTo(0.98 + 1 / 7 - 1, 9);
    // Başka özelliğin ilerlemesine dokunulmaz.
    expect(after1.attributeProgress.passing).toBe(0.5);
    expect(after1.currentAbility).toBe(computeCurrentAbility(after1.attributes, p1.position));
    const after2 = await rowOf(p2.id);
    expect(attributeValue(after2.attributes, "passing")).toBe(20);
    expect(after2.attributeProgress.passing).toBe(0);
    const after3 = await rowOf(p3.id);
    expect(after3.attributes).toEqual(row3.attributes);
    expect(after3.attributeProgress.vision).toBe(0.999);
    const after4 = await rowOf(p4.id);
    expect(attributeValue(after4.attributes, "pace")).toBe(10);
    expect(after4.attributeProgress.pace).toBeCloseTo(0.1 + 2 / (6 * 7), 9);

    const left = new Map((await db.select().from(attributeTraining)).map((t) => [t.playerId, t]));
    expect([...left.keys()].sort()).toEqual([p1.id, p4.id].sort());
    expect(left.get(p1.id)!.progress).toBeCloseTo(0.5 + 1 / 7, 12);
    expect(left.get(p4.id)!.progress).toBeCloseTo(2 / (6 * 7), 12);

    const s = await state();
    // Ekrandaki değer görünen değerdir: 13 + ilerlemenin adımı (0,12 → adım yok).
    expect(s.programs.find((x) => x.playerId === p1.id)).toMatchObject({ value: 13 });
    expect(new Map(s.recent.map((r) => [r.playerId, r]))).toEqual(
      new Map([
        [
          p2.id,
          {
            playerId: p2.id,
            firstName: p2.firstName,
            lastName: p2.lastName,
            attribute: "passing",
            outcome: "improved",
            day: "2027-03-02",
          },
        ],
        [p3.id, expect.objectContaining({ attribute: "vision", outcome: "capped" })],
      ]),
    );
  });

  it("7 günde gün gün +1 tam puan: ara puanlar birer birer gelir, tur bitince antrenman sürer", async () => {
    await db.delete(attributeTraining);
    await db.delete(attributeTrainingResults);
    const p1 = outfield[0]!;
    await setAttr(p1.id, "strength", 12);
    await db
      .update(players)
      .set({ potential: 100, attributeProgress: { strength: 0.3 } })
      .where(eq(players.id, p1.id));
    await db
      .insert(attributeTraining)
      .values({ playerId: p1.id, clubId: A.id, attribute: "strength", points: 6, progress: 0 });
    const shown = async () => {
      const [row] = await db.select().from(players).where(eq(players.id, p1.id));
      return attributeValue(visibleAttributes(row!.attributes, row!.attributeProgress), "strength");
    };
    const seen = [await shown()];
    expect(seen[0]).toBe(12.2);
    const lapDays: number[] = [];
    for (let day = 1; day <= 14; day++) {
      const results = await db.transaction((tx) =>
        runAttributeTraining(
          tx as unknown as Db,
          `2027-04-${String(day).padStart(2, "0")}`,
          new Date(`2027-04-${String(day).padStart(2, "0")}T07:00:00+03:00`),
        ),
      );
      if (results > 0) lapDays.push(day);
      seen.push(await shown());
    }
    // Hiç düşmez; bir günde en çok bir ara puan (ekranda +1); her 7 günde tam 1 puan (ekranda +5).
    for (let i = 1; i < seen.length; i++) {
      const step = Math.round((seen[i]! - seen[i - 1]!) * 5);
      expect(step === 0 || step === 1).toBe(true);
    }
    expect(seen[7]).toBe(13.2);
    expect(seen.at(-1)).toBe(14.2);
    expect(new Set(seen).size).toBe(11);
    // Tur bitince antrenman bitmez: aynı özellikte, aynı puanla baştan sayar.
    expect(lapDays).toEqual([7, 14]);
    const [row] = await db.select().from(players).where(eq(players.id, p1.id));
    expect(attributeValue(row!.attributes, "strength")).toBe(14);
    expect(row!.attributeProgress.strength).toBeCloseTo(0.3, 6);
    expect(row!.currentAbility).toBe(computeCurrentAbility(row!.attributes, row!.position));
    const [program] = await db.select().from(attributeTraining);
    expect(program).toMatchObject({ playerId: p1.id, attribute: "strength", points: 6 });
    expect(program!.progress).toBeCloseTo(0, 9);
    expect((await state()).programs).toMatchObject([{ playerId: p1.id, daysLeft: 7 }]);
    expect(await db.select().from(attributeTrainingResults)).toMatchObject([
      { playerId: p1.id, attribute: "strength", outcome: "improved", day: "2027-04-07" },
      { playerId: p1.id, attribute: "strength", outcome: "improved", day: "2027-04-14" },
    ]);
    await db.delete(attributeTraining);
  });

  it("yarıda bitirilen antrenmanın kazandırdığı ara puanlar oyuncuda kalır", async () => {
    const p1 = outfield[0]!;
    await db
      .update(players)
      .set({ attributeProgress: { agility: 0 } })
      .where(eq(players.id, p1.id));
    await setAttr(p1.id, "agility", 11);
    // 3 puanla günde 1/14: 7 günde turun yarısı.
    expect((await save(p1.id, "agility", 3)).statusCode).toBe(200);
    for (let day = 1; day <= 7; day++) {
      await db.transaction((tx) =>
        runAttributeTraining(
          tx as unknown as Db,
          `2027-05-${String(day).padStart(2, "0")}`,
          new Date(),
        ),
      );
    }
    expect((await call("DELETE", url(A.id, p1.id), cookieA)).statusCode).toBe(200);
    const [row] = await db.select().from(players).where(eq(players.id, p1.id));
    expect(attributeValue(row!.attributes, "agility")).toBe(11);
    expect(row!.attributeProgress.agility).toBeCloseTo(0.5, 9);
    expect(
      attributeValue(visibleAttributes(row!.attributes, row!.attributeProgress), "agility"),
    ).toBe(11.4);
    // Yeni antrenman sıfırdan başlar (yine toplam +1 tam puan verir).
    expect((await save(p1.id, "agility", 6)).statusCode).toBe(200);
    expect((await state()).programs.find((x) => x.playerId === p1.id)).toMatchObject({
      value: 11.4,
      progress: 0,
      daysLeft: 7,
    });
    await db.delete(attributeTraining);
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
    // İlerleme dolmak üzere: bugünün payıyla tam puan artar, tur biter, antrenman sürer.
    await db
      .update(players)
      .set({ potential: 100, attributeProgress: { stamina: 0.995 } })
      .where(eq(players.id, p1.id));
    await db.delete(attributeTraining).where(eq(attributeTraining.playerId, p1.id));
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
    const [still] = await db
      .select()
      .from(attributeTraining)
      .where(eq(attributeTraining.playerId, p1.id));
    expect(still).toMatchObject({ attribute: "stamina", points: 6 });
    expect(still!.progress).toBeCloseTo(0.99 + 1 / 7 - 1, 9);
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
    expect(await progressOf()).toBeCloseTo(1 / 7, 9);
    // Aynı gün ikinci kez işlenmez; ertesi gün yine ilerler.
    expect(await runDueAttributeTraining(db, at("2027-02-20", "09:00"))).toBeNull();
    expect(await runDueAttributeTraining(db, at("2027-02-21", "06:30"))).toBe("2027-02-21");
    expect(await progressOf()).toBeCloseTo(2 / 7, 9);
  });
});

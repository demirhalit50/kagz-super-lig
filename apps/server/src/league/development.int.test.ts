import {
  Rng,
  computeCurrentAbility,
  developPlayer,
  minutesPlayed,
  type DevelopmentContext,
} from "@kagz/engine";
import {
  ATTRIBUTE_CHANGE_WEEKS,
  ClubTrainingSchema,
  PlayerProfileSchema,
  attributeDiff,
  type Attributes,
} from "@kagz/shared";
import { and, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  developmentRuns,
  fixtures,
  matchEvents,
  matches,
  playerHistory,
  players,
  settings,
} from "../db/schema";
import { secretSeed } from "../domain/secret-seed";
import { runMatchday } from "../jobs/matchday";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import {
  developmentRules,
  playingTime,
  runDueDevelopment,
  runWeeklyDevelopment,
} from "./development";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let B: TestClub;
let cookieA: string;
let cookieB: string;

const total = (a: Attributes) =>
  Object.values(a).reduce(
    (sum, group) => sum + Object.values(group as Record<string, number>).reduce((s, v) => s + v, 0),
    0,
  );

describe("oynama durumu (S faktörü)", () => {
  it("dakikaların en az yarısı düzenli, altı az, sıfır hiç", () => {
    expect(playingTime(360, 360, 0.5)).toBe("regular");
    expect(playingTime(180, 360, 0.5)).toBe("regular");
    expect(playingTime(179, 360, 0.5)).toBe("partial");
    expect(playingTime(1, 360, 0.5)).toBe("partial");
    expect(playingTime(0, 360, 0.5)).toBe("none");
    // Kulübün hiç maçı yoksa oynamış sayılmaz.
    expect(playingTime(0, 0, 0.5)).toBe("none");
  });
});

describe.runIf(HAS_TEST_DB)("haftalık gelişim (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    // Büyük anlar kapalı: maçta potansiyeli artan oyuncu, aşağıdaki yeniden hesaplamayı bozmasın.
    await db.insert(settings).values({ key: "bigMoments.baseChance", value: 0 });
    app = await buildApp({ db, config: testConfig });
    cookieA = await login(app, A.email);
    cookieB = await login(app, B.email);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const call = (method: "GET" | "PUT", url: string, cookie?: string, payload?: unknown) =>
    app.inject({
      method,
      url,
      headers: cookie ? { cookie } : {},
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });
  const allPlayers = () => db.select().from(players).orderBy(players.id);
  const historyCount = async () =>
    (await db.select({ n: sql<number>`count(*)::int` }).from(playerHistory))[0]!.n;

  it("antrenman odağı: yalnızca sahibi görür ve değiştirir; hiç seçilmediyse dengeli", async () => {
    const url = `/api/clubs/${A.id}/training`;
    expect((await call("GET", url)).statusCode).toBe(401);
    expect((await call("GET", url, cookieB)).statusCode).toBe(403);
    expect((await call("PUT", url, cookieB, { focus: "physical" })).statusCode).toBe(403);
    expect(ClubTrainingSchema.parse((await call("GET", url, cookieA)).json())).toEqual({
      clubId: A.id,
      focus: "balanced",
      updatedAt: null,
    });
    expect((await call("PUT", url, cookieA, { focus: "kondisyon" })).statusCode).toBe(400);
    const saved = ClubTrainingSchema.parse(
      (await call("PUT", url, cookieA, { focus: "technical" })).json(),
    );
    expect(saved).toMatchObject({ clubId: A.id, focus: "technical" });
    expect(saved.updatedAt).not.toBeNull();
    expect(ClubTrainingSchema.parse((await call("GET", url, cookieA)).json())).toEqual(saved);
  });

  it("hafta bitmeden gelişim hesaplanmaz; bütün maçlar bitince bir kez hesaplanır", async () => {
    const id = await addFixture(db, A.id, B.id, 60);
    expect(await runDueDevelopment(db)).toEqual([]);
    expect((await runMatchday(db)).developed).toEqual([]);
    expect(await historyCount()).toBe(0);

    // Maç oynanır (saat geçti): haftanın tek maçı bitti, gelişim aynı çalışmada hesaplanır.
    await db
      .update(fixtures)
      .set({ scheduledAt: new Date(Date.now() - 60_000) })
      .where(eq(fixtures.id, id));
    const before = await allPlayers();
    const summary = await runMatchday(db);
    expect(summary.played).toHaveLength(1);
    expect(summary.developed).toEqual([1]);
    expect(summary.failed).toEqual([]);
    const [run] = await db.select().from(developmentRuns);
    expect(run).toMatchObject({ season: 1, week: 1, players: before.length });
    expect(await historyCount()).toBe(before.length);

    // İkinci kez çalışmaz.
    expect((await runMatchday(db)).developed).toEqual([]);
    expect(await runWeeklyDevelopment(db, 1, 1)).toBeNull();
    expect(await historyCount()).toBe(before.length);
  });

  it("her oyuncu motorun formülüyle gelişir: odak, süre ve sapma aynı tohumla yeniden hesaplanabilir", async () => {
    const before = await allPlayers();
    const id = await addFixture(db, B.id, A.id, -1, "scheduled", 2);
    expect((await runMatchday(db)).developed).toEqual([2]);
    const after = new Map((await allPlayers()).map((p) => [p.id, p]));

    // Süre: kulübün son maçlarında (1. ve 2. hafta) oynanan dakikalar.
    const played = await db.select().from(matches);
    expect(played).toHaveLength(2);
    const minutes = new Map<string, number>();
    for (const m of played) {
      const events = await db
        .select()
        .from(matchEvents)
        .where(eq(matchEvents.fixtureId, m.fixtureId))
        .orderBy(matchEvents.seq);
      const perPlayer = minutesPlayed(events as Parameters<typeof minutesPlayed>[0], m.lineups);
      for (const [playerId, value] of Object.entries(perPlayer)) {
        minutes.set(playerId, (minutes.get(playerId) ?? 0) + value);
      }
    }
    expect(played.some((m) => m.fixtureId === id)).toBe(true);

    const rules = await developmentRules(db);
    const seen = new Set<string>();
    for (const row of before) {
      const first = row.squad === "first";
      const ctx: DevelopmentContext = {
        // A'nın odağı teknik (önceki test), B dengeli; PAF her zaman dengeli ve düzenli.
        focus: first && row.clubId === A.id ? "technical" : "balanced",
        playingTime: first ? playingTime(minutes.get(row.id) ?? 0, 180, 0.5) : "regular",
      };
      seen.add(ctx.playingTime);
      const expected = developPlayer(
        {
          age: row.age,
          position: row.position,
          attributes: row.attributes,
          progress: row.attributeProgress,
          potential: row.potential,
          growthRate: row.growthRate,
          personality: row.personality,
        },
        ctx,
        rules,
        new Rng(secretSeed(`kagz-development:1:2:${row.id}`)),
      );
      const now = after.get(row.id)!;
      expect(now.attributes).toEqual(expected.attributes);
      expect(now.attributeProgress).toEqual(expected.progress);
      expect(now.currentAbility).toBe(expected.currentAbility);
    }
    // Kadroda hem düzenli oynayan hem hiç oynamayan var (20 kişilik kadro, 11 + yedekler).
    expect(seen.has("regular")).toBe(true);
    expect(seen.has("none")).toBe(true);
  });

  it("sezon boyunca: gençler gelişir, 29 yaş ve üstü değişmez, kimse potansiyelini geçmez", async () => {
    const start = new Map((await allPlayers()).map((p) => [p.id, p]));
    for (let round = 3; round <= 12; round++) {
      await addFixture(
        db,
        round % 2 ? A.id : B.id,
        round % 2 ? B.id : A.id,
        -1,
        "scheduled",
        round,
      );
      const summary = await runMatchday(db);
      expect(summary.developed).toEqual([round]);
    }
    const end = await allPlayers();
    let grown = 0;
    for (const row of end) {
      const was = start.get(row.id)!;
      expect(row.currentAbility).toBe(computeCurrentAbility(row.attributes, row.position));
      expect(row.currentAbility).toBeLessThanOrEqual(row.potential);
      // Gelişim hiçbir özelliği düşürmez (gerileme yaşlanmanın işidir).
      expect(total(row.attributes)).toBeGreaterThanOrEqual(total(was.attributes));
      if (row.age >= 29) expect(row.attributes).toEqual(was.attributes);
      else if (total(row.attributes) > total(was.attributes)) grown++;
    }
    // Potansiyeline uzak gençler toplamda belirgin gelişir (tek tek sapma rastgeledir).
    const young = end.filter(
      (p) => p.age <= 24 && start.get(p.id)!.currentAbility < p.potential - 5,
    );
    expect(young.length).toBeGreaterThan(3);
    // Ölçü özellik puanıdır (MY yuvarlandığı için kaba kalır). Beklenen ~30 puan; sapma, oyuncu
    // kimliğinden türeyen tohuma bağlı olduğundan eşik bilerek düşük.
    const points = young.reduce(
      (sum, p) => sum + total(p.attributes) - total(start.get(p.id)!.attributes),
      0,
    );
    expect(points).toBeGreaterThanOrEqual(5);
    expect(grown).toBeGreaterThan(0);

    // Geçmiş: her hafta, her oyuncu için bir kayıt (oyuncu profilindeki grafik bundan çizilir).
    const weeks = await db
      .select({ week: playerHistory.week, n: sql<number>`count(*)::int` })
      .from(playerHistory)
      .where(eq(playerHistory.season, 1))
      .groupBy(playerHistory.week);
    expect(weeks).toHaveLength(12);
    expect(weeks.every((w) => w.n === end.length)).toBe(true);
    const one = end[0]!;
    const [last] = await db
      .select()
      .from(playerHistory)
      .where(and(eq(playerHistory.playerId, one.id), eq(playerHistory.week, 12)));
    expect(last).toMatchObject({ currentAbility: one.currentAbility, attributes: one.attributes });

    // Gelişim okları: güncel özellik eksi 4 hafta önceki kayıt; yalnızca değişenler.
    const [eight] = await db
      .select()
      .from(playerHistory)
      .where(and(eq(playerHistory.playerId, one.id), eq(playerHistory.week, 8)));
    const res = await call("GET", `/api/players/${one.id}`, cookieA);
    const body = PlayerProfileSchema.parse(res.json());
    expect(body.attributeChanges).toEqual({
      weeks: ATTRIBUTE_CHANGE_WEEKS,
      changes: attributeDiff(one.attributes, eight!.attributes),
    });
    const grownYoung = young.find((p) => total(p.attributes) > total(start.get(p.id)!.attributes));
    if (grownYoung) {
      const r = PlayerProfileSchema.parse(
        (await call("GET", `/api/players/${grownYoung.id}`, cookieA)).json(),
      );
      expect(Object.values(r.attributeChanges!.changes).every((d) => d > 0)).toBe(true);
    }
  }, 120_000);

  it("ertelenen maçı olan hafta bekler; gizli ilerleme hiçbir yanıtta yok", async () => {
    const postponed = await addFixture(db, A.id, B.id, 60, "postponed", 13);
    await addFixture(db, B.id, A.id, -1, "scheduled", 14);
    expect((await runMatchday(db)).developed).toEqual([14]);
    await db
      .update(fixtures)
      .set({ status: "scheduled", scheduledAt: new Date(Date.now() - 60_000) })
      .where(eq(fixtures.id, postponed));
    expect((await runMatchday(db)).developed).toEqual([13]);

    for (const url of [`/api/clubs/${A.id}`, `/api/players/${A.first[0]}`]) {
      const res = await call("GET", url, cookieA);
      expect(res.statusCode).toBe(200);
      for (const hidden of [
        "attributeProgress",
        "attribute_progress",
        "growthRate",
        'potential"',
      ]) {
        expect(res.body).not.toContain(hidden);
      }
    }
  });
});

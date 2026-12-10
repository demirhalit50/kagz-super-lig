import { SquadConditionSchema } from "@kagz/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { matchInputs, matches, players } from "../db/schema";
import { nextMorale } from "../domain/morale";
import { runMatchday } from "../jobs/matchday";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { moraleRules, resetMorale } from "./morale";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let B: TestClub;
let cookieA: string;
let first: string;
/** Morali önceden yüksek ve düşük olan iki oyuncu, sözleşmesi bu sezon biten bir oyuncu. */
let high: string;
let low: string;
let expiring: string;

const inMinutes = (m: number) => new Date(Date.now() + m * 60_000);
const DAY = 24 * 60;

describe.runIf(HAS_TEST_DB)("oyuncu morali (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    app = await buildApp({ db, config: testConfig });
    cookieA = await login(app, A.email);
    first = await addFixture(db, A.id, B.id, 30);
    await addFixture(db, B.id, A.id, 3 * DAY, "scheduled", 2);
    [high, low, expiring] = [A.first[0]!, A.first[1]!, A.first[2]!];
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const condition = async () => {
    const res = await app.inject({
      method: "GET",
      url: `/api/clubs/${A.id}/condition`,
      headers: { cookie: cookieA },
    });
    expect(res.statusCode).toBe(200);
    return SquadConditionSchema.parse(res.json());
  };
  const moraleOf = async (id: string) =>
    (await condition()).players.find((p) => p.playerId === id)!.morale;
  const setMorale = (id: string, morale: number) =>
    db.update(players).set({ morale }).where(eq(players.id, id));

  it("maçtan önce herkes normal; seviye puandan, etki ayardan gelir", async () => {
    const squad = await condition();
    expect(squad.players.every((p) => p.morale.level === 0 && p.morale.effect === 0)).toBe(true);
    expect(squad.players.every((p) => p.morale.reasons.length === 0)).toBe(true);
    await setMorale(high, 7);
    await setMorale(low, -3);
    await db.update(players).set({ contractUntilSeason: 1 }).where(eq(players.id, expiring));
    expect(await moraleOf(high)).toEqual({ level: 2, effect: 0.5, reasons: [] });
    expect(await moraleOf(low)).toEqual({ level: -1, effect: -0.25, reasons: [] });
  });

  it("kilitte seviye ve etki girdiyle dondurulur; normal moral girdiye yazılmaz", async () => {
    const summary = await runMatchday(db);
    expect(summary.locked).toEqual([first]);
    const [row] = await db.select().from(matchInputs).where(eq(matchInputs.fixtureId, first));
    const input = row!.input;
    expect(input.config.moraleEffect).toBe(0.25);
    const byId = new Map(input.home.players.map((p) => [p.id, p]));
    expect(byId.get(high)?.morale).toBe(2);
    expect(byId.get(low)?.morale).toBe(-1);
    expect(input.home.players.filter((p) => p.morale !== undefined)).toHaveLength(2);
    expect(input.away.players.every((p) => p.morale === undefined)).toBe(true);
    // Kilitten sonra puan değişse de maçta geçerli olan (dondurulan) seviye görünür.
    await setMorale(high, 0);
    expect(await moraleOf(high)).toEqual({ level: 2, effect: 0.5, reasons: [] });
    await setMorale(high, 7);
  });

  it("maç kesinleşince A takımın morali sonuca, ilk 11'e, maç puanına ve sözleşmeye göre değişir", async () => {
    const before = new Map(
      (await db.select().from(players).where(eq(players.clubId, A.id))).map((p) => [p.id, p]),
    );
    const summary = await runMatchday(db, { now: inMinutes(31) });
    expect(summary.played.map((p) => p.fixtureId)).toEqual([first]);
    const [match] = await db.select().from(matches).where(eq(matches.fixtureId, first));
    const goals = match!.homeScore - match!.awayScore;
    const result = goals > 0 ? "win" : goals < 0 ? "loss" : "draw";
    const starters = new Set(match!.lineups.home.map((p) => p.playerId));
    const ratings = new Map(match!.ratings!.home.map((r) => [r.playerId, r.rating]));
    const rules = await moraleRules(db);
    const after = await db.select().from(players).where(eq(players.clubId, A.id));
    for (const p of after.filter((r) => r.squad === "first")) {
      const expected = nextMorale(
        before.get(p.id)!.morale,
        p.personality,
        {
          result,
          derby: false,
          started: starters.has(p.id),
          rating: ratings.get(p.id) ?? null,
          wantsPlayingTime: false,
          contractEnding: p.id === expiring,
        },
        rules,
      );
      expect({ id: p.id, morale: p.morale, reasons: p.moraleReasons }).toEqual({
        id: p.id,
        morale: expected.points,
        reasons: expected.reasons,
      });
    }
    // İlk 11 ve sözleşme nedenleri yazıldı; yüksek moral normale doğru döndü.
    const reasons = (id: string) =>
      after.find((p) => p.id === id)!.moraleReasons!.map((r) => r.kind);
    expect(after.filter((p) => p.moraleReasons?.some((r) => r.kind === "started"))).toHaveLength(
      11,
    );
    expect(reasons(expiring)).toContain("contractEnding");
    expect(reasons(high)).toContain("settle");
    // PAF oyuncusu etkilenmez.
    expect(after.find((p) => p.id === A.paf)!.morale).toBe(0);
    // Kadro ekranı sıradaki maç için güncel seviyeyi ve son değişimin nedenlerini gösterir.
    const shown = await moraleOf(expiring);
    expect(shown.reasons).toEqual(after.find((p) => p.id === expiring)!.moraleReasons);
  });

  it("sezon sonunda herkesin morali normale döner", async () => {
    await resetMorale(db);
    const rows = await db.select().from(players).where(eq(players.clubId, A.id));
    expect(rows.every((p) => p.morale === 0 && p.moraleReasons === null)).toBe(true);
    expect((await condition()).players.every((p) => p.morale.level === 0)).toBe(true);
  });
});

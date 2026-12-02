import { ClubDetailSchema, PlayerProfileSchema, type PlayerPublic } from "@kagz/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { coaches, players } from "../db/schema";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { login, seedTestLeague, testConfig, type TestClub } from "../test/league";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let B: TestClub;
let C: TestClub;
/** A'nın hocası en iyi (oyuncu tanıma 20), B'ninki orta (10), C'nin hocası yok. */
let cookieA: string;
let cookieB: string;
let cookieC: string;

const coach = (clubId: string, playerJudging: number) => ({
  clubId,
  firstName: "Antrenör",
  lastName: String(playerJudging),
  age: 50,
  attributes: {
    tacticalKnowledge: 10,
    attackingTraining: 10,
    defensiveTraining: 10,
    fitnessCoaching: 10,
    youthDevelopment: 10,
    playerJudging,
  },
});

const get = (url: string, cookie?: string) =>
  app.inject({ method: "GET", url, headers: cookie ? { cookie } : {} });
const squad = async (clubId: string, cookie?: string): Promise<Map<string, PlayerPublic>> => {
  const res = await get(`/api/clubs/${clubId}`, cookie);
  expect(res.statusCode).toBe(200);
  return new Map(ClubDetailSchema.parse(res.json()).players.map((p) => [p.id, p]));
};
const width = (p: PlayerPublic) => p.potentialRange.max - p.potentialRange.min;

describe.runIf(HAS_TEST_DB)("potansiyel aralığı: bakanın hocasına göre (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
    await db.insert(coaches).values([coach(A.id, 20), coach(B.id, 10)]);
    app = await buildApp({ db, config: testConfig });
    cookieA = await login(app, A.email);
    cookieB = await login(app, B.email);
    cookieC = await login(app, C.email);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("iyi hoca dar (±4), orta hoca ±8, hocasız ve ziyaretçi en geniş (±12) görür; hepsi iç içe", async () => {
    const truth = new Map(
      (await db.select().from(players).where(eq(players.clubId, C.id))).map((p) => [p.id, p]),
    );
    const narrow = await squad(C.id, cookieA);
    const middle = await squad(C.id, cookieB);
    const own = await squad(C.id, cookieC);
    const guest = await squad(C.id);
    expect(narrow.size).toBe(20);

    let exact = 0;
    for (const [id, a] of narrow) {
      const b = middle.get(id)!;
      const c = own.get(id)!;
      const { potential, currentAbility } = truth.get(id)!;
      for (const [p, half] of [
        [a, 4],
        [b, 8],
        [c, 12],
      ] as const) {
        expect(p.potentialRange.min).toBeLessThanOrEqual(potential);
        expect(p.potentialRange.max).toBeGreaterThanOrEqual(potential);
        expect(p.potentialRange.min).toBeGreaterThanOrEqual(currentAbility);
        expect(width(p)).toBeLessThanOrEqual(2 * half);
        if (width(p) === 2 * half) exact++;
      }
      // Dar aralık geniş aralığın içinde: aralıkları yan yana koymak en darından fazlasını söylemez.
      expect(b.potentialRange.min).toBeLessThanOrEqual(a.potentialRange.min);
      expect(b.potentialRange.max).toBeGreaterThanOrEqual(a.potentialRange.max);
      expect(c.potentialRange.min).toBeLessThanOrEqual(b.potentialRange.min);
      expect(c.potentialRange.max).toBeGreaterThanOrEqual(b.potentialRange.max);
      // Kendi oyuncusuna bakan sahip ayrıcalıklı değil; giriş yapmayan da en genişi görür.
      expect(guest.get(id)!.potentialRange).toEqual(c.potentialRange);
    }
    // Sınıra (MY ya da 100) dayanmayan aralıkların genişliği tam 2 × yarı genişliktir.
    expect(exact).toBeGreaterThan(30);
  });

  it("oyuncu profili aynı bakana aynı aralığı verir; gizli tohum hiçbir yanıtta yok", async () => {
    const list = await squad(C.id, cookieA);
    const id = C.first[0]!;
    const res = await get(`/api/players/${id}`, cookieA);
    expect(res.statusCode).toBe(200);
    const profile = PlayerProfileSchema.parse(res.json());
    expect(profile.player.potentialRange).toEqual(list.get(id)!.potentialRange);
    expect(
      PlayerProfileSchema.parse((await get(`/api/players/${id}`, cookieC)).json()).player
        .potentialRange,
    ).toEqual((await squad(C.id, cookieC)).get(id)!.potentialRange);

    const body = res.body + (await get(`/api/clubs/${C.id}`, cookieA)).body;
    expect(body).not.toMatch(/rangeSeed|range_seed|bigMoments/);
    const seeds = await db.select({ seed: players.rangeSeed }).from(players);
    expect(new Set(seeds.map((s) => s.seed)).size).toBe(seeds.length);
    for (const { seed } of seeds) expect(body).not.toContain(seed);
  });

  it("büyük andan sonra aralık yeniden çekilir ve yeni değeri içerir", async () => {
    const before = await squad(C.id, cookieA);
    const rows = (await db.select().from(players).where(eq(players.clubId, C.id))).filter(
      (p) => p.squad === "first",
    );
    let moved = 0;
    for (const row of rows) {
      if (row.potential > 90) continue;
      await db
        .update(players)
        .set({ potential: row.potential + 3, bigMomentsUsed: 1 })
        .where(eq(players.id, row.id));
    }
    const after = await squad(C.id, cookieA);
    for (const row of rows) {
      if (row.potential > 90) continue;
      const range = after.get(row.id)!.potentialRange;
      expect(range.min).toBeLessThanOrEqual(row.potential + 3);
      expect(range.max).toBeGreaterThanOrEqual(row.potential + 3);
      if (range.min - before.get(row.id)!.potentialRange.min !== 3) moved++;
    }
    // Kaydırma aynı kalsaydı herkesin aralığı tam 3 kayardı: artışın miktarı okunurdu.
    expect(moved).toBeGreaterThan(rows.length / 2);
  });
});

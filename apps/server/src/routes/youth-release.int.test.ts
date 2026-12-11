import { ReleasePlayerResponseSchema, YouthSquadSchema } from "@kagz/shared";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { budgetTransactions, clubs, players } from "../db/schema";
import { startSeason } from "../league/service";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { login, seedTestLeague, testConfig, type TestClub } from "../test/league";

const DAY = 86_400_000;
const inDays = (d: number) => new Date(Date.now() + d * DAY).toISOString().slice(0, 10);

/** GAME_DESIGN › PAF takım ve altyapı › Serbest bırakma. */
describe.runIf(HAS_TEST_DB)("PAF oyuncusunu serbest bırakma (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let cookieA: string;
  let cookieB: string;

  const call = (method: "GET" | "PUT" | "POST", url: string, cookie: string, payload?: object) =>
    app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
  const squadOf = async (clubId: string) =>
    YouthSquadSchema.parse((await call("GET", `/api/clubs/${clubId}/youth`, cookieA)).json());
  const release = (cookie: string, clubId: string, playerId: string) =>
    call("POST", `/api/clubs/${clubId}/players/${playerId}/release`, cookie);
  const row = async (id: string) => (await db.select().from(players).where(eq(players.id, id)))[0]!;
  const budget = async (clubId: string) =>
    (await db.select().from(clubs).where(eq(clubs.id, clubId)))[0]!.budget;

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    app = await buildApp({ db, config: testConfig });
    cookieA = await login(app, A.email);
    cookieB = await login(app, B.email);
    await startSeason(db, { startsOn: inDays(10), actor: null });
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("tazminatsız bırakılır; PAF ve maç kadrosundan çıkar, sıradaki havuza serbest düşer", async () => {
    const before = await squadOf(A.id);
    const ids = before.players.map((p) => p.player.id);
    const lineup = { starters: ids.slice(0, 11), bench: ids.slice(11) };
    expect(
      (await call("PUT", `/api/clubs/${A.id}/youth/lineup`, cookieA, { lineup })).statusCode,
    ).toBe(200);
    // İlk 11'deki bir genç; sezon sonu kararı da verilmiş olsun (bırakılınca düşmeli).
    const leaving = lineup.starters[3]!;
    await db.update(players).set({ age: 21 }).where(eq(players.id, leaving));
    const decided = await call("PUT", `/api/clubs/${A.id}/youth/decisions/${leaving}`, cookieA, {
      decision: "pool",
    });
    expect(decided.statusCode).toBe(200);
    const budgetBefore = await budget(A.id);

    const res = await release(cookieA, A.id, leaving);
    expect(res.statusCode).toBe(200);
    expect(ReleasePlayerResponseSchema.parse(res.json()).compensation).toBe(0);
    expect(await budget(A.id)).toBe(budgetBefore);
    // Tazminat 0: bütçe hareketi yazılmaz.
    const moves = await db
      .select()
      .from(budgetTransactions)
      .where(
        and(
          eq(budgetTransactions.clubId, A.id),
          eq(budgetTransactions.kind, "releaseCompensation"),
        ),
      );
    expect(moves).toHaveLength(0);

    // Serbest oyuncu: kulüpsüz, PAF'ta değil, kararı düştü; ligden ayrılmadı (havuza girer).
    expect(await row(leaving)).toMatchObject({
      clubId: null,
      squad: "first",
      ageOutDecision: null,
      pooledByClubId: null,
      retiredSeason: null,
    });
    const after = await squadOf(A.id);
    expect(after.players.map((p) => p.player.id)).not.toContain(leaving);
    expect(after.decisions).toEqual({});
    // Yerine ilk yedek geçer.
    expect(after.lineup!.starters).not.toContain(leaving);
    expect(after.lineup!.starters[3]).toBe(lineup.bench[0]);
    expect(after.lineup!.bench).toEqual(lineup.bench.slice(1));
  });

  it("dolgu genç ligden ayrılır; başkasının gencini bırakamazsın", async () => {
    const [filler] = (await squadOf(A.id)).players.map((p) => p.player.id);
    await db.update(players).set({ youthFiller: true }).where(eq(players.id, filler!));
    expect((await release(cookieA, A.id, filler!)).statusCode).toBe(200);
    expect(await row(filler!)).toMatchObject({ clubId: null, squad: "first", retiredSeason: 1 });

    const theirs = (await squadOf(B.id)).players[0]!.player.id;
    expect((await release(cookieA, B.id, theirs)).statusCode).toBe(403);
    expect((await release(cookieA, A.id, theirs)).statusCode).toBe(404);
    expect((await release(cookieB, B.id, theirs)).statusCode).toBe(200);
  });
});

import { FriendlySchema, type Friendly } from "@kagz/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { fixtures } from "../db/schema";
import { runMatchday } from "../jobs/matchday";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { PRE_SEASON } from "./competition";
import { currentSeason, joinsSeasonOf, startSeason } from "./service";

const MIN = 60_000;
const HOUR = 60 * MIN;

/**
 * Sezon başlamadan (ör. lig sıfırlandıktan sonra) dostluk maçı (GAME_DESIGN › Dostluk maçı: "her
 * zaman, sezon içinde ve dışında"). Maç sezon öncesine yazılır ve hiçbir yer onu başlamış bir
 * sezon sanmaz.
 */
describe.runIf(HAS_TEST_DB)("sezon öncesi dostluk maçı (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  const clock = Date.now();

  const call = (url: string, cookie: string, payload?: object) =>
    app.inject({
      method: "POST",
      url: `/api${url}`,
      headers: { cookie },
      ...(payload ? { payload } : {}),
    });
  const ok = (res: { statusCode: number; json: () => unknown }): Friendly => {
    expect(res.statusCode).toBe(200);
    return FriendlySchema.parse(res.json());
  };

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    app = await buildApp({ db, config: testConfig, now: () => new Date(clock) });
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("teklif edilir, kabul edilir, oynanır; ilk sezon yine 1. sezon olarak başlar", async () => {
    expect(await db.select().from(fixtures)).toEqual([]);
    const kickoff = clock + 6 * HOUR;
    const t = ok(
      await call(`/clubs/${A.id}/friendlies`, await login(app, A.email), {
        opponentClubId: B.id,
        scheduledAt: new Date(kickoff).toISOString(),
      }),
    );
    const accepted = ok(
      await call(`/clubs/${B.id}/friendlies/${t.id}/accept`, await login(app, B.email)),
    );
    expect(accepted.status).toBe("accepted");
    const [fx] = await db.select().from(fixtures).where(eq(fixtures.id, accepted.fixture!.id));
    expect(fx).toMatchObject({ competition: "friendly", season: PRE_SEASON, round: 1 });

    // Sezon öncesi maç bir sezon başlamış gibi görünmez.
    expect(await currentSeason(db)).toBe(1);
    expect((await joinsSeasonOf(db))(A.id)).toBeUndefined();

    const summary = await runMatchday(db, { now: new Date(kickoff + MIN) });
    expect(summary.failed).toEqual([]);
    expect(summary.played.map((p) => p.fixtureId)).toEqual([fx!.id]);

    const started = await startSeason(db, {
      startsOn: new Date(clock + 3 * 86_400_000).toISOString().slice(0, 10),
      actor: null,
    });
    expect(started.season).toBe(1);
    // Sezon öncesi maç yerinde kalır; yeni sezonun dostlukları o sezona yazılır.
    const [kept] = await db.select().from(fixtures).where(eq(fixtures.id, fx!.id));
    expect(kept).toMatchObject({ season: PRE_SEASON, status: "played" });
    expect(await currentSeason(db)).toBe(1);
  });
});

import { ManagerProfileSchema } from "@kagz/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { clubs, matches, news } from "../db/schema";
import { managerOfMonth, walletTransactions } from "../db/schema-social";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { runDueManagerOfMonth } from "./manager-of-month";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let B: TestClub;
let C: TestClub;
let cookie = "";
const DAY_MIN = 24 * 60;

describe.runIf(HAS_TEST_DB)("ayın menajeri (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
    // C bot kulüp: her maçı kazansa da seçilmez.
    await db.update(clubs).set({ ownerUserId: null }).where(eq(clubs.id, C.id));
    app = await buildApp({ db, config: testConfig });
    cookie = await login(app, A.email);

    const play = async (round: number, home: string, away: string, hs: number, as: number) => {
      const id = await addFixture(db, home, away, -(10 - round) * DAY_MIN, "played", round);
      await db.insert(matches).values({
        fixtureId: id,
        homeScore: hs,
        awayScore: as,
        stats: {} as never,
        lineups: { home: [], away: [] } as never,
        engineInput: {},
        positions: [],
      });
    };
    // 1–4. haftalar: A 7 puan, B 1 puan, C (bot) 9 puan.
    await play(1, A.id, B.id, 2, 0);
    await play(2, C.id, A.id, 1, 0);
    await play(3, B.id, C.id, 0, 1);
    await play(4, A.id, B.id, 1, 1);
    await play(4, C.id, A.id, 2, 1);
    await play(3, A.id, B.id, 3, 0);
    // 5. hafta oynanmadı: 2. blok seçilmez.
    await addFixture(db, B.id, A.id, 3 * DAY_MIN, "scheduled", 5);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("biten blok: en çok puanlı menajer, jeton ve haber bir kez", async () => {
    expect(await runDueManagerOfMonth(db, new Date())).toEqual([1]);
    const [row] = await db.select().from(managerOfMonth);
    expect(row).toMatchObject({
      season: 1,
      block: 1,
      fromRound: 1,
      toRound: 4,
      clubId: A.id,
      points: 7,
      reward: 500,
    });
    const txs = await db
      .select()
      .from(walletTransactions)
      .where(eq(walletTransactions.kind, "managerOfMonth"));
    expect(txs).toHaveLength(1);
    expect(txs[0]).toMatchObject({ userId: row!.userId, amount: 500 });
    const items = await db.select().from(news).where(eq(news.title, "Ayın menajeri: Sahip 1"));
    expect(items).toHaveLength(1);

    expect(await runDueManagerOfMonth(db, new Date())).toEqual([]);
    expect(await db.select().from(managerOfMonth)).toHaveLength(1);
  });

  it("menajer sayfasında görünür", async () => {
    const [row] = await db.select().from(managerOfMonth);
    const res = await app.inject({
      method: "GET",
      url: `/api/managers/${row!.userId}`,
      headers: { cookie },
    });
    expect(res.statusCode).toBe(200);
    const profile = ManagerProfileSchema.parse(res.json());
    expect(profile.managerOfMonth).toEqual([
      expect.objectContaining({ season: 1, fromRound: 1, toRound: 4, clubId: A.id, points: 7 }),
    ]);
  });
});

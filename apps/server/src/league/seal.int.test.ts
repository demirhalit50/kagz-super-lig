import { DailySealDetailSchema, DailySealSchema } from "@kagz/shared";
import { eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { budgetTransactions, dailySeals, news } from "../db/schema";
import { runMatchday } from "../jobs/matchday";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { dayLeaves, sealDueDays, sealHash } from "./seal";

/** Zincirleme kayıt (GAME_DESIGN › Admin paneli ve güven › Zincirleme kayıt). */
describe.runIf(HAS_TEST_DB)("günün mührü (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let cookie: string;

  // İstanbul saatiyle 8 Aralık 01:00 ve 05:00 (UTC+3).
  const night = new Date("2026-12-07T22:00:00Z");
  const morning = new Date("2026-12-08T02:00:00Z");

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    app = await buildApp({ db, config: testConfig });
    cookie = await login(app, A.email);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("dünün kayıtları mühürlenir, haber yazılır; zincir sürer; mühür değiştirilemez", async () => {
    // 7 Aralık (İstanbul): bir maç ve bir bütçe hareketi.
    const fixtureId = await addFixture(db, A.id, B.id, -1);
    await db.execute(
      sql`update fixtures set scheduled_at = now() - interval '1 minute' where id = ${fixtureId}`,
    );
    await runMatchday(db);
    await db.execute(
      sql`update matches set played_at = '2026-12-07T15:00:00Z' where fixture_id = ${fixtureId}`,
    );
    // Kurulumun ve maçın kendi bütçe hareketleri bu iki günün dışına alınır.
    await db.execute(sql`update budget_transactions set created_at = '2026-11-01T12:00:00Z'`);
    await db.insert(budgetTransactions).values({
      clubId: A.id,
      amount: 1000,
      kind: "opening",
      description: "Test geliri",
      createdAt: new Date("2026-12-07T20:59:00Z"),
    });
    // Ertesi güne (İstanbul) düşen hareket 7 Aralık'a girmez.
    await db.insert(budgetTransactions).values({
      clubId: A.id,
      amount: 5,
      kind: "opening",
      description: "Gece yarısından sonra",
      createdAt: new Date("2026-12-07T21:01:00Z"),
    });

    // Saat gelmeden mühürlenmez.
    expect(await sealDueDays(db, night)).toEqual([]);
    expect(await sealDueDays(db, morning)).toEqual(["2026-12-07"]);
    expect(await sealDueDays(db, morning)).toEqual([]);

    const [seal] = await db.select().from(dailySeals);
    expect(seal!.prevHash).toBeNull();
    expect(seal!.leaves.map((l) => l.kind)).toEqual(["match", "budget"]);
    expect(seal!.leaves[0]!.ref).toBe(fixtureId);
    // Yeniden hesaplanan mühür tutar.
    const leaves = await dayLeaves(db, "2026-12-07", "Europe/Istanbul");
    expect(sealHash(null, "2026-12-07", leaves)).toBe(seal!.hash);

    const [item] = await db.select().from(news).where(eq(news.kind, "seal"));
    expect(item).toMatchObject({ source: "system", author: "Lig kâtibi", title: "7 Aralık mührü" });
    expect(item!.body).toContain(seal!.hash);
    expect(item!.body).toContain("1 maç, 0 açık artırma satışı, 0 takas, 1 bütçe hareketi");

    // Sonraki gün zinciri sürdürür; kaydı olmayan gün haber yazılmaz.
    expect(await sealDueDays(db, new Date("2026-12-09T02:00:00Z"))).toEqual(["2026-12-08"]);
    const second = await db.select().from(dailySeals).where(eq(dailySeals.day, "2026-12-08"));
    expect(second[0]!.prevHash).toBe(seal!.hash);
    expect(second[0]!.leaves.map((l) => l.kind)).toEqual(["budget"]);
    expect(await db.select().from(news).where(eq(news.kind, "seal"))).toHaveLength(2);

    // Sonradan değişen kayıt mührü tutturmaz; mühür satırı değiştirilemez.
    await db.execute(
      sql`update matches set home_score = home_score + 1 where fixture_id = ${fixtureId}`,
    );
    const changed = await dayLeaves(db, "2026-12-07", "Europe/Istanbul");
    expect(sealHash(null, "2026-12-07", changed)).not.toBe(seal!.hash);
    await expect(
      db.execute(sql`update daily_seals set hash = 'x' where day = '2026-12-07'`),
    ).rejects.toThrow();
    await expect(db.execute(sql`delete from daily_seals`)).rejects.toThrow();

    // Uçlar: liste ve günün özetleri.
    const list = z
      .array(DailySealSchema)
      .parse((await app.inject({ url: "/api/seals", headers: { cookie } })).json());
    expect(list.map((s) => s.day)).toEqual(["2026-12-08", "2026-12-07"]);
    expect(list[1]!.counts).toEqual({ match: 1, auction: 0, trade: 0, budget: 1 });
    const detail = DailySealDetailSchema.parse(
      (await app.inject({ url: "/api/seals/2026-12-07", headers: { cookie } })).json(),
    );
    expect(detail.leaves).toEqual(seal!.leaves);
    expect(
      (await app.inject({ url: "/api/seals/2026-01-01", headers: { cookie } })).statusCode,
    ).toBe(404);
  });
});

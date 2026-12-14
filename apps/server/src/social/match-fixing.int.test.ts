import { autoPickTactic } from "@kagz/engine";
import {
  MatchFixingCasesSchema,
  MatchFixingDetailSchema,
  MatchFixingPenaltyResultSchema,
  MatchFixingSimulationSchema,
  type Tactic,
} from "@kagz/shared";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  auditLog,
  budgetTransactions,
  fixtures,
  inboxMessages,
  news,
  players,
  pointDeductions,
  settings,
  tactics,
  users,
} from "../db/schema";
import { coupons, matchFixingScores, walletTransactions } from "../db/schema-social";
import { runMatchday } from "../jobs/matchday";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { balanceOf } from "./betting";
import { isClosedDoorFixture, matchFixingMorale } from "./match-fixing-penalty";
import { runDueMatchFixingSimulation } from "./match-fixing-simulation";
import {
  addAdmin,
  addFixture,
  login,
  seedTestLeague,
  testConfig,
  type TestClub,
} from "../test/league";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let B: TestClub;
let adminCookie: string;
let ownerCookie: string;
let fixtureId: string;

describe.runIf(HAS_TEST_DB)("şike tespiti (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    app = await buildApp({ db, config: testConfig });
    adminCookie = await login(app, await addAdmin(db));
    ownerCookie = await login(app, B.email);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const call = (url: string, cookie: string) =>
    app.inject({ method: "GET", url: `/api${url}`, headers: { cookie } });

  /** Kaleye saha oyuncusu, en pasif taktik. */
  const sabotage = async (club: TestClub): Promise<Tactic> => {
    const squad = await db
      .select({
        id: players.id,
        position: players.position,
        currentAbility: players.currentAbility,
      })
      .from(players)
      .where(and(eq(players.clubId, club.id), eq(players.squad, "first")));
    const auto = autoPickTactic(squad);
    const used = new Set(auto.lineup.map((s) => s.playerId));
    const outfield = squad.find((p) => p.position !== "GK" && !used.has(p.id))!;
    const lineup = auto.lineup.map((s) => (s.slot === 0 ? { ...s, playerId: outfield.id } : s));
    const tactic: Tactic = {
      ...auto,
      lineup,
      bench: auto.bench.filter((id) => id !== outfield.id),
      instructions: { ...auto.instructions, mentality: 1, pressing: 1 },
    };
    await db.insert(tactics).values({ clubId: club.id, tactic });
    return tactic;
  };

  it("lig maçı bitince puan yazılır, eşiği geçen için adminlere kırmızı bülten", async () => {
    await sabotage(A);
    const id = await addFixture(db, A.id, B.id, -1);
    fixtureId = id;
    for (let i = 0; i < 3; i++) {
      const [f] = await db.select().from(fixtures).where(eq(fixtures.id, id));
      if (f!.status === "played") break;
      await runMatchday(db);
    }
    const [f] = await db.select().from(fixtures).where(eq(fixtures.id, id));
    expect(f!.status).toBe("played");

    const scores = await db
      .select()
      .from(matchFixingScores)
      .where(eq(matchFixingScores.fixtureId, id));
    const a = scores.find((s) => s.clubId === A.id)!;
    const b = scores.find((s) => s.clubId === B.id)!;
    expect(a.flagged).toBe(true);
    expect(a.signals.map((s) => s.kind)).toEqual(
      expect.arrayContaining(["strength", "position", "passive"]),
    );
    expect(a.played).toHaveLength(11);
    expect(b.points).toBeLessThan(a.points);

    const [admin] = await db.select().from(users).where(eq(users.role, "admin"));
    const inbox = await db
      .select()
      .from(inboxMessages)
      .where(and(eq(inboxMessages.userId, admin!.id), eq(inboxMessages.topic, "matchFixing")));
    expect(inbox).toHaveLength(1);
    expect(inbox[0]!.path).toBe(`/admin/match-fixing/${id}`);
    // Menajerlere bülten gitmez.
    const others = await db
      .select()
      .from(inboxMessages)
      .where(eq(inboxMessages.topic, "matchFixing"));
    expect(others).toHaveLength(1);

    // Liste yalnızca admine; kendi kulübü olmayan admin karar verebilir.
    expect((await call("/admin/match-fixing", ownerCookie)).statusCode).toBe(403);
    const list = MatchFixingCasesSchema.parse(
      (await call("/admin/match-fixing", adminCookie)).json(),
    );
    expect(list.cases).toHaveLength(1);
    expect(list.cases[0]).toMatchObject({ fixtureId: id, ownClub: false });
    expect(list.cases[0]!.suspects[0]).toMatchObject({
      clubId: A.id,
      flagged: true,
      status: "open",
    });

    // İşlem kaydı: bülten yalnızca adminlere görünür.
    expect(
      await db.select().from(auditLog).where(eq(auditLog.action, "matchFixing.flag")),
    ).toHaveLength(1);
    const actions = (cookie: string) =>
      call("/audit-log?limit=100", cookie).then((r) =>
        (r.json().entries as { action: string }[]).map((e) => e.action),
      );
    expect(await actions(ownerCookie)).not.toContain("matchFixing.flag");
    expect(await actions(adminCookie)).toContain("matchFixing.flag");
  }, 60_000);

  const post = (url: string, cookie: string, payload: object) =>
    app.inject({ method: "POST", url: `/api${url}`, headers: { cookie }, payload });

  it("tarama, ceza (puan, para, kupon iptali, moral, duyuru) ve temize çıkarma", async () => {
    // Bir menajer bu maçtan tek maçlık kuponla 300 jeton kazanmış (100 × 3,0).
    const [owner] = await db.select().from(users).where(eq(users.email, B.email));
    const [coupon] = await db
      .insert(coupons)
      .values({
        userId: owner!.id,
        stake: 100,
        selections: [
          {
            fixtureId,
            market: "result",
            pick: "1",
            banko: false,
            odds: 3,
            playerName: null,
            status: "won",
          },
        ],
        status: "won",
        payout: 300,
        settledAt: new Date(),
      })
      .returning();
    await db.insert(walletTransactions).values([
      { userId: owner!.id, kind: "stake", amount: -100, refId: coupon!.id, dedupeKey: `t-stake` },
      { userId: owner!.id, kind: "payout", amount: 300, refId: coupon!.id, dedupeKey: `t-payout` },
    ]);
    const before = await balanceOf(db, owner!.id);

    // Detaylı tarama: yalnızca admin.
    expect((await call(`/admin/match-fixing/${fixtureId}`, ownerCookie)).statusCode).toBe(403);
    const detail = MatchFixingDetailSchema.parse(
      (await call(`/admin/match-fixing/${fixtureId}`, adminCookie)).json(),
    );
    expect(detail.suspects[0]!.clubId).toBe(A.id);
    expect(detail.bets).toHaveLength(1);
    expect(detail.betsCancelled).toBe(false);

    // Boş ceza olmaz.
    const empty = await post(`/admin/match-fixing/${fixtureId}/penalty`, adminCookie, {
      clubId: A.id,
      reason: "Kaleye saha oyuncusu",
      points: 0,
      fine: 0,
      cancelBets: false,
      morale: false,
      announce: false,
    });
    expect(empty.statusCode).toBe(400);

    const res = await post(`/admin/match-fixing/${fixtureId}/penalty`, adminCookie, {
      clubId: A.id,
      reason: "Kaleye saha oyuncusu",
      points: 3,
      fine: 1_000_000,
      cancelBets: true,
      morale: true,
      closedDoors: true,
      announce: true,
      message: "Bir daha olmasın.",
    });
    expect(res.statusCode, res.body).toBe(200);
    const result = MatchFixingPenaltyResultSchema.parse(res.json());
    expect(result.penalty).toMatchObject({
      clubId: A.id,
      points: 3,
      fine: 1_000_000,
      closedDoorMatches: 1,
    });
    expect(result.bets).toMatchObject({ coupons: 1, liveBets: 0, reclaimed: 200 });
    // Maç void sayıldı: kupon 100 öder, kazanılan 200 geri alınır.
    expect(await balanceOf(db, owner!.id)).toBe(before - 200);

    expect(await db.select().from(pointDeductions).where(eq(pointDeductions.clubId, A.id))).toEqual(
      [expect.objectContaining({ points: 3 })],
    );
    const fines = await db
      .select()
      .from(budgetTransactions)
      .where(and(eq(budgetTransactions.clubId, A.id), eq(budgetTransactions.kind, "fine")));
    expect(fines.map((f) => f.amount)).toEqual([-1_000_000]);
    const items = await db.select().from(news).where(eq(news.kind, "matchFixing"));
    expect(items).toHaveLength(1);
    expect(items[0]!.body).toContain("Bir daha olmasın.");
    expect(items[0]!.body).toContain("taraftarsız");

    // İkinci kez kupon iptali olmaz.
    const again = await post(`/admin/match-fixing/${fixtureId}/penalty`, adminCookie, {
      clubId: A.id,
      reason: "Kaleye saha oyuncusu",
      points: 0,
      fine: 0,
      cancelBets: true,
      morale: false,
      announce: false,
    });
    expect(again.statusCode).toBe(409);

    // Moral cezası sonraki lig maçında düşer, geçmiş maçta yok.
    const [f] = await db.select().from(fixtures).where(eq(fixtures.id, fixtureId));
    const next = {
      id: "x",
      competition: "league" as const,
      scheduledAt: new Date(Date.now() + 86_400_000),
    };
    expect(await matchFixingMorale(db, A.id, next)).toBeLessThan(0);
    expect(await matchFixingMorale(db, A.id, f!)).toBe(0);
    expect(await matchFixingMorale(db, B.id, next)).toBe(0);
    // Taraftarsız: A'nın sonraki iç saha lig maçı; deplasman, kupa ve geçmiş maç değil.
    const home = {
      homeClubId: A.id,
      competition: "league" as const,
      scheduledAt: next.scheduledAt,
    };
    expect(await isClosedDoorFixture(db, home)).toBe(true);
    expect(await isClosedDoorFixture(db, { ...home, homeClubId: B.id })).toBe(false);
    expect(await isClosedDoorFixture(db, { ...home, competition: "cup" })).toBe(false);
    expect(await isClosedDoorFixture(db, { ...home, scheduledAt: f!.scheduledAt })).toBe(false);

    // Diğer kulüp temize çıkar; tarama kararları gösterir.
    const cleared = await post(`/admin/match-fixing/${fixtureId}/clear`, adminCookie, {
      clubId: B.id,
      reason: "Normal maç, sorun yok",
      announce: true,
      message: "Kötü gün, şike yok.",
    });
    expect(cleared.statusCode, cleared.body).toBe(200);
    const clearNews = await db.select().from(news).where(eq(news.kind, "matchFixing"));
    expect(clearNews).toHaveLength(2);
    expect(clearNews.find((n) => n.title.includes("temize çıktı"))!.body).toContain(
      "Kötü gün, şike yok.",
    );
    const after = MatchFixingDetailSchema.parse(cleared.json());
    expect(after.betsCancelled).toBe(true);
    expect(after.penalties).toHaveLength(1);
    expect(Object.fromEntries(after.suspects.map((s) => [s.clubId, s.status]))).toEqual({
      [A.id]: "punished",
      [B.id]: "cleared",
    });

    // Ceza kararı herkese açık işlem kaydında.
    const ownerActions = (
      (await call("/audit-log?limit=100", ownerCookie)).json().entries as { action: string }[]
    ).map((e) => e.action);
    expect(ownerActions).toContain("matchFixing.penalty");
  }, 60_000);

  it("karşı-olgu simülasyonu: sıraya girer, maç günü işinde hesaplanır", async () => {
    await db
      .insert(settings)
      .values({ key: "matchFixing.simulations", value: 10 })
      .onConflictDoUpdate({ target: settings.key, set: { value: 10 } });
    const queued = await post(`/admin/match-fixing/${fixtureId}/simulate`, adminCookie, {});
    expect(queued.statusCode, queued.body).toBe(200);
    expect(MatchFixingSimulationSchema.parse(queued.json())).toMatchObject({
      status: "pending",
      runs: 10,
    });
    expect(await runDueMatchFixingSimulation(db, new Date())).toBe(fixtureId);
    expect(await runDueMatchFixingSimulation(db, new Date())).toBeNull();
    const detail = MatchFixingDetailSchema.parse(
      (await call(`/admin/match-fixing/${fixtureId}`, adminCookie)).json(),
    );
    expect(detail.simulation.status).toBe("done");
    expect(detail.simulation.clubs.map((c) => c.clubId).sort()).toEqual([A.id, B.id].sort());
    const a = detail.simulation.clubs.find((c) => c.clubId === A.id)!;
    expect(a.played.win + a.played.draw + a.played.loss).toBeCloseTo(1);
    // Zaten bittiyse olduğu gibi döner.
    const again = await post(`/admin/match-fixing/${fixtureId}/simulate`, adminCookie, {});
    expect(MatchFixingSimulationSchema.parse(again.json()).status).toBe("done");
  }, 60_000);
});

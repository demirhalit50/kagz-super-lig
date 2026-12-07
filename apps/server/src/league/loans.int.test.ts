import {
  ClubFinanceDetailSchema,
  LoanStateSchema,
  StandingsSchema,
  type LoanState,
} from "@kagz/shared";
import { and, asc, eq, or } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  auctions,
  budgetTransactions,
  clubs,
  fixtures,
  loans,
  matches,
  news,
  players,
  pointDeductions,
  settings,
} from "../db/schema";
import { runMatchday } from "../jobs/matchday";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { runDueAuctions } from "./auction";
import { settleLoansAfterFixture } from "./loans";
import { startSeason } from "./service";

const DAY = 86_400_000;
const HOUR = 3_600_000;
const inDays = (d: number) => new Date(Date.now() + d * DAY).toISOString().slice(0, 10);

const setBudget = (db: Db, clubId: string, budget: number) =>
  db.update(clubs).set({ budget }).where(eq(clubs.id, clubId));
const budgetOf = async (db: Db, clubId: string) =>
  (await db.select({ budget: clubs.budget }).from(clubs).where(eq(clubs.id, clubId)))[0]!.budget;
const errorOf = (res: { json: () => unknown }) =>
  (res.json() as { error: { code: string; details?: { clubId?: string } } }).error;

describe.runIf(HAS_TEST_DB)("kredi (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let cookieA: string;
  let cookieB: string;
  let dates: Date[];
  const clock = Date.now();

  const call = (method: "GET" | "POST", url: string, cookie?: string, payload?: unknown) =>
    app.inject({
      method,
      url: `/api${url}`,
      headers: cookie ? { cookie } : {},
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });
  const stateOf = async (cookie: string, clubId: string): Promise<LoanState> => {
    const res = await call("GET", `/clubs/${clubId}/loan`, cookie);
    expect(res.statusCode).toBe(200);
    return LoanStateSchema.parse(res.json());
  };
  const loanRow = async (clubId: string) =>
    (await db.select().from(loans).where(eq(loans.clubId, clubId)).orderBy(asc(loans.takenAt))).at(
      -1,
    )!;
  const repayments = (clubId: string) =>
    db
      .select()
      .from(budgetTransactions)
      .where(
        and(eq(budgetTransactions.clubId, clubId), eq(budgetTransactions.kind, "loanRepayment")),
      )
      .orderBy(asc(budgetTransactions.id));
  /** Kulübün tablodaki ham puanı (cezasız): oynanmış lig maçlarından. */
  const rawPoints = async (clubId: string) => {
    const rows = await db
      .select({ f: fixtures, home: matches.homeScore, away: matches.awayScore })
      .from(fixtures)
      .innerJoin(matches, eq(matches.fixtureId, fixtures.id))
      .where(eq(fixtures.status, "played"));
    let points = 0;
    for (const { f, home, away } of rows) {
      if (f.homeClubId !== clubId && f.awayClubId !== clubId) continue;
      const mine = f.homeClubId === clubId ? home! : away!;
      const theirs = f.homeClubId === clubId ? away! : home!;
      points += mine > theirs ? 3 : mine === theirs ? 1 : 0;
    }
    return points;
  };
  const standingOf = async (clubId: string) => {
    const res = await call("GET", "/standings", cookieA);
    expect(res.statusCode).toBe(200);
    return StandingsSchema.parse(res.json()).rows.find((r) => r.clubId === clubId)!;
  };

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
    await db.insert(settings).values([
      { key: "league.teams", value: 4 },
      { key: "auction.enabled", value: false },
      { key: "cup.enabled", value: false },
      { key: "bigMoments.baseChance", value: 0 },
      // Kısa vade ve ek süre: üç maçta iki ceza görülür.
      { key: "loan.termMatches", value: 2 },
      { key: "loan.graceMatches", value: 1 },
    ]);
    app = await buildApp({ db, config: testConfig, now: () => new Date(clock) });
    cookieA = await login(app, A.email);
    cookieB = await login(app, B.email);
    await startSeason(db, { startsOn: inDays(3), actor: null });
    const rows = await db
      .selectDistinct({ round: fixtures.round, at: fixtures.scheduledAt })
      .from(fixtures)
      .orderBy(asc(fixtures.round));
    dates = rows.map((r) => r.at);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("ayrıntı yalnızca sahibine; koşullar settings'ten", async () => {
    expect((await call("GET", `/clubs/${A.id}/loan`)).statusCode).toBe(401);
    expect((await call("GET", `/clubs/${A.id}/loan`, cookieB)).statusCode).toBe(403);
    expect(
      (await call("POST", `/clubs/${A.id}/loan`, cookieB, { amount: 500_000, plan: "lumpSum" }))
        .statusCode,
    ).toBe(403);
    expect(
      (await call("GET", `/clubs/00000000-0000-4000-8000-000000000000/loan`, cookieA)).statusCode,
    ).toBe(404);
    const state = await stateOf(cookieA, A.id);
    expect(state).toEqual({
      loan: null,
      terms: {
        maxAmount: 5_000_000,
        step: 500_000,
        interestRate: 0.1,
        termMatches: 2,
        graceMatches: 1,
        penaltyPoints: 3,
      },
      available: 20_000_000,
    });
  });

  it("tutar adım ve sınırlara uymalı; aynı anda tek kredi", async () => {
    for (const amount of [1_200_000, 5_500_000, 250_000]) {
      const res = await call("POST", `/clubs/${A.id}/loan`, cookieA, { amount, plan: "lumpSum" });
      expect(res.statusCode).toBe(409);
      expect(errorOf(res).code).toBe("invalid_amount");
    }
    expect(
      (await call("POST", `/clubs/${A.id}/loan`, cookieA, { amount: 0, plan: "lumpSum" }))
        .statusCode,
    ).toBe(400);

    const res = await call("POST", `/clubs/${A.id}/loan`, cookieA, {
      amount: 1_000_000,
      plan: "installments",
    });
    expect(res.statusCode).toBe(200);
    const { loan, available } = LoanStateSchema.parse(res.json());
    expect(loan).toMatchObject({
      plan: "installments",
      principal: 1_000_000,
      totalDue: 1_100_000,
      remaining: 1_100_000,
      overdue: 0,
      installment: 550_000,
      matchesPlayed: 0,
      dueAfterMatches: 2,
      penalties: 0,
      transferBan: false,
    });
    expect(available).toBe(21_000_000);
    expect(await budgetOf(db, A.id)).toBe(21_000_000);
    const [tx] = await db
      .select()
      .from(budgetTransactions)
      .where(and(eq(budgetTransactions.clubId, A.id), eq(budgetTransactions.kind, "loan")));
    expect(tx).toMatchObject({ amount: 1_000_000, season: 1 });

    const again = await call("POST", `/clubs/${A.id}/loan`, cookieA, {
      amount: 500_000,
      plan: "lumpSum",
    });
    expect(again.statusCode).toBe(409);
    expect(errorOf(again).code).toBe("loan_active");

    const b = await call("POST", `/clubs/${B.id}/loan`, cookieB, {
      amount: 2_000_000,
      plan: "lumpSum",
    });
    expect(b.statusCode).toBe(200);
    expect(LoanStateSchema.parse(b.json()).loan).toMatchObject({
      totalDue: 2_200_000,
      installment: 0,
    });
  });

  it("taksitli plan her maçtan sonra taksit keser; vade sonunda planı ara taksit ödemez", async () => {
    const summary = await runMatchday(db, { now: dates[0]! });
    expect(summary.failed).toEqual([]);
    const a = await stateOf(cookieA, A.id);
    expect(a.loan).toMatchObject({ remaining: 550_000, overdue: 0, matchesPlayed: 1 });
    const paid = await repayments(A.id);
    expect(paid.map((t) => t.amount)).toEqual([-550_000]);
    expect(paid[0]!.description).toBe("Kredi taksiti (1/2)");
    const b = await stateOf(cookieB, B.id);
    expect(b.loan).toMatchObject({ remaining: 2_200_000, matchesPlayed: 1 });
    expect(await repayments(B.id)).toEqual([]);
    // Finans ayrıntısı yeni hareket türlerini taşır.
    const fin = await call("GET", `/clubs/${A.id}/finance`, cookieA);
    expect(fin.statusCode).toBe(200);
    const kinds = ClubFinanceDetailSchema.parse(fin.json()).transactions.map((t) => t.kind);
    expect(kinds).toEqual(expect.arrayContaining(["loan", "loanRepayment"]));
  });

  it("vade dolunca borç kalırsa: puan cezası, transfer yasağı, ek süre ve haber", async () => {
    await setBudget(db, B.id, 300_000);
    const summary = await runMatchday(db, { now: dates[1]! });
    expect(summary.failed).toEqual([]);

    // Taksitli kredi son taksitle kapandı.
    expect((await stateOf(cookieA, A.id)).loan).toBeNull();
    expect(await loanRow(A.id)).toMatchObject({ status: "repaid", remaining: 0 });

    const b = await stateOf(cookieB, B.id);
    expect(b.loan).toMatchObject({
      matchesPlayed: 2,
      dueAfterMatches: 3,
      penalties: 1,
      overdue: 0,
      transferBan: true,
    });
    // Bütçede ne varsa alındı.
    const collected = (await repayments(B.id)).reduce((s, t) => s - t.amount, 0);
    expect(b.loan!.remaining).toBe(2_200_000 - collected);
    expect(b.available).toBe(0);

    const deductions = await db
      .select()
      .from(pointDeductions)
      .where(eq(pointDeductions.clubId, B.id));
    expect(deductions).toMatchObject([{ season: 1, round: 2, points: 3 }]);
    const row = await standingOf(B.id);
    expect(row.deduction).toBe(3);
    expect(row.points).toBe((await rawPoints(B.id)) - 3);
    expect((await standingOf(A.id)).deduction).toBeUndefined();

    const [headline] = await db
      .select()
      .from(news)
      .where(eq(news.title, "Puan cezası: Test Kulübü 2"));
    expect(headline).toMatchObject({ kind: "headline", source: "system", clubIds: [B.id] });
  });

  it("aynı maç bir krediye bir kez sayılır", async () => {
    const [fixture] = await db
      .select()
      .from(fixtures)
      .where(
        and(
          eq(fixtures.round, 1),
          or(eq(fixtures.homeClubId, B.id), eq(fixtures.awayClubId, B.id)),
        ),
      );
    await settleLoansAfterFixture(db, fixture!, new Date(dates[1]!.getTime() + HOUR));
    expect((await stateOf(cookieB, B.id)).loan).toMatchObject({ matchesPlayed: 2, penalties: 1 });
  });

  it("ek süre de dolarsa ceza yinelenir", async () => {
    await setBudget(db, B.id, 0);
    const summary = await runMatchday(db, { now: dates[2]! });
    expect(summary.failed).toEqual([]);
    const b = await stateOf(cookieB, B.id);
    expect(b.loan).toMatchObject({ matchesPlayed: 3, dueAfterMatches: 4, penalties: 2 });
    const row = await standingOf(B.id);
    expect(row.deduction).toBe(6);
    expect(row.points).toBe((await rawPoints(B.id)) - 6);
  });

  it("erken ödeme: kalan borçtan ve kullanılabilir bütçeden fazla olamaz; kapanınca yasak kalkar", async () => {
    const { loan } = await stateOf(cookieB, B.id);
    const over = await call("POST", `/clubs/${B.id}/loan/repayment`, cookieB, {
      amount: loan!.remaining + 1,
    });
    expect(over.statusCode).toBe(409);
    expect(errorOf(over).code).toBe("invalid_amount");
    await setBudget(db, B.id, 1_000);
    const poor = await call("POST", `/clubs/${B.id}/loan/repayment`, cookieB, { amount: 2_000 });
    expect(poor.statusCode).toBe(409);
    expect(errorOf(poor).code).toBe("insufficient_funds");

    await setBudget(db, B.id, 10_000_000);
    const part = await call("POST", `/clubs/${B.id}/loan/repayment`, cookieB, { amount: 1_000 });
    expect(LoanStateSchema.parse(part.json()).loan).toMatchObject({
      remaining: loan!.remaining - 1_000,
      transferBan: true,
    });
    const all = await call("POST", `/clubs/${B.id}/loan/repayment`, cookieB, {
      amount: loan!.remaining - 1_000,
    });
    expect(all.statusCode).toBe(200);
    expect(LoanStateSchema.parse(all.json()).loan).toBeNull();
    expect(await budgetOf(db, B.id)).toBe(10_000_000 - loan!.remaining);
    // Silinen puan geri gelmez.
    expect((await standingOf(B.id)).deduction).toBe(6);
    const none = await call("POST", `/clubs/${B.id}/loan/repayment`, cookieB, { amount: 1 });
    expect(errorOf(none).code).toBe("no_loan");
  });
});

describe.runIf(HAS_TEST_DB)("kredi transfer yasağı (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let cookieA: string;
  let cookieB: string;
  let clock = Date.now();

  const call = (url: string, cookie: string, payload: unknown) =>
    app.inject({
      method: "POST",
      url: `/api${url}`,
      headers: { cookie },
      payload: payload as object,
    });
  const firstPlayer = async (clubId: string) =>
    (await db.select({ id: players.id }).from(players).where(eq(players.clubId, clubId)))[0]!.id;

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
    await db.insert(settings).values([
      { key: "league.teams", value: 4 },
      { key: "cup.enabled", value: false },
      { key: "auction.windowHours", value: 48 },
      { key: "auction.waveHours", value: 48 },
    ]);
    app = await buildApp({ db, config: testConfig, now: () => new Date(clock) });
    cookieA = await login(app, A.email);
    cookieB = await login(app, B.email);
    await startSeason(db, { startsOn: inDays(10), actor: null });
    const [summer] = await db.select().from(auctions).where(eq(auctions.kind, "summer"));
    expect(await runDueAuctions(db, summer!.startsAt)).toHaveLength(1);
    clock = summer!.startsAt.getTime() + HOUR;
    // A'nın vadesi geçmiş borcu var.
    await db.insert(loans).values({
      clubId: A.id,
      season: 1,
      plan: "lumpSum",
      principal: 1_000_000,
      totalDue: 1_100_000,
      remaining: 400_000,
      termMatches: 10,
      dueAfterMatches: 15,
      graceMatches: 5,
      penaltyPoints: 3,
      matchesPlayed: 10,
      penalties: 1,
      takenAt: new Date(clock - DAY),
    });
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("yasaklı kulüp teklif veremez; takas gönderemez ve ona takas gönderilemez", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/auction",
      headers: { cookie: cookieA },
    });
    const lot = (res.json() as { lots: { id: string; minNextBid: number }[] }).lots[0]!;
    const bid = await call(`/auction/lots/${lot.id}/bids`, cookieA, { amount: lot.minNextBid });
    expect(bid.statusCode).toBe(409);
    expect(errorOf(bid).code).toBe("transfer_ban");

    const [mine, theirs] = [await firstPlayer(A.id), await firstPlayer(B.id)];
    const sent = await call(`/clubs/${A.id}/trades`, cookieA, {
      receiverClubId: B.id,
      offeredPlayerIds: [mine],
      requestedPlayerIds: [theirs],
    });
    expect(sent.statusCode).toBe(409);
    expect(errorOf(sent)).toMatchObject({ code: "transfer_ban", details: { clubId: A.id } });
    const received = await call(`/clubs/${B.id}/trades`, cookieB, {
      receiverClubId: A.id,
      offeredPlayerIds: [theirs],
      requestedPlayerIds: [mine],
    });
    expect(received.statusCode).toBe(409);
    expect(errorOf(received)).toMatchObject({ code: "transfer_ban", details: { clubId: A.id } });

    // Borç bitince yasak kalkar.
    await db.update(loans).set({ remaining: 0, status: "repaid" }).where(eq(loans.clubId, A.id));
    const ok = await call(`/auction/lots/${lot.id}/bids`, cookieA, { amount: lot.minNextBid });
    expect(ok.statusCode).toBe(200);
  });
});

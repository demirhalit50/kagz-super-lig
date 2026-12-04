import {
  ClubFinanceDetailSchema,
  ClubFinanceSummarySchema,
  type ClubFinanceDetail,
} from "@kagz/shared";
import { asc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { budgetTransactions, clubs, fixtures, matches, players, settings } from "../db/schema";
import { ticketIncome, type TicketRules } from "../domain/tickets";
import { runMatchday } from "../jobs/matchday";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { recordMatchFinance } from "./finance";
import { startSeason } from "./service";

const DAY = 86_400_000;
const inDays = (d: number) => new Date(Date.now() + d * DAY).toISOString().slice(0, 10);
const TICKETS: TicketRules = {
  fullHouse: 300_000,
  baseOccupancy: 0.75,
  formStep: 0.03,
  opponentSwing: 0.1,
  minOccupancy: 0.4,
};
/** Küçük lig: 4 kulüp, 6 hafta. */
const ROUNDS = 6;

describe.runIf(HAS_TEST_DB)("gelir, gider ve finans uçları (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let cookieA: string;
  let cookieB: string;
  let dates: Date[];

  const get = (url: string, cookie?: string) =>
    app.inject({ method: "GET", url, headers: cookie ? { cookie } : {} });
  const txOf = (clubId: string) =>
    db
      .select()
      .from(budgetTransactions)
      .where(eq(budgetTransactions.clubId, clubId))
      .orderBy(asc(budgetTransactions.id));
  const wageTotal = async (clubId: string) =>
    (await db.select().from(players).where(eq(players.clubId, clubId))).reduce(
      (s, p) => s + p.salary,
      0,
    );

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
    await db.insert(settings).values([
      { key: "league.teams", value: 4 },
      // Bu dosya yalnızca gelir-gideri sınar; transfer dönemleri ayrı testte.
      { key: "auction.enabled", value: false },
      // Kupa ayrı testte (cup.int.test.ts).
      { key: "cup.enabled", value: false },
      { key: "bigMoments.baseChance", value: 0 },
    ]);
    app = await buildApp({ db, config: testConfig });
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

  it("sezon başında: açılış bakiyesi ve sezonluk ortak gelir; özet herkese açık", async () => {
    for (const club of await db.select().from(clubs)) {
      const txs = await txOf(club.id);
      expect(txs.map((t) => [t.kind, t.amount, t.season])).toEqual([
        ["opening", 14_000_000, 1],
        ["leagueShare", 6_000_000, 1],
      ]);
      expect(club.budget).toBe(20_000_000);
    }
    expect((await get("/api/finances")).statusCode).toBe(401);
    const res = await get("/api/finances", cookieB);
    expect(res.statusCode).toBe(200);
    const list = z.array(ClubFinanceSummarySchema).parse(res.json());
    expect(list).toHaveLength(4);
    expect(list.find((s) => s.clubId === A.id)).toEqual({
      clubId: A.id,
      budget: 20_000_000,
      wageTotal: await wageTotal(A.id),
      wageCap: 3_600_000,
    });
  });

  it("maç bitince: ev sahibine bilet, sonuca göre prim, iki takıma haftalık maaş", async () => {
    const summary = await runMatchday(db, { now: dates[0]! });
    expect(summary.failed).toEqual([]);
    expect(summary.played).toHaveLength(2);
    const played = await db
      .select({ fixture: fixtures, home: matches.homeScore, away: matches.awayScore })
      .from(fixtures)
      .innerJoin(matches, eq(matches.fixtureId, fixtures.id))
      .where(eq(fixtures.round, 1));
    for (const { fixture, home, away } of played) {
      for (const side of ["home", "away"] as const) {
        const clubId = side === "home" ? fixture.homeClubId : fixture.awayClubId;
        const txs = (await txOf(clubId)).filter((t) => t.reference === fixture.id);
        const byKind = new Map(txs.map((t) => [t.kind, t]));
        expect(txs.every((t) => t.season === 1)).toBe(true);
        // Sezonun ilk maçı: form ve sıra yok, doluluk tabanda (%75 → 225 bin €).
        expect(byKind.get("tickets")?.amount).toBe(side === "home" ? 225_000 : undefined);
        const mine = side === "home" ? home : away;
        const theirs = side === "home" ? away : home;
        expect(byKind.get("performance")?.amount).toBe(
          mine > theirs ? 150_000 : mine === theirs ? 50_000 : undefined,
        );
        expect(byKind.get("playerWages")?.amount).toBe(
          -Math.round((await wageTotal(clubId)) / ROUNDS),
        );
        expect(byKind.get("playerWages")?.description).toBe("Oyuncu maaşları, 1. hafta");
      }
    }
    // Bütçe her zaman hareketlerin toplamıdır.
    for (const club of await db.select().from(clubs)) {
      expect(club.budget).toBe((await txOf(club.id)).reduce((s, t) => s + t.amount, 0));
    }
  });

  it("bilet geliri forma ve rakibin sırasına göre değişir; aynı maçın parası iki kez yazılmaz", async () => {
    await runMatchday(db, { now: dates[1]! });
    const tickets = (await db.select().from(budgetTransactions)).filter(
      (t) => t.kind === "tickets",
    );
    expect(tickets).toHaveLength(4);
    // İkinci haftada olası gelirler: form −1 / 0 / +1, rakip 1.–4. sırada.
    const possible = new Set<number>();
    for (const form of [-1, 0, 1]) {
      for (const rank of [1, 2, 3, 4]) possible.add(ticketIncome(form, rank, 4, TICKETS));
    }
    const second = tickets.filter((t) => t.description.length > 0).slice(2);
    for (const t of second) expect(possible.has(t.amount)).toBe(true);
    expect(tickets.every((t) => t.amount >= 120_000 && t.amount <= 300_000)).toBe(true);

    const [fixture] = await db.select().from(fixtures).where(eq(fixtures.round, 2));
    const before = (await db.select().from(budgetTransactions)).length;
    await db.transaction((tx) =>
      recordMatchFinance(tx as unknown as Db, fixture!, { home: 3, away: 0 }, new Date()),
    );
    expect(await db.select().from(budgetTransactions)).toHaveLength(before);
  });

  it("finans ayrıntısı yalnızca sahibine: sezonun gelir-gideri, maaşlar ve hareketler", async () => {
    expect((await get(`/api/clubs/${A.id}/finance`)).statusCode).toBe(401);
    expect((await get(`/api/clubs/${A.id}/finance`, cookieB)).statusCode).toBe(403);
    expect(
      (await get("/api/clubs/00000000-0000-4000-8000-000000000000/finance", cookieA)).statusCode,
    ).toBe(404);

    const res = await get(`/api/clubs/${A.id}/finance`, cookieA);
    expect(res.statusCode).toBe(200);
    const detail: ClubFinanceDetail = ClubFinanceDetailSchema.parse(res.json());
    const txs = await txOf(A.id);
    const sum = (kind: string) =>
      Math.abs(txs.filter((t) => t.kind === kind).reduce((s, t) => s + t.amount, 0));
    const [club] = await db.select().from(clubs).where(eq(clubs.id, A.id));
    expect(detail.summary).toEqual({
      clubId: A.id,
      budget: club!.budget,
      wageTotal: await wageTotal(A.id),
      wageCap: 3_600_000,
    });
    expect(detail).toMatchObject({ season: 1, blocked: 0, available: club!.budget });
    expect(detail.income).toEqual([
      { kind: "leagueShare", amount: 6_000_000 },
      { kind: "tickets", amount: sum("tickets") },
      { kind: "performance", amount: sum("performance") },
      { kind: "sponsor", amount: sum("sponsor") },
      { kind: "transferSale", amount: 0 },
    ]);
    expect(detail.expenses.find((e) => e.kind === "playerWages")!.amount).toBe(sum("playerWages"));
    expect(sum("playerWages")).toBeGreaterThan(0);
    // Tesis bakımı da her hafta ödenir (1. seviye stadyum ve altyapı); başka gider yok.
    expect(detail.expenses.find((e) => e.kind === "facilityUpkeep")!.amount).toBe(
      sum("facilityUpkeep"),
    );
    expect(sum("facilityUpkeep")).toBeGreaterThan(0);
    expect(
      detail.expenses
        .filter((e) => e.kind !== "playerWages" && e.kind !== "facilityUpkeep")
        .every((e) => e.amount === 0),
    ).toBe(true);

    // Maaşlar: A takım, pahalıdan ucuza; sözleşmenin kalan sezonu (bu sezon dahil). PAF
    // oyuncularına maaş ödenmez, listede yoklar.
    expect(detail.wages).toHaveLength(20);
    const salaries = detail.wages.map((w) => w.salary);
    expect(salaries).toEqual([...salaries].sort((a, b) => b - a));
    expect(
      detail.wages.every((w) => w.contractSeasonsLeft >= 1 && w.contractSeasonsLeft <= 3),
    ).toBe(true);
    // Hareketler yeniden eskiye; toplamı bütçeyi verir.
    expect(detail.transactions).toHaveLength(txs.length);
    const times = detail.transactions.map((t) => t.at);
    expect(times).toEqual([...times].sort().reverse());
    expect(detail.transactions.reduce((s, t) => s + t.amount, 0)).toBe(club!.budget);
    expect(detail.transactions.at(-1)).toMatchObject({ kind: "opening", amount: 14_000_000 });
  });
});

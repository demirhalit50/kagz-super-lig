import {
  AuctionStateSchema,
  ClubScoutSchema,
  CoachAuctionStateSchema,
  PlaceScoutBidResponseSchema,
  ScoutAuctionStateSchema,
  ScoutPublicSchema,
  type ScoutLot,
} from "@kagz/shared";
import { and, desc, eq, isNull } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  auctions,
  auditLog,
  budgetTransactions,
  clubs,
  fixtures,
  players,
  scouts,
  settings,
} from "../db/schema";
import { scoutBasePrice, scoutSalary } from "../domain/scouts";
import { intakeQuality } from "../domain/youth";
import { SETTINGS } from "../settings/defaults";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { runDueAuctions, settleAuctions } from "./auction";
import { recordMatchFinance } from "./finance";
import { runSeasonEnd } from "./season-end";
import { startSeason } from "./service";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const OPENING = 20_000_000;
const inDays = (d: number) => new Date(Date.now() + d * DAY).toISOString().slice(0, 10);

describe.runIf(HAS_TEST_DB)("genç yetenek avcısı (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let cookieA: string;
  let cookieB: string;
  let clock = Date.now();
  let endsAt: number;
  /** Havuz, pahalıdan ucuza. */
  let lots: ScoutLot[];

  const get = (url: string, cookie?: string) =>
    app.inject({ method: "GET", url, headers: cookie ? { cookie } : {} });
  const state = async (cookie: string) => {
    const res = await get("/api/auction/scouts", cookie);
    expect(res.statusCode).toBe(200);
    return ScoutAuctionStateSchema.parse(res.json());
  };
  const clubScout = async (clubId: string, cookie: string) => {
    const res = await get(`/api/clubs/${clubId}/scout`, cookie);
    expect(res.statusCode).toBe(200);
    return ClubScoutSchema.parse(res.json());
  };
  const bid = (cookie: string, lotId: string, amount: number) =>
    app.inject({
      method: "POST",
      url: `/api/auction/scouts/${lotId}/bids`,
      headers: { cookie },
      payload: { amount },
    });
  const fire = (clubId: string, cookie: string) =>
    app.inject({ method: "DELETE", url: `/api/clubs/${clubId}/scout`, headers: { cookie } });
  const errorCode = (res: { json: () => unknown }) =>
    (res.json() as { error: { code: string } }).error.code;
  const budgetOf = async (clubId: string) =>
    (await db.select({ budget: clubs.budget }).from(clubs).where(eq(clubs.id, clubId)))[0]!.budget;
  const nameOf = async (clubId: string) =>
    (await db.select({ name: clubs.name }).from(clubs).where(eq(clubs.id, clubId)))[0]!.name;
  const setSetting = (key: string, value: unknown) =>
    db
      .insert(settings)
      .values({ key, value })
      .onConflictDoUpdate({ target: settings.key, set: { value } });
  const QUALITY = SETTINGS["youth.intakeQuality"].default;

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    await setSetting("league.teams", 2);
    app = await buildApp({ db, config: testConfig, now: () => new Date(clock) });
    cookieA = await login(app, A.email);
    cookieB = await login(app, B.email);
    await startSeason(db, { startsOn: inDays(10), actor: null });
    await db.update(players).set({ contractUntilSeason: 9 }).where(eq(players.squad, "first"));
    const [summer] = await db.select().from(auctions).where(eq(auctions.kind, "summer"));
    await runDueAuctions(db, summer!.startsAt);
    endsAt = summer!.endsAt.getTime();
    clock = summer!.startsAt.getTime() + HOUR;
    lots = (await state(cookieA)).lots;
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("yaz dönemiyle avcı havuzu açılır: kullanıcı sayısı + 4; maaş yeteneğe göre", async () => {
    expect(lots).toHaveLength(6);
    for (const lot of lots) {
      const salary = scoutSalary(lot.scout.ability, SETTINGS["scout.salary"].default);
      expect(lot).toMatchObject({
        salary,
        basePrice: scoutBasePrice(salary, 2.5),
        highestBid: null,
        status: "open",
        leading: false,
      });
      expect(lot.scout.clubId).toBeNull();
      // Avcılar ilk dalgayla çıkar: açık artırmaları dalga kadar (12 saat) sürer, dönem 72 saat.
      expect(lot.endsAt).toBe(new Date(endsAt - 60 * HOUR).toISOString());
      expect(lot.contractSeasons).toBeGreaterThanOrEqual(1);
      expect(lot.contractSeasons).toBeLessThanOrEqual(3);
    }
    // Yetenekli avcı pahalıdır.
    const byAbility = [...lots].sort((x, y) => y.scout.ability - x.scout.ability);
    expect(byAbility[0]!.salary).toBeGreaterThanOrEqual(byAbility.at(-1)!.salary);
    const [audit] = await db.select().from(auditLog).where(eq(auditLog.action, "auction.open"));
    expect(audit!.after).toMatchObject({ scouts: 6, coaches: 6 });

    // Avcısı olmayan kulüp: gençler en zayıf seviyede gelir (altyapı seviyesi 1: 3 genç).
    expect(await clubScout(A.id, cookieA)).toEqual({
      clubId: A.id,
      scout: null,
      contract: null,
      outlook: { ...QUALITY.worst, intakeCount: 3 },
    });
    expect((await get(`/api/clubs/${A.id}/scout`, cookieB)).statusCode).toBe(403);
    expect((await get("/api/scouts", cookieA)).json()).toEqual([]);
    expect((await get("/api/auction/scouts")).statusCode).toBe(401);
  });

  it("teklif: bloke oyuncu ve antrenör havuzuyla ortak; aynı anda tek avcıda önde olunur", async () => {
    const [best, other] = [...lots].sort((x, y) => y.scout.ability - x.scout.ability) as [
      ScoutLot,
      ScoutLot,
    ];
    const res = await bid(cookieA, best.id, best.basePrice);
    expect(res.statusCode).toBe(200);
    const out = PlaceScoutBidResponseSchema.parse(res.json());
    expect(out.lot).toMatchObject({ leading: true, highestBid: best.basePrice });
    expect(out.finance).toMatchObject({ blocked: best.basePrice, leadingCount: 0 });

    const second = await bid(cookieA, other.id, other.basePrice);
    expect(second.statusCode).toBe(409);
    expect(errorCode(second)).toBe("already_leading");
    const low = await bid(cookieB, best.id, best.basePrice);
    expect(errorCode(low)).toBe("bid_too_low");
    expect((await bid(cookieB, "00000000-0000-4000-8000-000000000000", 1)).statusCode).toBe(404);

    // Avcıda öndeyken antrenöre de teklif verilebilir; bloke üç havuzda ortaktır.
    const coachLots = CoachAuctionStateSchema.parse(
      (await get("/api/auction/coaches", cookieA)).json(),
    ).lots;
    const coach = coachLots.at(-1)!;
    const coachBid = await app.inject({
      method: "POST",
      url: `/api/auction/coaches/${coach.id}/bids`,
      headers: { cookie: cookieA },
      payload: { amount: coach.basePrice },
    });
    expect(coachBid.statusCode).toBe(200);
    const blocked = best.basePrice + coach.basePrice;
    expect((await state(cookieA)).finance).toMatchObject({ blocked });
    const playersState = AuctionStateSchema.parse((await get("/api/auction", cookieA)).json());
    expect(playersState.finance).toMatchObject({ blocked, available: OPENING - blocked });
    // Rakip, kimin teklif verdiğini görmez.
    const rival = await get("/api/auction/scouts", cookieB);
    expect(rival.body).not.toContain(A.id);
  });

  it("kesinleşme: kazanan avcı sözleşme imzalar; teklif almayanlar ligden ayrılır", async () => {
    const best = [...lots].sort((x, y) => y.scout.ability - x.scout.ability)[0]!;
    clock = endsAt + 1;
    const closed = await settleAuctions(db, new Date(clock));
    expect(closed).toHaveLength(1);
    const mine = await clubScout(A.id, cookieA);
    expect(mine.scout).toMatchObject({ id: best.scout.id, clubId: A.id });
    expect(mine.contract).toEqual({
      salary: best.salary,
      untilSeason: best.contractSeasons,
      seasonsLeft: best.contractSeasons,
      fireCost: Math.round((best.salary * best.contractSeasons * 0.5) / 1000) * 1000,
    });
    // Avcının yeteneği gelecek gençlerin kalitesini belirler.
    expect(mine.outlook).toEqual({
      ...intakeQuality(best.scout.ability, QUALITY),
      intakeCount: 3,
    });
    const purchase = (
      await db
        .select()
        .from(budgetTransactions)
        .where(
          and(eq(budgetTransactions.clubId, A.id), eq(budgetTransactions.kind, "transferPurchase")),
        )
    ).find((t) => t.description.startsWith("Yetenek avcısı: "));
    expect(purchase).toMatchObject({
      amount: -best.basePrice,
      description: `Yetenek avcısı: ${best.scout.firstName} ${best.scout.lastName}`,
    });

    expect(await db.select().from(scouts)).toHaveLength(1);
    const list = z.array(ScoutPublicSchema).parse((await get("/api/scouts", cookieB)).json());
    expect(list).toEqual([{ ...best.scout, clubId: A.id }]);
    expect((await get("/api/scouts", cookieB)).body).not.toContain("salary");
    const after = await state(cookieB);
    expect(after.auction!.status).toBe("closed");
    expect(after.lots.map((l) => l.status)).toEqual(["sold"]);
    const [audit] = await db.select().from(auditLog).where(eq(auditLog.action, "auction.close"));
    expect((audit!.after as { scouts: unknown[] }).scouts).toEqual([
      {
        scout: `${best.scout.firstName} ${best.scout.lastName}`,
        club: await nameOf(A.id),
        amount: best.basePrice,
      },
    ]);
    // Başlangıç kadrosunun kurulduğu sezonda ayrıca yeni genç gelmez.
    expect((audit!.after as { youthIntake?: unknown }).youthIntake).toBeUndefined();
  });

  it("avcının maaşı her hafta maçtan sonra ödenir", async () => {
    const [fixture] = await db.select().from(fixtures).where(eq(fixtures.homeClubId, A.id));
    const rounds = (await db.select({ round: fixtures.round }).from(fixtures)).reduce(
      (m, f) => Math.max(m, f.round),
      1,
    );
    await db.transaction((tx) =>
      recordMatchFinance(tx as unknown as Db, fixture!, { home: 0, away: 0 }, new Date(clock)),
    );
    const [row] = await db.select().from(scouts).where(eq(scouts.clubId, A.id));
    const wages = await db
      .select()
      .from(budgetTransactions)
      .where(and(eq(budgetTransactions.clubId, A.id), eq(budgetTransactions.kind, "coachWages")));
    expect(wages.find((w) => w.description.startsWith("Yetenek avcısı maaşı"))).toMatchObject({
      amount: -Math.round(row!.salary / rounds),
      description: `Yetenek avcısı maaşı, ${fixture!.round}. hafta`,
    });
  });

  it("yeni sezonda gelen gençlerin kalitesi avcıya bağlıdır; avcısız kulüp en zayıf seviyede", async () => {
    // Kalite uçları ayrıştırılır ve yayılım sıfırlanır: potansiyeller doğrudan okunabilsin.
    await setSetting("youth.intakeQuality", {
      worst: { averagePotential: 40, wonderkidChance: 0 },
      best: { averagePotential: 80, wonderkidChance: 0 },
    });
    await setSetting("youth.potentialSd", 0);
    await db
      .update(scouts)
      .set({ ability: 20, contractUntilSeason: 2, age: 45 })
      .where(eq(scouts.clubId, A.id));
    await db.update(fixtures).set({ status: "played" });
    expect(await runSeasonEnd(db, 1, new Date(clock))).not.toBeNull();
    await startSeason(db, { startsOn: inDays(100), actor: null });
    const [summer] = await db
      .select()
      .from(auctions)
      .where(and(eq(auctions.season, 2), eq(auctions.kind, "summer")));
    await runDueAuctions(db, summer!.startsAt);
    clock = summer!.endsAt.getTime() + 1;
    await settleAuctions(db, new Date(clock));

    const fresh = (await db.select().from(players)).filter((p) => p.youthIntakeSeason === 2);
    const of = (clubId: string) => fresh.filter((p) => p.clubId === clubId);
    expect(of(A.id)).toHaveLength(3);
    expect(of(B.id)).toHaveLength(3);
    // PO en az hedef kadardır (MY onu geçemez; üretim birkaç puan yukarı itebilir).
    for (const p of of(A.id)) {
      expect(p.potential).toBeGreaterThanOrEqual(80);
      expect(p.potential).toBeLessThanOrEqual(84);
    }
    for (const p of of(B.id)) {
      expect(p.potential).toBeGreaterThanOrEqual(40);
      expect(p.potential).toBeLessThanOrEqual(46);
    }
    const [audit] = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "auction.close"))
      .orderBy(desc(auditLog.id));
    expect((audit!.after as { youthIntake: unknown }).youthIntake).toEqual({
      clubs: 2,
      players: 6,
    });
    // Avcının sözleşmesi sürüyor; sezon başına göre bir sezonu kaldı.
    expect((await clubScout(A.id, cookieA)).contract).toMatchObject({
      untilSeason: 2,
      seasonsLeft: 1,
    });
  });

  it("gönderme: yalnızca sahibi; tazminat bütçeden düşer, işlem kaydına yazılır", async () => {
    expect((await fire(A.id, cookieB)).statusCode).toBe(403);
    const none = await fire(B.id, cookieB);
    expect(none.statusCode).toBe(409);
    expect(errorCode(none)).toBe("no_scout");

    const before = await clubScout(A.id, cookieA);
    const cost = before.contract!.fireCost;
    const budget = await budgetOf(A.id);
    const res = await fire(A.id, cookieA);
    expect(res.statusCode).toBe(200);
    expect(ClubScoutSchema.parse(res.json())).toMatchObject({ scout: null, contract: null });
    expect(await budgetOf(A.id)).toBe(budget - cost);
    const [paid] = await db
      .select()
      .from(budgetTransactions)
      .where(
        and(
          eq(budgetTransactions.clubId, A.id),
          eq(budgetTransactions.kind, "releaseCompensation"),
        ),
      );
    expect(paid).toMatchObject({
      amount: -cost,
      description: `Yetenek avcısı tazminatı: ${before.scout!.firstName} ${before.scout!.lastName}`,
    });
    const [audit] = await db.select().from(auditLog).where(eq(auditLog.action, "scout.fire"));
    expect(audit).toMatchObject({
      actorEmail: A.email,
      target: before.scout!.id,
      after: { compensation: cost },
    });
    // Serbest kalır: sıradaki yaz havuzuna çıkar.
    const [free] = await db.select().from(scouts).where(isNull(scouts.clubId));
    expect(free).toMatchObject({ id: before.scout!.id, salary: 0, contractUntilSeason: null });
  });

  it("sezon sonu: sözleşmesi biten avcı serbest kalır, 70 yaşına gelen emekli olur", async () => {
    await db.delete(scouts);
    const [expiring] = await db
      .insert(scouts)
      .values({
        clubId: B.id,
        firstName: "Biten",
        lastName: "Sözleşme",
        age: 40,
        ability: 12,
        salary: 120_000,
        contractUntilSeason: 2,
      })
      .returning();
    await db.insert(scouts).values({
      clubId: A.id,
      firstName: "Yaşlı",
      lastName: "Avcı",
      age: 69,
      ability: 15,
      salary: 150_000,
      contractUntilSeason: 5,
    });
    await db.update(fixtures).set({ status: "played" });
    const summary = await runSeasonEnd(db, 2, new Date(clock));
    expect(summary!.scoutsRetired).toEqual([`Yaşlı Avcı (${await nameOf(A.id)})`]);
    expect(summary!.scoutContractsExpired).toEqual([`Biten Sözleşme (${await nameOf(B.id)})`]);
    const left = await db.select().from(scouts);
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject({
      id: expiring!.id,
      clubId: null,
      age: 41,
      salary: 0,
      contractUntilSeason: null,
    });
    const [audit] = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "season.end"))
      .orderBy(desc(auditLog.id));
    expect(audit!.after).toMatchObject({
      scoutsRetired: summary!.scoutsRetired,
      scoutContractsExpired: summary!.scoutContractsExpired,
    });
  });
});

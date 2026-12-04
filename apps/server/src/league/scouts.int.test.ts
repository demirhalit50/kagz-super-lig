import {
  ClubScoutSchema,
  ScoutPublicSchema,
  ScoutShortlistSchema,
  type ScoutShortlist,
} from "@kagz/shared";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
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
  developmentRuns,
  facilities,
  fixtures,
  players,
  scouts,
  settings,
} from "../db/schema";
import { releaseCompensation } from "../domain/pricing";
import { scoutBasePrice, scoutSalary, type ScoutShortlistRules } from "../domain/scouts";
import { intakeQuality } from "../domain/youth";
import { SETTINGS } from "../settings/defaults";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { runDueAuctions, settleAuctions } from "./auction";
import { auctionFinance, recordMatchFinance } from "./finance";
import { runSeasonEnd } from "./season-end";
import { startSeason } from "./service";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const SALARY = SETTINGS["scout.salary"].default;
const NETWORK = SETTINGS["facility.scoutNetwork"].default;
const QUALITY = SETTINGS["youth.intakeQuality"].default;
const INTAKE = SETTINGS["youth.intakeCount"].default;
const inDays = (d: number) => new Date(Date.now() + d * DAY).toISOString().slice(0, 10);
const abilities = (list: ScoutShortlist) => list.candidates.map((c) => c.scout.ability);

describe.runIf(HAS_TEST_DB)(
  "genç yetenek avcısı: haftalık aday listesi, imza, gönderme (gerçek veritabanı)",
  () => {
    let db: Db;
    let close: () => Promise<void>;
    let app: FastifyInstance;
    let A: TestClub;
    let B: TestClub;
    let C: TestClub;
    let cookieA: string;
    let cookieB: string;
    let cookieC: string;
    let clock = Date.now();
    let firstA: ScoutShortlist;
    let firstB: ScoutShortlist;
    /** A'nın ilk avcısı (sonra yenisi gelince serbest kalır). */
    let freed: { id: string; firstName: string; lastName: string };

    const get = (url: string, cookie?: string) =>
      app.inject({ method: "GET", url, headers: cookie ? { cookie } : {} });
    const shortlist = async (clubId: string, cookie: string) => {
      const res = await get(`/api/clubs/${clubId}/scout/shortlist`, cookie);
      expect(res.statusCode).toBe(200);
      return ScoutShortlistSchema.parse(res.json());
    };
    const sign = (cookie: string, clubId: string, candidateId: string, body: unknown) =>
      app.inject({
        method: "POST",
        url: `/api/clubs/${clubId}/scout/shortlist/${candidateId}`,
        headers: { cookie },
        payload: body as object,
      });
    const clubScout = async (clubId: string, cookie: string) => {
      const res = await get(`/api/clubs/${clubId}/scout`, cookie);
      expect(res.statusCode).toBe(200);
      return ClubScoutSchema.parse(res.json());
    };
    const fire = (clubId: string, cookie: string) =>
      app.inject({ method: "DELETE", url: `/api/clubs/${clubId}/scout`, headers: { cookie } });
    const error = (res: { json: () => unknown }) =>
      (res.json() as { error: { code: string } }).error;
    const budgetOf = async (clubId: string) =>
      (await db.select({ budget: clubs.budget }).from(clubs).where(eq(clubs.id, clubId)))[0]!
        .budget;
    const nameOf = async (clubId: string) =>
      (await db.select({ name: clubs.name }).from(clubs).where(eq(clubs.id, clubId)))[0]!.name;
    const setBudget = (clubId: string, budget: number) =>
      db.update(clubs).set({ budget }).where(eq(clubs.id, clubId));
    const transactions = (clubId: string, kind: "transferPurchase" | "releaseCompensation") =>
      db
        .select()
        .from(budgetTransactions)
        .where(and(eq(budgetTransactions.clubId, clubId), eq(budgetTransactions.kind, kind)))
        .orderBy(budgetTransactions.id);
    const setSetting = (key: string, value: unknown) =>
      db
        .insert(settings)
        .values({ key, value })
        .onConflictDoUpdate({ target: settings.key, set: { value } });
    /** Haftanın gelişimi hesaplandı: aday listeleri eskir. */
    const nextWeek = (week: number) =>
      db.insert(developmentRuns).values({ season: 1, week, players: 0 });
    const setShortlistRules = (rules: Partial<ScoutShortlistRules>) =>
      setSetting("scout.shortlist", {
        ...SETTINGS["scout.shortlist"].default,
        jitter: 0,
        ...rules,
      });

    beforeAll(async () => {
      ({ db, close } = await createTestDb());
      [A, B, C] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
      await setSetting("league.teams", 4);
      await setSetting("cup.enabled", false);
      // Şans payı yok, serbest avcı yalnızca yeteneği birebir tutarsa (testler açar).
      await setShortlistRules({ freeAgentTolerance: 0 });
      // A güçlü kulüp: A takımının MY'si lig ortalamasının epey üstünde.
      await db
        .update(players)
        .set({ currentAbility: sql`${players.currentAbility} + 15` })
        .where(eq(players.clubId, A.id));
      app = await buildApp({ db, config: testConfig, now: () => new Date(clock) });
      cookieA = await login(app, A.email);
      cookieB = await login(app, B.email);
      cookieC = await login(app, C.email);
      await startSeason(db, { startsOn: inDays(10), actor: null });
      await db.update(players).set({ contractUntilSeason: 9 }).where(eq(players.squad, "first"));
    });

    afterAll(async () => {
      await app?.close();
      await close?.();
    });

    it("liste yalnızca sahibine; 3 aday (scout ağı 1), kulüpsüz, maaş ve imza ücreti yetenekten, gençlerin beklenen kalitesi; hafta içinde aynı", async () => {
      expect((await get(`/api/clubs/${A.id}/scout/shortlist`, cookieB)).statusCode).toBe(403);
      expect((await get(`/api/clubs/${A.id}/scout/shortlist`)).statusCode).toBe(401);
      // Eski avcı açık artırması kalktı.
      expect((await get("/api/auction/scouts", cookieA)).statusCode).toBe(404);

      firstA = await shortlist(A.id, cookieA);
      expect(firstA.candidates).toHaveLength(NETWORK[0]!.candidates);
      for (const c of firstA.candidates) {
        expect(c.scout.clubId).toBeNull();
        const salary = scoutSalary(c.scout.ability, SALARY);
        expect(c).toMatchObject({
          salary,
          signingFee: scoutBasePrice(salary, 2.5),
          outlook: { ...intakeQuality(c.scout.ability, QUALITY), intakeCount: INTAKE[0] },
        });
      }
      expect(firstA).toMatchObject({
        clubId: A.id,
        signedThisWeek: false,
        replaceCost: null,
        available: await budgetOf(A.id),
        serverTime: new Date(clock).toISOString(),
      });
      const [round1] = await db
        .select({ at: sql<string>`max(${fixtures.scheduledAt})` })
        .from(fixtures)
        .where(eq(fixtures.round, 1));
      expect(firstA.refreshesAt).toBe(new Date(round1!.at).toISOString());
      // Hafta içinde aynı liste; antrenör listesinden ayrı; adaylar herkese açık listede yok.
      expect((await shortlist(A.id, cookieA)).candidates).toEqual(firstA.candidates);
      expect((await get(`/api/clubs/${A.id}/coach/shortlist`, cookieA)).statusCode).toBe(200);
      expect((await get("/api/scouts", cookieC)).json()).toEqual([]);
    });

    it("adayların yeteneği ilk 11 gücüne göre: güçlü kulübe iyi, zayıfa vasat avcılar", async () => {
      firstB = await shortlist(B.id, cookieB);
      const ids = new Set(firstA.candidates.map((c) => c.scout.id));
      expect(firstB.candidates.some((c) => ids.has(c.scout.id))).toBe(false);
      // A en fazla +3 (10 + 3); B lig ortalamasının altında.
      expect(abilities(firstA)).toEqual([13, 13, 13]);
      for (const a of abilities(firstB)) expect(a).toBeLessThan(10);
    });

    it("hafta değişince liste yenilenir; scout ağı seviyesi aday sayısını ve yeteneği artırır", async () => {
      await db.insert(facilities).values({ clubId: B.id, type: "scoutNetwork", level: 5 });
      await nextWeek(1);
      const list = await shortlist(B.id, cookieB);
      expect(list.candidates).toHaveLength(NETWORK[4]!.candidates);
      const before = new Set(firstB.candidates.map((c) => c.id));
      expect(list.candidates.some((c) => before.has(c.id))).toBe(false);
      // +2 kayma.
      expect(Math.min(...abilities(list))).toBeGreaterThan(Math.max(...abilities(firstB)));
      // İmzalanmayan eski adaylar listeyle birlikte gitti (kayıtları silindi).
      const left = await db.select({ id: scouts.id }).from(scouts);
      expect(left.map((s) => s.id)).not.toContain(firstB.candidates[0]!.scout.id);
    });

    it("imza: imza ücreti düşer, sözleşme seçilen süre kadar; haftada bir imza; hatalar", async () => {
      const list = await shortlist(A.id, cookieA);
      const pick = list.candidates[0]!;
      const before = await budgetOf(A.id);

      expect((await sign(cookieA, A.id, pick.id, { contractSeasons: 4 })).statusCode).toBe(400);
      expect((await sign(cookieB, A.id, pick.id, { contractSeasons: 2 })).statusCode).toBe(403);
      const other = (await shortlist(B.id, cookieB)).candidates[0]!;
      const notMine = await sign(cookieA, A.id, other.id, { contractSeasons: 1 });
      expect(notMine.statusCode).toBe(404);
      expect(error(notMine).code).toBe("candidate_not_found");

      const res = await sign(cookieA, A.id, pick.id, { contractSeasons: 2 });
      expect(res.statusCode).toBe(200);
      const fireCost = releaseCompensation(pick.salary, 2, 0.5);
      expect(ClubScoutSchema.parse(res.json())).toEqual({
        clubId: A.id,
        scout: { ...pick.scout, clubId: A.id },
        contract: { salary: pick.salary, untilSeason: 2, seasonsLeft: 2, fireCost },
        outlook: pick.outlook,
      });
      expect(await budgetOf(A.id)).toBe(before - pick.signingFee);
      const [fee] = await transactions(A.id, "transferPurchase");
      expect(fee).toMatchObject({
        amount: -pick.signingFee,
        description: `Yetenek avcısı imza ücreti: ${pick.scout.firstName} ${pick.scout.lastName}`,
        reference: pick.scout.id,
        season: 1,
      });
      freed = pick.scout;

      const after = await shortlist(A.id, cookieA);
      expect(after.candidates.map((c) => c.id)).toEqual(list.candidates.slice(1).map((c) => c.id));
      expect(after).toMatchObject({ signedThisWeek: true, replaceCost: fireCost });
      const again = await sign(cookieA, A.id, after.candidates[0]!.id, { contractSeasons: 1 });
      expect(again.statusCode).toBe(409);
      expect(error(again).code).toBe("already_signed_this_week");
      // Avcının adı, yaşı ve yeteneği herkese açık.
      expect(z.array(ScoutPublicSchema).parse((await get("/api/scouts", cookieC)).json())).toEqual([
        { ...pick.scout, clubId: A.id },
      ]);

      // B: bütçe imza ücretine yetmiyor.
      await setBudget(B.id, other.signingFee - 1);
      const poor = await sign(cookieB, B.id, other.id, { contractSeasons: 1 });
      expect(poor.statusCode).toBe(409);
      expect(error(poor).code).toBe("insufficient_funds");
      // Maaş tavanı: oyuncu maaşları + avcının maaşı tavanı geçemez.
      await setBudget(B.id, 50_000_000);
      const finance = await auctionFinance(db, B.id);
      const [richest] = await db
        .select({ id: players.id, salary: players.salary })
        .from(players)
        .where(eq(players.clubId, B.id))
        .orderBy(desc(players.salary))
        .limit(1);
      const raise = finance.wageCap - finance.wageTotal - other.salary + 1;
      await db
        .update(players)
        .set({ salary: richest!.salary + raise })
        .where(eq(players.id, richest!.id));
      const capped = await sign(cookieB, B.id, other.id, { contractSeasons: 1 });
      expect(capped.statusCode).toBe(409);
      expect(error(capped).code).toBe("wage_cap_exceeded");
      await db.update(players).set({ salary: richest!.salary }).where(eq(players.id, richest!.id));
      expect((await shortlist(B.id, cookieB)).signedThisWeek).toBe(false);
    });

    it("yeni hafta: yeni avcı imzalanınca eskisi tazminatla gider ve serbest kalır", async () => {
      await nextWeek(2);
      const list = await shortlist(A.id, cookieA);
      expect(list.signedThisWeek).toBe(false);
      const old = await clubScout(A.id, cookieA);
      const cost = old.contract!.fireCost;
      expect(list.replaceCost).toBe(cost);
      const pick = list.candidates[0]!;

      // Bütçe imza ücretine yetiyor ama tazminatla birlikte yetmiyor.
      await setBudget(A.id, pick.signingFee + cost - 1);
      const short = await sign(cookieA, A.id, pick.id, { contractSeasons: 1 });
      expect(error(short).code).toBe("insufficient_funds");
      await setBudget(A.id, pick.signingFee + cost);
      expect((await sign(cookieA, A.id, pick.id, { contractSeasons: 1 })).statusCode).toBe(200);
      expect(await budgetOf(A.id)).toBe(0);
      expect((await clubScout(A.id, cookieA)).scout).toMatchObject({ id: pick.scout.id });
      const [compensation] = await transactions(A.id, "releaseCompensation");
      expect(compensation).toMatchObject({
        amount: -cost,
        description: `Yetenek avcısı tazminatı: ${freed.firstName} ${freed.lastName}`,
      });
      const [row] = await db.select().from(scouts).where(eq(scouts.id, freed.id));
      expect(row).toMatchObject({
        clubId: null,
        salary: 0,
        contractUntilSeason: null,
        freeSinceSeason: 1,
        lastClubId: A.id,
      });
      await setBudget(A.id, 20_000_000);
    });

    it("serbest avcı yeteneği uyan başka kulübün listesine çıkar: ayrıldığı kulübünkine değil, aynı anda tek listede", async () => {
      await setShortlistRules({ freeAgentTolerance: 20 });
      await nextWeek(3);
      const has = (list: ScoutShortlist) => list.candidates.some((c) => c.scout.id === freed.id);
      expect(has(await shortlist(A.id, cookieA))).toBe(false);
      const listB = await shortlist(B.id, cookieB);
      expect(has(listB)).toBe(true);
      expect(has(await shortlist(C.id, cookieC))).toBe(false);

      const offer = listB.candidates.find((c) => c.scout.id === freed.id)!;
      const salary = scoutSalary(offer.scout.ability, SALARY);
      expect(offer).toMatchObject({ salary, signingFee: scoutBasePrice(salary, 2.5) });
      expect((await sign(cookieB, B.id, offer.id, { contractSeasons: 3 })).statusCode).toBe(200);
      const [row] = await db.select().from(scouts).where(eq(scouts.id, freed.id));
      expect(row).toMatchObject({
        clubId: B.id,
        contractUntilSeason: 3,
        freeSinceSeason: null,
        lastClubId: null,
      });
      await setShortlistRules({ freeAgentTolerance: 0 });
      // Bot kulüp avcı tutmaz (gençleri en zayıf seviyede gelir).
      const [bot] = await db.select().from(clubs).where(eq(clubs.isBot, true));
      expect(await db.select().from(scouts).where(eq(scouts.clubId, bot!.id))).toEqual([]);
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
      await setSetting("youth.intakeQuality", {
        worst: { averagePotential: 40, wonderkidChance: 0 },
        best: { averagePotential: 80, wonderkidChance: 0 },
      });
      await setSetting("youth.potentialSd", 0);
      await db
        .update(scouts)
        .set({ ability: 20, contractUntilSeason: 2, age: 45 })
        .where(eq(scouts.clubId, A.id));
      await db.delete(scouts).where(eq(scouts.clubId, B.id));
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
      for (const p of of(A.id)) {
        expect(p.potential).toBeGreaterThanOrEqual(80);
        expect(p.potential).toBeLessThanOrEqual(84);
      }
      for (const p of of(B.id)) {
        expect(p.potential).toBeGreaterThanOrEqual(40);
        expect(p.potential).toBeLessThanOrEqual(46);
      }
      expect((await clubScout(A.id, cookieA)).contract).toMatchObject({
        untilSeason: 2,
        seasonsLeft: 1,
      });
    });

    it("gönderme: yalnızca sahibi; tazminat bütçeden düşer, işlem kaydına yazılır, avcı serbest kalır", async () => {
      expect((await fire(A.id, cookieB)).statusCode).toBe(403);
      const none = await fire(B.id, cookieB);
      expect(none.statusCode).toBe(409);
      expect(error(none).code).toBe("no_scout");

      const before = await clubScout(A.id, cookieA);
      const cost = before.contract!.fireCost;
      const budget = await budgetOf(A.id);
      const res = await fire(A.id, cookieA);
      expect(res.statusCode).toBe(200);
      expect(ClubScoutSchema.parse(res.json())).toMatchObject({ scout: null, contract: null });
      expect(await budgetOf(A.id)).toBe(budget - cost);
      const paid = await transactions(A.id, "releaseCompensation");
      expect(paid.at(-1)).toMatchObject({
        amount: -cost,
        description: `Yetenek avcısı tazminatı: ${before.scout!.firstName} ${before.scout!.lastName}`,
      });
      const [audit] = await db.select().from(auditLog).where(eq(auditLog.action, "scout.fire"));
      expect(audit).toMatchObject({
        actorEmail: A.email,
        target: before.scout!.id,
        after: { compensation: cost },
      });
      const [row] = await db.select().from(scouts).where(eq(scouts.id, before.scout!.id));
      expect(row).toMatchObject({
        clubId: null,
        salary: 0,
        contractUntilSeason: null,
        freeSinceSeason: 2,
        lastClubId: A.id,
      });
    });

    it("sezon sonu: sözleşmesi biten serbest kalır, 70 yaşına gelen emekli olur, bir sezon imzalanmayan serbest avcı ligden ayrılır", async () => {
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
      await db.insert(scouts).values([
        {
          clubId: A.id,
          firstName: "Yaşlı",
          lastName: "Avcı",
          age: 69,
          ability: 15,
          salary: 150_000,
          contractUntilSeason: 5,
        },
        // Geçen sezondan beri serbest: ligden ayrılır.
        { firstName: "Eski", lastName: "Serbest", age: 50, ability: 9, freeSinceSeason: 1 },
      ]);
      await db.update(fixtures).set({ status: "played" });
      const summary = await runSeasonEnd(db, 2, new Date(clock));
      expect(summary!.scoutsRetired).toEqual([`Yaşlı Avcı (${await nameOf(A.id)})`]);
      expect(summary!.scoutContractsExpired).toEqual([`Biten Sözleşme (${await nameOf(B.id)})`]);
      expect(summary!.freeScoutsLeft).toEqual(["Eski Serbest"]);
      const left = await db.select().from(scouts);
      expect(left).toHaveLength(1);
      expect(left[0]).toMatchObject({
        id: expiring!.id,
        clubId: null,
        age: 41,
        salary: 0,
        contractUntilSeason: null,
        freeSinceSeason: 2,
        lastClubId: B.id,
      });
      expect(await db.select().from(scouts).where(isNull(scouts.freeSinceSeason))).toEqual([]);
      const [audit] = await db
        .select()
        .from(auditLog)
        .where(eq(auditLog.action, "season.end"))
        .orderBy(desc(auditLog.id));
      expect(audit!.after).toMatchObject({
        scoutsRetired: summary!.scoutsRetired,
        scoutContractsExpired: summary!.scoutContractsExpired,
        freeScoutsLeft: ["Eski Serbest"],
      });
    });
  },
);

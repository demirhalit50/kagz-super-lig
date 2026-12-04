import {
  ClubCoachSchema,
  CoachShortlistSchema,
  coachProfile,
  type CoachShortlist,
} from "@kagz/shared";
import { and, desc, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  auditLog,
  budgetTransactions,
  clubs,
  coaches,
  developmentRuns,
  facilities,
  fixtures,
  players,
  settings,
} from "../db/schema";
import {
  coachAverage,
  coachBaseAverage,
  coachBasePrice,
  coachSalary,
  type ShortlistRules,
} from "../domain/coaches";
import { releaseCompensation } from "../domain/pricing";
import { SETTINGS } from "../settings/defaults";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { ensureBotCoaches } from "./coach-shortlist";
import { auctionFinance, recordMatchFinance } from "./finance";
import { runSeasonEnd } from "./season-end";
import { startSeason } from "./service";

const DAY = 86_400_000;
const GENERATOR = SETTINGS["coach.generator"].default;
const SALARY = SETTINGS["coach.salary"].default;
const NETWORK = SETTINGS["facility.scoutNetwork"].default;
const inDays = (d: number) => new Date(Date.now() + d * DAY).toISOString().slice(0, 10);
const mean = (values: readonly number[]) => values.reduce((s, v) => s + v, 0) / values.length;
const averageOf = (list: CoachShortlist) =>
  mean(list.candidates.map((c) => coachAverage(c.coach.attributes)));

describe.runIf(HAS_TEST_DB)(
  "antrenör: haftalık aday listesi, imza, serbest antrenörler, kovma (gerçek veritabanı)",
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
    /** Sunucu saati (test ilerletir). */
    let clock = Date.now();
    /** Bir önceki listeler (karşılaştırma için). */
    let firstA: CoachShortlist;
    let firstB: CoachShortlist;
    /** A'nın ilk antrenörü (sonra yenisi gelince serbest kalır). */
    let freed: { id: string; firstName: string; lastName: string };

    const get = (url: string, cookie?: string) =>
      app.inject({ method: "GET", url, headers: cookie ? { cookie } : {} });
    const shortlist = async (clubId: string, cookie: string) => {
      const res = await get(`/api/clubs/${clubId}/coach/shortlist`, cookie);
      expect(res.statusCode).toBe(200);
      return CoachShortlistSchema.parse(res.json());
    };
    const sign = (cookie: string, clubId: string, candidateId: string, body: unknown) =>
      app.inject({
        method: "POST",
        url: `/api/clubs/${clubId}/coach/shortlist/${candidateId}`,
        headers: { cookie },
        payload: body as object,
      });
    const clubCoach = async (clubId: string, cookie: string) => {
      const res = await get(`/api/clubs/${clubId}/coach`, cookie);
      expect(res.statusCode).toBe(200);
      return ClubCoachSchema.parse(res.json());
    };
    const fire = (clubId: string, cookie: string) =>
      app.inject({ method: "DELETE", url: `/api/clubs/${clubId}/coach`, headers: { cookie } });
    const error = (res: { json: () => unknown }) =>
      (res.json() as { error: { code: string; message: string } }).error;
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
    /** Haftanın gelişimi hesaplandı: aday listeleri eskir. */
    const nextWeek = async (week: number) => {
      await db.insert(developmentRuns).values({ season: 1, week, players: 0 });
    };
    const setShortlistRules = (rules: Partial<ShortlistRules>) =>
      db
        .insert(settings)
        .values({
          key: "coach.shortlist",
          value: { ...SETTINGS["coach.shortlist"].default, jitter: 0, ...rules },
        })
        .onConflictDoUpdate({
          target: settings.key,
          set: { value: { ...SETTINGS["coach.shortlist"].default, jitter: 0, ...rules } },
        });

    beforeAll(async () => {
      ({ db, close } = await createTestDb());
      [A, B, C] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
      await db.insert(settings).values([
        { key: "league.teams", value: 4 },
        { key: "auction.enabled", value: false },
        { key: "cup.enabled", value: false },
      ]);
      // Şans payı yok, serbest antrenör yalnızca seviyesi birebir tutarsa (testler açar).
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
    });

    afterAll(async () => {
      await app?.close();
      await close?.();
    });

    it("liste yalnızca sahibine; 3 aday (scout ağı 1), kulüpsüz, maaş ve imza ücreti formülden; hafta içinde aynı kalır", async () => {
      expect((await get(`/api/clubs/${A.id}/coach/shortlist`, cookieB)).statusCode).toBe(403);
      expect((await get(`/api/clubs/${A.id}/coach/shortlist`)).statusCode).toBe(401);

      firstA = await shortlist(A.id, cookieA);
      expect(firstA.candidates).toHaveLength(NETWORK[0]!.candidates);
      for (const c of firstA.candidates) {
        expect(c.coach.clubId).toBeNull();
        const salary = coachSalary(c.coach.attributes, SALARY);
        expect(c).toMatchObject({ salary, signingFee: coachBasePrice(salary, 2.5) });
        // Her aday 2 güçlü, 1 zayıf yönle üretilir.
        const { strengths, weakness } = coachProfile(c.coach.attributes);
        expect(c.coach.attributes[strengths[1]]).toBeGreaterThan(c.coach.attributes[weakness]);
      }
      expect(firstA).toMatchObject({
        clubId: A.id,
        signedThisWeek: false,
        replaceCost: null,
        available: await budgetOf(A.id),
        serverTime: new Date(clock).toISOString(),
      });
      // Liste haftanın son maç günü işinden sonra yenilenir: 1. haftanın son maçı.
      const [round1] = await db
        .select({ at: sql<string>`max(${fixtures.scheduledAt})` })
        .from(fixtures)
        .where(eq(fixtures.round, 1));
      expect(firstA.refreshesAt).toBe(new Date(round1!.at).toISOString());

      // Hafta içinde aynı liste; adaylar herkese açık antrenör listesinde yok.
      expect((await shortlist(A.id, cookieA)).candidates).toEqual(firstA.candidates);
      expect((await get("/api/coaches", cookieC)).json()).toEqual([]);
    });

    it("adayların seviyesi ilk 11 gücüne göre: güçlü kulübe iyi, zayıfa vasat adaylar", async () => {
      firstB = await shortlist(B.id, cookieB);
      const ids = new Set(firstA.candidates.map((c) => c.coach.id));
      expect(firstB.candidates.some((c) => ids.has(c.coach.id))).toBe(false);
      // A en fazla +3 seviye; B lig ortalamasının altında.
      expect(averageOf(firstA)).toBeGreaterThan(coachBaseAverage(GENERATOR) + 1.5);
      expect(averageOf(firstA) - averageOf(firstB)).toBeGreaterThan(2);
    });

    it("hafta değişince liste yenilenir; scout ağı seviyesi aday sayısını ve seviyesini artırır", async () => {
      await db.insert(facilities).values({ clubId: B.id, type: "scoutNetwork", level: 5 });
      await nextWeek(1);
      const list = await shortlist(B.id, cookieB);
      expect(list.candidates).toHaveLength(NETWORK[4]!.candidates);
      const before = new Set(firstB.candidates.map((c) => c.id));
      expect(list.candidates.some((c) => before.has(c.id))).toBe(false);
      // +2 kayma: aynı kulübün adayları belirgin biçimde daha iyi.
      expect(averageOf(list) - averageOf(firstB)).toBeGreaterThan(0.5);
      // İmzalanmayan eski adaylar listeyle birlikte gitti (kayıtları silindi).
      const left = await db.select({ id: coaches.id }).from(coaches);
      expect(left.map((c) => c.id)).not.toContain(firstB.candidates[0]!.coach.id);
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
      expect(ClubCoachSchema.parse(res.json())).toEqual({
        clubId: A.id,
        coach: { ...pick.coach, clubId: A.id },
        contract: { salary: pick.salary, untilSeason: 2, seasonsLeft: 2, fireCost },
      });
      expect(await budgetOf(A.id)).toBe(before - pick.signingFee);
      const [fee] = await transactions(A.id, "transferPurchase");
      expect(fee).toMatchObject({
        amount: -pick.signingFee,
        description: `Antrenör imza ücreti: ${pick.coach.firstName} ${pick.coach.lastName}`,
        reference: pick.coach.id,
        season: 1,
      });
      freed = pick.coach;

      const after = await shortlist(A.id, cookieA);
      expect(after.candidates.map((c) => c.id)).toEqual(list.candidates.slice(1).map((c) => c.id));
      expect(after).toMatchObject({ signedThisWeek: true, replaceCost: fireCost });
      const again = await sign(cookieA, A.id, after.candidates[0]!.id, { contractSeasons: 1 });
      expect(again.statusCode).toBe(409);
      expect(error(again).code).toBe("already_signed_this_week");
      // Antrenörün adı, yaşı ve özellikleri herkese açık.
      expect((await get("/api/coaches", cookieC)).json()).toEqual([
        { ...pick.coach, clubId: A.id },
      ]);

      // B: bütçe imza ücretine yetmiyor.
      await setBudget(B.id, other.signingFee - 1);
      const poor = await sign(cookieB, B.id, other.id, { contractSeasons: 1 });
      expect(poor.statusCode).toBe(409);
      expect(error(poor).code).toBe("insufficient_funds");
      // Maaş tavanı: oyuncu maaşları + antrenörün maaşı tavanı geçemez.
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

    it("yeni hafta: yeni antrenör imzalanınca eskisi tazminatla gider ve serbest kalır", async () => {
      await nextWeek(2);
      const list = await shortlist(A.id, cookieA);
      expect(list.signedThisWeek).toBe(false);
      const old = await clubCoach(A.id, cookieA);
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
      expect((await clubCoach(A.id, cookieA)).coach).toMatchObject({ id: pick.coach.id });
      const [compensation] = await transactions(A.id, "releaseCompensation");
      expect(compensation).toMatchObject({
        amount: -cost,
        description: `Antrenör tazminatı: ${freed.firstName} ${freed.lastName}`,
      });
      const [row] = await db.select().from(coaches).where(eq(coaches.id, freed.id));
      expect(row).toMatchObject({
        clubId: null,
        salary: 0,
        contractUntilSeason: null,
        freeSinceSeason: 1,
        lastClubId: A.id,
      });
    });

    it("serbest antrenör seviyesi uyan başka kulübün listesine çıkar: ayrıldığı kulübünkine değil, aynı anda tek listede", async () => {
      // Her seviye uysun: serbest antrenör varsa ilk adayın yerine o gelir.
      await setShortlistRules({ freeAgentTolerance: 20 });
      await nextWeek(3);
      const has = (list: CoachShortlist) => list.candidates.some((c) => c.coach.id === freed.id);
      expect(has(await shortlist(A.id, cookieA))).toBe(false);
      const listB = await shortlist(B.id, cookieB);
      expect(has(listB)).toBe(true);
      expect(has(await shortlist(C.id, cookieC))).toBe(false);

      // Maaşı ve imza ücreti yeniden hesaplanır; imzalanınca artık serbest değildir.
      const offer = listB.candidates.find((c) => c.coach.id === freed.id)!;
      const salary = coachSalary(offer.coach.attributes, SALARY);
      expect(offer).toMatchObject({ salary, signingFee: coachBasePrice(salary, 2.5) });
      expect((await sign(cookieB, B.id, offer.id, { contractSeasons: 3 })).statusCode).toBe(200);
      const [row] = await db.select().from(coaches).where(eq(coaches.id, freed.id));
      expect(row).toMatchObject({
        clubId: B.id,
        contractUntilSeason: 3,
        freeSinceSeason: null,
        lastClubId: null,
      });
      await setShortlistRules({ freeAgentTolerance: 0 });
    });

    it("bot kulüpler antrenörünü kendiliğinden tutar (sözleşme 1–3 sezon, imza ücreti yok)", async () => {
      const [bot] = await db.select().from(clubs).where(eq(clubs.isBot, true));
      const budget = bot!.budget;
      expect(await ensureBotCoaches(db)).toBe(1);
      const [coach] = await db.select().from(coaches).where(eq(coaches.clubId, bot!.id));
      expect(coach!.salary).toBe(coachSalary(coach!.attributes, SALARY));
      expect(coach!.contractUntilSeason).toBeGreaterThanOrEqual(1);
      expect(coach!.contractUntilSeason).toBeLessThanOrEqual(3);
      expect((await db.select().from(clubs).where(eq(clubs.id, bot!.id)))[0]!.budget).toBe(budget);
      expect(await ensureBotCoaches(db)).toBe(0);
    });

    it("antrenör maaşı her hafta maçtan sonra ödenir", async () => {
      const [fixture] = await db
        .select()
        .from(fixtures)
        .where(and(eq(fixtures.homeClubId, A.id), eq(fixtures.awayClubId, B.id)));
      const rounds = (await db.select({ round: fixtures.round }).from(fixtures)).reduce(
        (m, f) => Math.max(m, f.round),
        1,
      );
      await db.transaction((tx) =>
        recordMatchFinance(tx as unknown as Db, fixture!, { home: 1, away: 1 }, new Date(clock)),
      );
      for (const club of [A, B]) {
        const [row] = await db.select().from(coaches).where(eq(coaches.clubId, club.id));
        const [wage] = await db
          .select()
          .from(budgetTransactions)
          .where(
            and(eq(budgetTransactions.clubId, club.id), eq(budgetTransactions.kind, "coachWages")),
          );
        expect(wage).toMatchObject({
          amount: -Math.round(row!.salary / rounds),
          description: `Antrenör maaşı, ${fixture!.round}. hafta`,
          reference: fixture!.id,
        });
      }
    });

    it("sezon sonu: sözleşmesi biten serbest kalır; bir sezon imzalanmayan serbest antrenör ligden ayrılır", async () => {
      const [mine] = await db.select().from(coaches).where(eq(coaches.clubId, A.id));
      await db.update(coaches).set({ contractUntilSeason: 1 }).where(eq(coaches.clubId, A.id));
      const [stale] = await db
        .insert(coaches)
        .values({
          firstName: "Eski",
          lastName: "Serbest",
          age: 50,
          attributes: firstA.candidates[0]!.coach.attributes,
          freeSinceSeason: 0,
        })
        .returning();
      const [waiting] = await db
        .insert(coaches)
        .values({
          firstName: "Yeni",
          lastName: "Serbest",
          age: 50,
          attributes: firstA.candidates[0]!.coach.attributes,
          freeSinceSeason: 1,
        })
        .returning();
      // Listede bekleyen, hiç imzalanmamış aday sezon sonunda yaşlanmaz.
      const candidate = (await shortlist(C.id, cookieC)).candidates[0]!.coach;

      await db.update(fixtures).set({ status: "played" });
      const summary = await runSeasonEnd(db, 1, new Date(clock));
      // (Bot kulübün antrenörünün sözleşmesi de 1 sezonluk olabilir.)
      expect(summary!.coachContractsExpired).toContain(
        `${mine!.firstName} ${mine!.lastName} (${await nameOf(A.id)})`,
      );
      expect(summary!.freeCoachesLeft).toEqual(["Eski Serbest"]);
      expect(await db.select().from(coaches).where(eq(coaches.id, stale!.id))).toEqual([]);
      expect((await db.select().from(coaches).where(eq(coaches.id, waiting!.id)))[0]).toMatchObject(
        { age: 51, clubId: null },
      );
      expect((await db.select().from(coaches).where(eq(coaches.id, candidate.id)))[0]!.age).toBe(
        candidate.age,
      );
      const [left] = await db.select().from(coaches).where(eq(coaches.id, mine!.id));
      expect(left).toMatchObject({ clubId: null, freeSinceSeason: 1, lastClubId: A.id });
      expect(await clubCoach(A.id, cookieA)).toEqual({ clubId: A.id, coach: null, contract: null });
      // B'nin sözleşmesi sürüyor: sezon bittiği için iki sezonu kaldı.
      expect((await clubCoach(B.id, cookieB)).contract).toMatchObject({
        untilSeason: 3,
        seasonsLeft: 2,
      });
      const [audit] = await db
        .select()
        .from(auditLog)
        .where(eq(auditLog.action, "season.end"))
        .orderBy(desc(auditLog.id));
      expect(audit!.after).toMatchObject({ freeCoachesLeft: ["Eski Serbest"] });
    });

    it("sezon dışında liste 7 günde bir yenilenir; imzalanan sözleşme sıradaki sezondan başlar", async () => {
      const list = await shortlist(A.id, cookieA);
      const generated = new Date(list.refreshesAt).getTime() - 7 * DAY;
      expect(generated).toBeLessThanOrEqual(clock);
      expect((await shortlist(A.id, cookieA)).candidates).toEqual(list.candidates);
      clock = generated + 7 * DAY;
      const fresh = await shortlist(A.id, cookieA);
      expect(fresh.candidates.some((c) => list.candidates.some((o) => o.id === c.id))).toBe(false);
      expect(new Date(fresh.refreshesAt).getTime()).toBe(clock + 7 * DAY);

      await setBudget(A.id, 50_000_000);
      const res = await sign(cookieA, A.id, fresh.candidates[0]!.id, { contractSeasons: 1 });
      expect(res.statusCode).toBe(200);
      expect(ClubCoachSchema.parse(res.json()).contract).toMatchObject({
        untilSeason: 2,
        seasonsLeft: 1,
      });
    });

    it("kovma: yalnızca sahibi; tazminat bütçeden düşer, işlem kaydına yazılır, antrenör serbest kalır", async () => {
      expect((await fire(B.id, cookieA)).statusCode).toBe(403);
      const none = await fire(C.id, cookieC);
      expect(none.statusCode).toBe(409);
      expect(error(none).code).toBe("no_coach");

      const before = await clubCoach(B.id, cookieB);
      const cost = before.contract!.fireCost;
      await setBudget(B.id, cost - 1);
      const poor = await fire(B.id, cookieB);
      expect(poor.statusCode).toBe(409);
      expect(error(poor).code).toBe("insufficient_funds");

      await setBudget(B.id, cost + 5_000);
      const res = await fire(B.id, cookieB);
      expect(res.statusCode).toBe(200);
      expect(ClubCoachSchema.parse(res.json())).toEqual({
        clubId: B.id,
        coach: null,
        contract: null,
      });
      expect(await budgetOf(B.id)).toBe(5_000);
      const [audit] = await db
        .select()
        .from(auditLog)
        .where(eq(auditLog.action, "coach.fire"))
        .orderBy(desc(auditLog.id));
      expect(audit).toMatchObject({
        actorEmail: B.email,
        target: before.coach!.id,
        after: { compensation: cost },
      });
      const [row] = await db.select().from(coaches).where(eq(coaches.id, before.coach!.id));
      expect(row).toMatchObject({
        clubId: null,
        salary: 0,
        contractUntilSeason: null,
        freeSinceSeason: 1,
        lastClubId: B.id,
      });
      const list = (await get("/api/coaches", cookieC)).json() as { id: string }[];
      expect(list.map((c) => c.id)).not.toContain(before.coach!.id);
    });
  },
);

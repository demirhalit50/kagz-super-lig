import {
  AuctionStateSchema,
  ClubCoachSchema,
  CoachAuctionStateSchema,
  CoachPublicSchema,
  PlaceCoachBidResponseSchema,
  coachProfile,
  minNextBid,
  type CoachLot,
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
  coachLots,
  coaches,
  fixtures,
  settings,
} from "../db/schema";
import { coachBasePrice, coachSalary } from "../domain/coaches";
import { SETTINGS } from "../settings/defaults";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { runDueAuctions, settleAuctions } from "./auction";
import { recordMatchFinance } from "./finance";
import { runSeasonEnd } from "./season-end";
import { startSeason } from "./service";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Sezon başındaki bütçe: açılış bakiyesi (14 M €) + sezonluk ortak gelir (6 M €). */
const OPENING = 20_000_000;
const inDays = (d: number) => new Date(Date.now() + d * DAY).toISOString().slice(0, 10);

describe.runIf(HAS_TEST_DB)(
  "antrenör: havuz, teklif, sözleşme ve kovma (gerçek veritabanı)",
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
    let adminCookie: string;
    /** Sunucu saati (test ilerletir). */
    let clock = Date.now();
    let endsAt: number;
    /** Havuz, pahalıdan ucuza (yanıttaki sıra). */
    let lots: CoachLot[];

    const get = (url: string, cookie?: string) =>
      app.inject({ method: "GET", url, headers: cookie ? { cookie } : {} });
    const state = async (cookie: string) => {
      const res = await get("/api/auction/coaches", cookie);
      expect(res.statusCode).toBe(200);
      return CoachAuctionStateSchema.parse(res.json());
    };
    const clubCoach = async (clubId: string, cookie: string) => {
      const res = await get(`/api/clubs/${clubId}/coach`, cookie);
      expect(res.statusCode).toBe(200);
      return ClubCoachSchema.parse(res.json());
    };
    const bid = (cookie: string | null, lotId: string, amount: unknown) =>
      app.inject({
        method: "POST",
        url: `/api/auction/coaches/${lotId}/bids`,
        headers: cookie ? { cookie } : {},
        payload: { amount },
      });
    const fire = (clubId: string, cookie: string) =>
      app.inject({ method: "DELETE", url: `/api/clubs/${clubId}/coach`, headers: { cookie } });
    const error = (res: { json: () => unknown }) =>
      (
        res.json() as {
          error: { code: string; message: string; details?: { minNextBid?: number } };
        }
      ).error;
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
        .where(and(eq(budgetTransactions.clubId, clubId), eq(budgetTransactions.kind, kind)));

    beforeAll(async () => {
      ({ db, close } = await createTestDb());
      [A, B, C] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
      await db.insert(settings).values([
        { key: "league.teams", value: 4 },
        // Antrenör açık artırması dönem boyunca sürer; oyuncular tek dalgada (48 saat).
        { key: "auction.windowHours", value: 48 },
        { key: "auction.waveHours", value: 48 },
      ]);
      app = await buildApp({ db, config: testConfig, now: () => new Date(clock) });
      cookieA = await login(app, A.email);
      cookieB = await login(app, B.email);
      cookieC = await login(app, C.email);
      adminCookie = await login(app, await addAdmin(db));
      await startSeason(db, { startsOn: inDays(10), actor: null });
      const [summer] = await db.select().from(auctions).where(eq(auctions.kind, "summer"));
      // Dönem açılmadan önce havuz boştur.
      clock = summer!.startsAt.getTime() - HOUR;
      expect(await state(cookieA)).toMatchObject({ auction: { status: "scheduled" }, lots: [] });
      expect(await runDueAuctions(db, summer!.startsAt)).toHaveLength(1);
      endsAt = summer!.endsAt.getTime();
      clock = summer!.startsAt.getTime() + HOUR;
      lots = (await state(cookieA)).lots;
    });

    afterAll(async () => {
      await app?.close();
      await close?.();
    });

    it("yaz dönemiyle havuz açılır: kullanıcı sayısı + 4 antrenör, 2 güçlü 1 zayıf yön", async () => {
      // 3 kullanıcılı kulüp (4. kulüp bot) + 4.
      expect(lots).toHaveLength(7);
      const gen = SETTINGS["coach.generator"].default;
      for (const lot of lots) {
        const salary = coachSalary(lot.coach.attributes, SETTINGS["coach.salary"].default);
        expect(lot).toMatchObject({
          salary,
          basePrice: coachBasePrice(salary, 2.5),
          highestBid: null,
          bidCount: 0,
          status: "open",
          leading: false,
          winnerClubId: null,
          endsAt: new Date(endsAt).toISOString(),
        });
        expect(lot.minNextBid).toBe(lot.basePrice);
        expect(lot.coach.clubId).toBeNull();
        // Güçlü ve zayıf yön, antrenörün genel seviyesi ne olursa olsun belirgindir.
        const profile = coachProfile(lot.coach.attributes);
        const sorted = Object.values(lot.coach.attributes).sort((a, b) => b - a);
        expect(lot.coach.attributes[profile.strengths[1]]).toBeGreaterThan(sorted[2]!);
        expect(lot.coach.attributes[profile.weakness]).toBeLessThan(sorted[4]!);
        expect(sorted[1]).toBeGreaterThanOrEqual(gen.strongMin - gen.levelSpread);
      }
      const first = await state(cookieA);
      expect(first.auction).toMatchObject({ season: 1, kind: "summer", status: "open" });
      expect(first.finance).toMatchObject({ clubId: A.id, budget: OPENING, blocked: 0 });
      expect(first.replaceCost).toBeNull();

      const [audit] = await db.select().from(auditLog).where(eq(auditLog.action, "auction.open"));
      expect(audit!.after).toMatchObject({ season: 1, kind: "summer", coaches: 7 });

      // Henüz kimsenin antrenörü yok.
      expect((await get("/api/coaches", cookieA)).json()).toEqual([]);
      expect(await clubCoach(A.id, cookieA)).toEqual({ clubId: A.id, coach: null, contract: null });
      expect((await get(`/api/clubs/${A.id}/coach`, cookieB)).statusCode).toBe(403);
      expect((await get("/api/auction/coaches")).statusCode).toBe(401);
      // Kulübü olmayan (admin) havuzu görür, para durumu boştur.
      expect(await state(adminCookie)).toMatchObject({ finance: null, replaceCost: null });
    });

    it("teklif: tutar bloke olur ve oyuncu açık artırmasıyla ortaktır; rakip kimin verdiğini görmez", async () => {
      const lot = lots[0]!;
      const res = await bid(cookieA, lot.id, lot.basePrice);
      expect(res.statusCode).toBe(200);
      const out = PlaceCoachBidResponseSchema.parse(res.json());
      expect(out.lot).toMatchObject({
        id: lot.id,
        highestBid: lot.basePrice,
        bidCount: 1,
        leading: true,
        minNextBid: minNextBid(lot.basePrice, lot.basePrice),
      });
      expect(out.finance).toMatchObject({
        blocked: lot.basePrice,
        available: OPENING - lot.basePrice,
        // Antrenör kadroya ve maaş tavanına sayılmaz.
        leadingCount: 0,
        leadingWages: 0,
      });
      expect(await budgetOf(A.id)).toBe(OPENING);

      const players = AuctionStateSchema.parse((await get("/api/auction", cookieA)).json());
      expect(players.finance).toMatchObject({ blocked: lot.basePrice });
      const detail = (await get(`/api/clubs/${A.id}/finance`, cookieA)).json();
      expect(detail).toMatchObject({ blocked: lot.basePrice, available: OPENING - lot.basePrice });

      const rival = await get("/api/auction/coaches", cookieB);
      const seen = CoachAuctionStateSchema.parse(rival.json());
      expect(seen.lots.find((l) => l.id === lot.id)).toMatchObject({
        highestBid: lot.basePrice,
        leading: false,
        winnerClubId: null,
      });
      expect(seen.finance).toMatchObject({ clubId: B.id, blocked: 0 });
      expect(rival.body).not.toContain(A.id);
    });

    it("hatalar: zaten önde, başka antrenörde önde, düşük teklif, bütçe, kulüpsüz, bilinmeyen", async () => {
      const [lot, other] = lots as [CoachLot, CoachLot];
      const min = minNextBid(lot.basePrice, lot.basePrice);
      const again = await bid(cookieA, lot.id, min);
      expect(again.statusCode).toBe(409);
      expect(error(again).code).toBe("already_leading");
      // Aynı anda yalnızca bir antrenörde önde olunur.
      const second = await bid(cookieA, other.id, other.basePrice);
      expect(second.statusCode).toBe(409);
      expect(error(second)).toMatchObject({ code: "already_leading" });
      expect(error(second).message).toContain("Başka bir antrenörde");

      const low = await bid(cookieB, lot.id, min - 1);
      expect(low.statusCode).toBe(409);
      expect(error(low)).toMatchObject({ code: "bid_too_low", details: { minNextBid: min } });
      const rich = await bid(cookieB, lot.id, OPENING + 1);
      expect(rich.statusCode).toBe(409);
      expect(error(rich).code).toBe("insufficient_funds");

      expect((await bid(adminCookie, lot.id, min)).statusCode).toBe(403);
      expect((await bid(null, lot.id, min)).statusCode).toBe(401);
      expect((await bid(cookieB, lot.id, "çok")).statusCode).toBe(400);
      const unknown = await bid(cookieB, "00000000-0000-4000-8000-000000000000", min);
      expect(unknown.statusCode).toBe(404);
    });

    it("teklif geçilince bloke kalkar; son dakikadaki teklif o antrenörün süresini uzatır", async () => {
      const [lot, other] = lots as [CoachLot, CoachLot];
      const min = minNextBid(lot.basePrice, lot.basePrice);
      expect((await bid(cookieB, lot.id, min)).statusCode).toBe(200);
      expect((await state(cookieA)).finance).toMatchObject({ blocked: 0, available: OPENING });
      expect((await state(cookieB)).finance).toMatchObject({ blocked: min });

      // A artık önde değil: başka antrenöre teklif verebilir. Bitişe 5 dakika kala verir.
      clock = endsAt - 5 * MINUTE;
      const late = await bid(cookieA, other.id, other.basePrice);
      expect(late.statusCode).toBe(200);
      expect(PlaceCoachBidResponseSchema.parse(late.json()).lot.endsAt).toBe(
        new Date(clock + 10 * MINUTE).toISOString(),
      );
    });

    it("kesinleşme: kazanan sözleşme imzalar, bedel düşer; kimse istemeyen antrenör ligden ayrılır", async () => {
      const [lot, other] = lots as [CoachLot, CoachLot];
      const price = minNextBid(lot.basePrice, lot.basePrice);
      // İlk antrenörün süresi doldu, ikincisi uzatıldı: dönem henüz kapanmaz.
      clock = endsAt + 1;
      expect(await settleAuctions(db, new Date(clock))).toEqual([]);
      const hired = await clubCoach(B.id, cookieB);
      expect(hired.coach).toMatchObject({ id: lot.coach.id, clubId: B.id });
      expect(hired.contract).toEqual({
        salary: lot.salary,
        untilSeason: lot.contractSeasons,
        seasonsLeft: lot.contractSeasons,
        // Kalan sözleşme bedelinin yarısı (bin €'ya yuvarlı).
        fireCost: Math.round((lot.salary * lot.contractSeasons * 0.5) / 1000) * 1000,
      });
      expect(await budgetOf(B.id)).toBe(OPENING - price);
      const [purchase] = await transactions(B.id, "transferPurchase");
      expect(purchase).toMatchObject({
        amount: -price,
        season: 1,
        description: `Antrenör: ${lot.coach.firstName} ${lot.coach.lastName}`,
      });
      // Süresi dolmuş ama kesinleşmemiş antrenör yok: ikincisi hâlâ açık.
      const mid = await state(cookieA);
      expect(mid.auction!.status).toBe("open");
      expect(mid.lots.find((l) => l.id === lot.id)).toMatchObject({
        status: "sold",
        winnerClubId: B.id,
      });
      expect(mid.lots.find((l) => l.id === other.id)).toMatchObject({
        status: "open",
        leading: true,
      });
      expect(mid.finance).toMatchObject({ blocked: other.basePrice });

      clock = endsAt + 6 * MINUTE;
      const closed = await settleAuctions(db, new Date(clock));
      expect(closed).toHaveLength(1);
      expect((await clubCoach(A.id, cookieA)).coach).toMatchObject({ id: other.coach.id });
      expect(await budgetOf(A.id)).toBe(OPENING - other.basePrice);

      // Teklif almayan 5 antrenör silinir; havuzda yalnızca kiralananlar görünür.
      expect(await db.select().from(coaches)).toHaveLength(2);
      const after = await state(cookieC);
      expect(after.auction!.status).toBe("closed");
      expect(after.lots.map((l) => l.status)).toEqual(["sold", "sold"]);
      const [audit] = await db.select().from(auditLog).where(eq(auditLog.action, "auction.close"));
      expect((audit!.after as { coaches: unknown[] }).coaches).toEqual([
        {
          coach: `${lot.coach.firstName} ${lot.coach.lastName}`,
          club: await nameOf(B.id),
          amount: price,
        },
        {
          coach: `${other.coach.firstName} ${other.coach.lastName}`,
          club: await nameOf(A.id),
          amount: other.basePrice,
        },
      ]);

      // Antrenörler herkese açık: ad, yaş, özellikler; maaş ve sözleşme yok.
      const list = await get("/api/coaches", cookieC);
      const publicCoaches = z.array(CoachPublicSchema).parse(list.json());
      expect(publicCoaches.map((c) => c.clubId).sort()).toEqual([A.id, B.id].sort());
      expect(list.body).not.toContain("salary");
      expect((await get(`/api/clubs/${B.id}/coach`, cookieA)).statusCode).toBe(403);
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
      const detail = (await get(`/api/clubs/${A.id}/finance`, cookieA)).json() as {
        expenses: { kind: string; amount: number }[];
        summary: { wageTotal: number };
      };
      expect(detail.expenses.find((e) => e.kind === "coachWages")!.amount).toBeGreaterThan(0);
    });

    it("sezon sonu: sözleşmesi biten antrenör serbest kalır ve sıradaki yaz havuzuna çıkar", async () => {
      const [mine] = await db.select().from(coaches).where(eq(coaches.clubId, A.id));
      await db.update(coaches).set({ contractUntilSeason: 1 }).where(eq(coaches.clubId, A.id));
      await db.update(coaches).set({ contractUntilSeason: 2 }).where(eq(coaches.clubId, B.id));
      await db.update(fixtures).set({ status: "played" });
      const summary = await runSeasonEnd(db, 1, new Date(clock));
      expect(summary!.coachContractsExpired).toEqual([
        `${mine!.firstName} ${mine!.lastName} (${await nameOf(A.id)})`,
      ]);
      expect(await clubCoach(A.id, cookieA)).toEqual({ clubId: A.id, coach: null, contract: null });
      const [free] = await db.select().from(coaches).where(isNull(coaches.clubId));
      expect(free).toMatchObject({ id: mine!.id, salary: 0, contractUntilSeason: null });
      // B'nin sözleşmesi sürüyor: sezon bittiği için bir sezonu kaldı.
      expect((await clubCoach(B.id, cookieB)).contract).toMatchObject({
        untilSeason: 2,
        seasonsLeft: 1,
      });

      // Sıradaki yaz dönemi: serbest antrenör havuzda, eksik kalan yeni üretilir (yine 3 + 4).
      const startsAt = new Date(clock + DAY);
      await db
        .insert(auctions)
        .values({ season: 2, kind: "summer", startsAt, endsAt: new Date(clock + 3 * DAY) });
      await runDueAuctions(db, startsAt);
      clock = startsAt.getTime() + HOUR;
      endsAt = clock - HOUR + 2 * DAY;
      lots = (await state(cookieB)).lots;
      expect(lots).toHaveLength(7);
      expect(lots.map((l) => l.coach.id)).toContain(mine!.id);
      expect(await db.select().from(coaches)).toHaveLength(8);
    });

    it("antrenörü olan kulüp yenisini kazanırsa eskisi tazminatla gönderilir; tazminat teklifte ayrılır", async () => {
      const before = await clubCoach(B.id, cookieB);
      const cost = before.contract!.fireCost;
      expect(cost).toBe(Math.round((before.contract!.salary * 0.5) / 1000) * 1000);
      expect((await state(cookieB)).replaceCost).toBe(cost);
      expect((await state(cookieA)).replaceCost).toBeNull();

      const lot = lots[0]!;
      // Bütçe teklife yetiyor ama tazminatla birlikte yetmiyor.
      await setBudget(B.id, lot.basePrice + cost - 1);
      const short = await bid(cookieB, lot.id, lot.basePrice);
      expect(short.statusCode).toBe(409);
      expect(error(short).code).toBe("insufficient_funds");
      await setBudget(B.id, lot.basePrice + cost);
      expect((await bid(cookieB, lot.id, lot.basePrice)).statusCode).toBe(200);

      clock = endsAt + 1;
      await settleAuctions(db, new Date(clock));
      const now = await clubCoach(B.id, cookieB);
      expect(now.coach).toMatchObject({ id: lot.coach.id, clubId: B.id });
      expect(now.contract).toMatchObject({
        salary: lot.salary,
        untilSeason: 2 + lot.contractSeasons - 1,
      });
      const [compensation] = await transactions(B.id, "releaseCompensation");
      expect(compensation).toMatchObject({
        amount: -cost,
        description: `Antrenör tazminatı: ${before.coach!.firstName} ${before.coach!.lastName}`,
      });
      expect(await budgetOf(B.id)).toBe(0);
      // Eski antrenör serbest kalır (bu dönemin havuzunda değildi, sıradaki yaza çıkar).
      const freed = await db.select().from(coaches).where(isNull(coaches.clubId));
      expect(freed.map((c) => c.id)).toEqual([before.coach!.id]);
      expect(await db.select().from(coachLots).where(eq(coachLots.status, "open"))).toEqual([]);
    });

    it("kovma: yalnızca sahibi; tazminat bütçeden düşer, işlem kaydına yazılır", async () => {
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
      const paid = await transactions(B.id, "releaseCompensation");
      expect(paid.map((t) => t.amount).sort((a, b) => a - b)).toContain(-cost);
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
      expect(audit!.before).toMatchObject({
        clubId: B.id,
        coach: `${before.coach!.firstName} ${before.coach!.lastName}`,
        salary: before.contract!.salary,
      });
      const [row] = await db.select().from(coaches).where(eq(coaches.id, before.coach!.id));
      expect(row).toMatchObject({ clubId: null, salary: 0, contractUntilSeason: null });
      expect((await get("/api/coaches", cookieC)).json()).toEqual([]);
    });
  },
);

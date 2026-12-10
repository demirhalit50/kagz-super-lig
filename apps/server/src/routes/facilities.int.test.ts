import { ClubFacilitiesSchema, ClubScoutSchema } from "@kagz/shared";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { budgetTransactions, clubs, facilities, fixtures, scouts, settings } from "../db/schema";
import { ticketIncome } from "../domain/tickets";
import { runMatchday } from "../jobs/matchday";
import { completeConstructions } from "../league/facilities";
import { recordMatchFinance } from "../league/finance";
import { startSeason } from "../league/service";
import { SETTINGS } from "../settings/defaults";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { login, seedTestLeague, testConfig, type TestClub } from "../test/league";

const DAY = 86_400_000;
const OPENING = 20_000_000;
const inDays = (d: number) => new Date(Date.now() + d * DAY).toISOString().slice(0, 10);
const STADIUM = SETTINGS["facility.stadium"].default;
const ACADEMY = SETTINGS["facility.academy"].default;
const NETWORK = SETTINGS["facility.scoutNetwork"].default;

describe.runIf(HAS_TEST_DB)("tesisler: stadyum, altyapı ve scout ağı (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let cookieA: string;
  let cookieB: string;
  let clock = Date.now();

  const get = (url: string, cookie?: string) =>
    app.inject({ method: "GET", url, headers: cookie ? { cookie } : {} });
  const facilitiesOf = async (clubId: string, cookie: string) => {
    const res = await get(`/api/clubs/${clubId}/facilities`, cookie);
    expect(res.statusCode).toBe(200);
    return ClubFacilitiesSchema.parse(res.json());
  };
  const upgrade = (cookie: string, clubId: string, kind: string) =>
    app.inject({
      method: "POST",
      url: `/api/clubs/${clubId}/facilities/${kind}/upgrade`,
      headers: { cookie },
    });
  const errorCode = (res: { json: () => unknown }) =>
    (res.json() as { error: { code: string } }).error.code;
  const budgetOf = async (clubId: string) =>
    (await db.select({ budget: clubs.budget }).from(clubs).where(eq(clubs.id, clubId)))[0]!.budget;
  const transactions = (clubId: string, kind: "investment" | "facilityUpkeep" | "tickets") =>
    db
      .select()
      .from(budgetTransactions)
      .where(and(eq(budgetTransactions.clubId, clubId), eq(budgetTransactions.kind, kind)));

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    await db.insert(settings).values([
      { key: "league.teams", value: 2 },
      { key: "auction.enabled", value: false },
      { key: "bigMoments.baseChance", value: 0 },
    ]);
    app = await buildApp({ db, config: testConfig, now: () => new Date(clock) });
    cookieA = await login(app, A.email);
    cookieB = await login(app, B.email);
    await startSeason(db, { startsOn: inDays(3), actor: null });
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("başlangıç: iki tesis de 1. seviyede; seviye tablosu ayarlardan gelir", async () => {
    const own = await facilitiesOf(A.id, cookieA);
    expect(own).toMatchObject({ clubId: A.id, available: OPENING });
    // İnşaat süresi seviyeye göre (2., 3., 4., 5. seviye: 3, 5, 7, 10 gün); üç tesiste aynı.
    for (const f of [own.stadium, own.academy, own.scoutNetwork!]) {
      expect(f.levels.map((l) => l.constructionDays)).toEqual([0, 3, 5, 7, 10]);
    }
    expect(own.stadium).toMatchObject({ kind: "stadium", level: 1, construction: null });
    expect(own.academy).toMatchObject({ kind: "academy", level: 1, construction: null });
    expect(own.stadium.levels.map((l) => [l.capacity, l.upgradeCost, l.upkeepPerSeason])).toEqual(
      STADIUM.map((l) => [l.capacity, l.upgradeCost, l.upkeepPerSeason]),
    );
    expect(own.stadium.levels.every((l) => l.youth === null)).toBe(true);
    expect(own.academy.levels.map((l) => [l.upgradeCost, l.upkeepPerSeason])).toEqual(
      ACADEMY.map((l) => [l.upgradeCost, l.upkeepPerSeason]),
    );
    // Genç sayısı seviyeden; kalite avcıdan (avcısız kulüp en zayıf seviyede: 62, %1).
    expect(own.academy.levels.map((l) => l.youth)).toEqual(
      [3, 4, 4, 5, 6].map((perSeason) => ({
        perSeason,
        averagePotential: 62,
        wonderkidPercent: 1,
      })),
    );
    // Scout ağı (Halit kararı, 2026-12-04): seviye 1'le başlar; aday sayısı ve kayma ayarlardan.
    expect(own.scoutNetwork).toMatchObject({ kind: "scoutNetwork", level: 1, construction: null });
    expect(
      own.scoutNetwork!.levels.map((l) => [l.upgradeCost, l.upkeepPerSeason, l.shortlist]),
    ).toEqual(
      NETWORK.map((l) => [
        l.upgradeCost,
        l.upkeepPerSeason,
        { candidates: l.candidates, levelShift: l.levelShift },
      ]),
    );
    expect(own.scoutNetwork!.levels.every((l) => l.capacity === null && l.youth === null)).toBe(
      true,
    );
    expect(own.academy.levels.every((l) => l.shortlist === null)).toBe(true);
    // Seviyeler herkese açık; kullanılabilir bütçe yalnızca sahibine.
    const seen = await facilitiesOf(A.id, cookieB);
    expect(seen.available).toBeNull();
    expect(seen.stadium).toEqual(own.stadium);
    expect((await get(`/api/clubs/${A.id}/facilities`)).statusCode).toBe(401);
    expect(
      (await get("/api/clubs/00000000-0000-4000-8000-000000000000/facilities", cookieA)).statusCode,
    ).toBe(404);
  });

  it("yükseltme: bedel peşin düşer, 2. seviye inşaatı 3 gün sürer; bitene kadar eski seviye geçerlidir", async () => {
    expect((await upgrade(cookieB, A.id, "stadium")).statusCode).toBe(403);
    expect((await upgrade(cookieA, A.id, "otopark")).statusCode).toBe(400);

    const res = await upgrade(cookieA, A.id, "stadium");
    expect(res.statusCode).toBe(200);
    const after = ClubFacilitiesSchema.parse(res.json());
    const cost = STADIUM[1]!.upgradeCost;
    expect(after.stadium).toMatchObject({
      level: 1,
      construction: {
        toLevel: 2,
        startedAt: new Date(clock).toISOString(),
        completesAt: new Date(clock + 3 * DAY).toISOString(),
      },
    });
    expect(after.available).toBe(OPENING - cost);
    expect(await budgetOf(A.id)).toBe(OPENING - cost);
    const [paid] = await transactions(A.id, "investment");
    expect(paid).toMatchObject({
      amount: -cost,
      season: 1,
      description: "Stadyum 2. seviye inşaatı",
    });

    // Aynı tesiste ikinci inşaat başlamaz; altyapı ayrı inşa edilebilir.
    const again = await upgrade(cookieA, A.id, "stadium");
    expect(again.statusCode).toBe(409);
    expect(errorCode(again)).toBe("under_construction");
    const academy = await upgrade(cookieA, A.id, "academy");
    expect(academy.statusCode).toBe(200);
    expect(ClubFacilitiesSchema.parse(academy.json()).academy.construction).toMatchObject({
      toLevel: 2,
    });
    expect(await budgetOf(A.id)).toBe(OPENING - cost - ACADEMY[1]!.upgradeCost);
    // İnşaatlar herkese görünür.
    expect((await facilitiesOf(A.id, cookieB)).stadium.construction).toMatchObject({ toLevel: 2 });
  });

  it("hatalar: bütçe yetmiyor, en üst seviye", async () => {
    await db
      .update(clubs)
      .set({ budget: STADIUM[1]!.upgradeCost - 1 })
      .where(eq(clubs.id, B.id));
    const poor = await upgrade(cookieB, B.id, "stadium");
    expect(poor.statusCode).toBe(409);
    expect(errorCode(poor)).toBe("insufficient_funds");
    expect(await transactions(B.id, "investment")).toEqual([]);

    await db.update(clubs).set({ budget: OPENING }).where(eq(clubs.id, B.id));
    await db
      .insert(facilities)
      .values({ clubId: B.id, type: "academy", level: 5 })
      .onConflictDoUpdate({ target: [facilities.clubId, facilities.type], set: { level: 5 } });
    const top = await upgrade(cookieB, B.id, "academy");
    expect(top.statusCode).toBe(409);
    expect(errorCode(top)).toBe("max_level");
    await db
      .update(facilities)
      .set({ level: 1 })
      .where(and(eq(facilities.clubId, B.id), eq(facilities.type, "academy")));
  });

  it("inşaat bitince tesis bir üst seviyeye çıkar; sıradaki yükseltme başlatılabilir", async () => {
    clock += 3 * DAY - 60_000;
    expect((await facilitiesOf(A.id, cookieA)).stadium.level).toBe(1);
    clock += 60_000;
    const done = await facilitiesOf(A.id, cookieB);
    expect(done.stadium).toMatchObject({ level: 2, construction: null });
    expect(done.academy).toMatchObject({ level: 2, construction: null });
    // Maç günü işi de aynı işi yapar (burada yapılacak iş kalmadı).
    expect(await completeConstructions(db, new Date(clock))).toBe(0);
    // Gerçek saatle süresi dolmuş bir inşaat: iş, maçlara dokunmadan (henüz günleri gelmedi) bitirir.
    await db
      .update(facilities)
      .set({
        upgradeStartedAt: new Date(Date.now() - DAY),
        upgradeCompletesAt: new Date(Date.now() - 1000),
      })
      .where(and(eq(facilities.clubId, A.id), eq(facilities.type, "academy")));
    const summary = await runMatchday(db, { now: new Date() });
    expect(summary.failed).toEqual([]);
    expect(summary.played).toEqual([]);
    expect(summary.constructionsCompleted).toBe(1);
    expect((await facilitiesOf(A.id, cookieA)).academy.level).toBe(3);

    const next = await upgrade(cookieA, A.id, "stadium");
    expect(next.statusCode).toBe(200);
    expect(ClubFacilitiesSchema.parse(next.json()).stadium.construction).toMatchObject({
      toLevel: 3,
      completesAt: new Date(clock + 5 * DAY).toISOString(),
    });
    const paid = await transactions(A.id, "investment");
    expect(paid.map((t) => t.description).sort()).toEqual([
      "Altyapı tesisi 2. seviye inşaatı",
      "Stadyum 2. seviye inşaatı",
      "Stadyum 3. seviye inşaatı",
    ]);
  });

  it("büyük stadyum daha çok bilet satar; tesis bakımı her hafta ödenir", async () => {
    const all = await db.select().from(fixtures);
    const rounds = all.reduce((m, f) => Math.max(m, f.round), 1);
    const homeA = all.find((f) => f.homeClubId === A.id)!;
    const homeB = all.find((f) => f.homeClubId === B.id)!;
    for (const fixture of [homeA, homeB]) {
      await db.transaction((tx) =>
        recordMatchFinance(tx as unknown as Db, fixture, { home: 1, away: 1 }, new Date(clock)),
      );
    }
    // A'nın stadyumu 2. seviye (18.000), B'ninki 1. seviye (12.000): aynı dolulukta 1,5 katı gelir.
    const rules = SETTINGS["economy.tickets"].default;
    const [ticketsA] = await transactions(A.id, "tickets");
    const [ticketsB] = await transactions(B.id, "tickets");
    expect(ticketsB!.amount).toBe(ticketIncome(0, null, 2, rules));
    expect(ticketsA!.amount).toBe(ticketIncome(0, null, 2, rules, 18_000 / 12_000));
    expect(ticketsA!.amount).toBeGreaterThan(ticketsB!.amount);

    // Bakım: A stadyum 2 + altyapı 3; B iki tesis de 1. seviye; ikisinin de scout ağı 1. seviye.
    // Süren inşaat bakımı artırmaz.
    const upkeepA =
      STADIUM[1]!.upkeepPerSeason + ACADEMY[2]!.upkeepPerSeason + NETWORK[0]!.upkeepPerSeason;
    const upkeepB =
      STADIUM[0]!.upkeepPerSeason + ACADEMY[0]!.upkeepPerSeason + NETWORK[0]!.upkeepPerSeason;
    const paidA = await transactions(A.id, "facilityUpkeep");
    const paidB = await transactions(B.id, "facilityUpkeep");
    expect(paidA).toHaveLength(2);
    expect(paidA.every((t) => t.amount === -Math.round(upkeepA / rounds))).toBe(true);
    expect(paidB.every((t) => t.amount === -Math.round(upkeepB / rounds))).toBe(true);
    expect(paidA[0]!.description).toMatch(/^Tesis bakımı, \d+\. hafta$/);
  });

  it("altyapı seviyesi gelecek genç sayısını, avcı kalitesini belirler", async () => {
    await db.insert(scouts).values({
      clubId: A.id,
      firstName: "Usta",
      lastName: "Avcı",
      age: 50,
      ability: 20,
      salary: 300_000,
      contractUntilSeason: 3,
    });
    const own = await facilitiesOf(A.id, cookieA);
    expect(own.academy.level).toBe(3);
    // En iyi avcı: her seviyede aynı kalite (75, %5); sayı seviyeye göre.
    expect(own.academy.levels.map((l) => l.youth)).toEqual(
      [3, 4, 4, 5, 6].map((perSeason) => ({
        perSeason,
        averagePotential: 75,
        wonderkidPercent: 5,
      })),
    );
    const scout = ClubScoutSchema.parse((await get(`/api/clubs/${A.id}/scout`, cookieA)).json());
    expect(scout.outlook).toMatchObject({ intakeCount: 4, averagePotential: 75 });
  });

  it("scout ağı: kendi ucundan, stadyumla aynı kurallarla yükselir", async () => {
    const network = (cookie: string, clubId: string) =>
      app.inject({
        method: "POST",
        url: `/api/clubs/${clubId}/facilities/scout-network/upgrade`,
        headers: { cookie },
      });
    expect((await network(cookieA, B.id)).statusCode).toBe(403);
    await db
      .update(clubs)
      .set({ budget: NETWORK[1]!.upgradeCost - 1 })
      .where(eq(clubs.id, B.id));
    const poor = await network(cookieB, B.id);
    expect(poor.statusCode).toBe(409);
    expect(errorCode(poor)).toBe("insufficient_funds");

    await db.update(clubs).set({ budget: 5_000_000 }).where(eq(clubs.id, B.id));
    const res = await network(cookieB, B.id);
    expect(res.statusCode).toBe(200);
    const after = ClubFacilitiesSchema.parse(res.json());
    expect(after.scoutNetwork).toMatchObject({ level: 1, construction: { toLevel: 2 } });
    expect(await budgetOf(B.id)).toBe(5_000_000 - NETWORK[1]!.upgradeCost);
    const [paid] = (await transactions(B.id, "investment")).filter((t) =>
      t.description.startsWith("Scout ağı"),
    );
    expect(paid).toMatchObject({
      amount: -NETWORK[1]!.upgradeCost,
      description: "Scout ağı 2. seviye inşaatı",
    });
    const busy = await network(cookieB, B.id);
    expect(errorCode(busy)).toBe("under_construction");
    // Stadyum inşaatı ayrı: scout ağı sürerken stadyum da yükseltilebilir.
    expect((await upgrade(cookieB, B.id, "stadium")).statusCode).toBe(200);

    clock += 15 * DAY;
    await completeConstructions(db, new Date(clock));
    expect((await facilitiesOf(B.id, cookieB)).scoutNetwork).toMatchObject({
      level: 2,
      construction: null,
    });
  });
});

import { AuctionStateSchema, LotSchema, POSITIONS } from "@kagz/shared";
import { and, asc, desc, eq, isNotNull, isNull } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { auctionLots, auctions, auditLog, fixtures, players, settings } from "../db/schema";
import {
  basePrice,
  contractSeasons,
  initialContractSeasons,
  seasonSalary,
} from "../domain/pricing";
import { runMatchday } from "../jobs/matchday";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { pricingRules, runDueAuctions } from "./auction";
import { runSeasonEnd } from "./season-end";
import { startSeason } from "./service";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MINUTE = 60_000;
const inDays = (d: number) => new Date(Date.now() + d * DAY).toISOString().slice(0, 10);

describe.runIf(HAS_TEST_DB)("transfer dönemleri ve havuz (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let cookie: string;
  let rounds: Date[];
  let clock = Date.now();

  const get = (url: string, withCookie: string | null = cookie) =>
    app.inject({ method: "GET", url, headers: withCookie ? { cookie: withCookie } : {} });
  const window = async (kind: "summer" | "winter") =>
    (await db.select().from(auctions).where(eq(auctions.kind, kind)))[0]!;
  const state = async () => {
    const res = await get("/api/auction");
    expect(res.statusCode).toBe(200);
    return { body: res.body, state: AuctionStateSchema.parse(res.json()) };
  };

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
    // Küçük lig (3 kulüp + 1 bot): 6 hafta, devre 3. haftadan sonra.
    await db.insert(settings).values([
      { key: "league.teams", value: 4 },
      { key: "auction.enabled", value: true },
      // Kupa ayrı testte (cup.int.test.ts).
      { key: "cup.enabled", value: false },
    ]);
    app = await buildApp({ db, config: testConfig, now: () => new Date(clock) });
    cookie = await login(app, A.email);
    await startSeason(db, { startsOn: inDays(10), actor: null });
    const rows = await db
      .selectDistinct({ round: fixtures.round, at: fixtures.scheduledAt })
      .from(fixtures)
      .orderBy(asc(fixtures.round));
    rounds = rows.map((r) => r.at);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("sezon başlayınca kadrolara maaş ve sözleşme yazılır (MY ve yaşa göre)", async () => {
    const rules = await pricingRules(db);
    const all = await db.select().from(players).where(isNotNull(players.clubId));
    const squad = all.filter((p) => p.squad === "first");
    expect(squad.length).toBeGreaterThanOrEqual(80);
    for (const p of squad) {
      expect(p.salary).toBe(seasonSalary(p.currentAbility, p.age, rules));
      expect(p.salary).toBeGreaterThan(0);
      expect(p.contractUntilSeason).toBe(initialContractSeasons(p.age, rules, p.id));
    }
    // PAF oyuncusuna maaş ödenmez; A takıma alınınca sözleşmesi yazılır.
    const youth = all.filter((p) => p.squad === "paf");
    expect(youth.length).toBeGreaterThan(40);
    expect(youth.every((p) => p.salary === 0 && p.contractUntilSeason === null)).toBe(true);
  });

  it("iki dönem takvime yazılır: yaz ilk maçtan 7 gün önce, kış devre arasında; ikisi de 72 saat", async () => {
    expect(rounds).toHaveLength(6);
    const summer = await window("summer");
    const winter = await window("winter");
    expect(summer).toMatchObject({ season: 1, status: "scheduled" });
    expect(summer.startsAt.getTime()).toBe(rounds[0]!.getTime() - 7 * DAY);
    expect(summer.endsAt.getTime() - summer.startsAt.getTime()).toBe(72 * HOUR);

    // Kış: ilk yarının son maçından (3. hafta) 15 saat sonra açılır, ikinci yarı başlamadan biter.
    expect(winter).toMatchObject({ season: 1, status: "scheduled" });
    expect(winter.startsAt.getTime()).toBe(rounds[2]!.getTime() + 15 * HOUR);
    expect(winter.endsAt.getTime() - winter.startsAt.getTime()).toBe(72 * HOUR);
    expect(rounds[3]!.getTime() - rounds[2]!.getTime()).toBeGreaterThanOrEqual(4 * DAY - 2 * HOUR);
    expect(winter.endsAt.getTime()).toBeLessThan(rounds[3]!.getTime());

    const [audit] = await db.select().from(auditLog).where(eq(auditLog.action, "season.start"));
    expect((audit!.after as { transferWindows: unknown[] }).transferWindows).toEqual([
      {
        kind: "summer",
        startsAt: summer.startsAt.toISOString(),
        endsAt: summer.endsAt.toISOString(),
      },
      {
        kind: "winter",
        startsAt: winter.startsAt.toISOString(),
        endsAt: winter.endsAt.toISOString(),
      },
    ]);
  });

  it("dönem açılmadan: sıradaki dönem görünür, havuz boş; kulübün para ve kadro durumu döner", async () => {
    expect((await get("/api/auction", null)).statusCode).toBe(401);
    const { state: s } = await state();
    const summer = await window("summer");
    expect(s.auction).toMatchObject({
      id: summer.id,
      season: 1,
      kind: "summer",
      status: "scheduled",
      startsAt: summer.startsAt.toISOString(),
    });
    expect(s.lots).toEqual([]);
    const wages = (await db.select().from(players).where(eq(players.clubId, A.id))).reduce(
      (sum, p) => sum + p.salary,
      0,
    );
    expect(s.finance).toEqual({
      clubId: A.id,
      // Açılış bakiyesi (14 M €) + sezonluk ortak gelir (6 M €).
      budget: 20_000_000,
      blocked: 0,
      available: 20_000_000,
      squadCount: 20,
      leadingCount: 0,
      squadMax: 25,
      wageTotal: wages,
      leadingWages: 0,
      wageCap: 3_600_000,
    });
  });

  it("saati gelince yaz dönemi açılır: her dalgada her mevkiden 4 oyuncu (288); taban fiyat, maaş ve sözleşme", async () => {
    const summer = await window("summer");
    const early = await runMatchday(db, { now: new Date(summer.startsAt.getTime() - MINUTE) });
    expect(early.auctionsOpened).toEqual([]);
    const due = await runMatchday(db, { now: summer.startsAt });
    expect(due.failed).toEqual([]);
    expect(due.auctionsOpened).toEqual([{ season: 1, kind: "summer", lots: 288 }]);
    // İkinci çalışmada yeniden açılmaz.
    expect((await runMatchday(db, { now: summer.startsAt })).auctionsOpened).toEqual([]);

    const rules = await pricingRules(db);
    const lots = await db
      .select({ lot: auctionLots, player: players })
      .from(auctionLots)
      .innerJoin(players, eq(players.id, auctionLots.playerId))
      .where(eq(auctionLots.auctionId, summer.id));
    expect(lots).toHaveLength(288);
    for (const { lot, player } of lots) {
      expect(player.clubId).toBeNull();
      expect(lot).toMatchObject({
        basePrice: basePrice(player.currentAbility, player.age, rules),
        salary: seasonSalary(player.currentAbility, player.age, rules),
        contractSeasons: contractSeasons(player.age, rules),
        status: "open",
        sellerClubId: null,
        winnerClubId: null,
      });
      // Dalgalar 12 saatte bir açılır, her oyuncunun açık artırması dalgasıyla 12 saat sürer.
      const offset = lot.opensAt.getTime() - summer.startsAt.getTime();
      expect(offset % (12 * HOUR)).toBe(0);
      expect(offset / (12 * HOUR)).toBeGreaterThanOrEqual(0);
      expect(offset / (12 * HOUR)).toBeLessThan(6);
      expect(lot.endsAt.getTime()).toBe(lot.opensAt.getTime() + 12 * HOUR);
    }
    const perWave = new Map<number, (typeof lots)[number]["player"][]>();
    for (const { lot, player } of lots) {
      const t = lot.opensAt.getTime();
      perWave.set(t, [...(perWave.get(t) ?? []), player]);
    }
    expect([...perWave.values()].map((w) => w.length)).toEqual([48, 48, 48, 48, 48, 48]);
    for (const position of POSITIONS) {
      // Her dalgada her mevkiden 4 oyuncu, aralarında o mevkinin en güçlü 6'sından biri (dalgalar
      // güçte de dengeli).
      const top6 = lots
        .filter((l) => l.player.position === position)
        .map((l) => l.player.currentAbility)
        .sort((a, b) => b - a)
        .at(5)!;
      for (const w of perWave.values()) {
        const here = w.filter((p) => p.position === position);
        expect(here).toHaveLength(4);
        expect(Math.max(...here.map((p) => p.currentAbility))).toBeGreaterThanOrEqual(top6);
      }
    }
    // Son dalga dönemin bitişinde biter.
    expect(Math.max(...lots.map((l) => l.lot.endsAt.getTime()))).toBe(summer.endsAt.getTime());
    // Havuz dengeli: kaleci var, gençler ve yüksek potansiyelliler var.
    const pool = lots.map((l) => l.player);
    expect(pool.some((p) => p.position === "GK")).toBe(true);
    expect(pool.filter((p) => p.age <= 20 && p.potential >= 82).length).toBeGreaterThanOrEqual(3);
    // Havuzdaki oyuncuların kulübü de sözleşmesi de yok.
    const free = await db
      .select()
      .from(players)
      .where(and(isNull(players.clubId), isNull(players.retiredSeason)));
    expect(free).toHaveLength(288);
    expect(free.every((p) => p.salary === 0 && p.contractUntilSeason === null)).toBe(true);

    const [audit] = await db.select().from(auditLog).where(eq(auditLog.action, "auction.open"));
    expect(audit).toMatchObject({
      target: "1:summer",
      after: { season: 1, kind: "summer", lots: 288, waves: 6 },
    });
  });

  it("açık dönem: açılmış dalgalar herkese görünür, sıradakiler gizli; teklif yokken en düşük teklif taban fiyattır", async () => {
    const summer = await window("summer");
    clock = summer.startsAt.getTime() + HOUR;
    const first = await state();
    expect(first.state.auction).toMatchObject({
      kind: "summer",
      status: "open",
      waves: {
        total: 6,
        current: {
          number: 1,
          opensAt: summer.startsAt.toISOString(),
          endsAt: new Date(summer.startsAt.getTime() + 12 * HOUR).toISOString(),
        },
        nextOpensAt: new Date(summer.startsAt.getTime() + 12 * HOUR).toISOString(),
      },
    });
    expect(first.state.auction).not.toHaveProperty("closedEarlyAt");
    expect(first.state.lots).toHaveLength(48);
    expect(first.state.lots.every((l) => l.wave === 1)).toBe(true);
    // Dalga açılır açılmaz görünür: 12. saatte 96, son dalgada 288.
    clock = summer.startsAt.getTime() + 12 * HOUR - 1;
    expect((await state()).state.lots).toHaveLength(48);
    clock = summer.startsAt.getTime() + 12 * HOUR;
    expect((await state()).state.lots).toHaveLength(96);
    // Gizli dalgadaki oyuncuya teklif verilemez.
    const hidden = (
      await db
        .select()
        .from(auctionLots)
        .where(eq(auctionLots.auctionId, summer.id))
        .orderBy(desc(auctionLots.opensAt))
    )[0]!;
    const bid = await app.inject({
      method: "POST",
      url: `/api/auction/lots/${hidden.id}/bids`,
      headers: { cookie },
      payload: { amount: hidden.basePrice },
    });
    expect(bid.statusCode).toBe(409);
    expect(bid.json().error.code).toBe("auction_closed");
    clock = summer.startsAt.getTime() + 60 * HOUR;
    const { body, state: s } = await state();
    expect(s.lots).toHaveLength(288);
    expect(s.auction?.waves).toMatchObject({ current: { number: 6 }, nextOpensAt: null });
    const truth = new Map(
      (await db.select().from(players).where(isNull(players.clubId))).map((p) => [p.id, p]),
    );
    for (const lot of s.lots) {
      LotSchema.parse(lot);
      expect(lot).toMatchObject({
        highestBid: null,
        bidCount: 0,
        minNextBid: lot.basePrice,
        // Önceki dalgaların süresi doldu (teklifsiz: satılmadı); son dalga açık.
        status: Date.parse(lot.endsAt) > clock ? "open" : "unsold",
        leading: false,
        winnerClubId: null,
        sellerClubId: null,
      });
      const p = truth.get(lot.player.id)!;
      expect(lot.player.clubId).toBeNull();
      expect(lot.player.potentialRange.min).toBeLessThanOrEqual(p.potential);
      expect(lot.player.potentialRange.max).toBeGreaterThanOrEqual(p.potential);
    }
    // Pahalıdan ucuza sıralı.
    expect(s.lots.filter((l) => l.status === "open")).toHaveLength(48);
    const prices = s.lots.map((l) => l.basePrice);
    expect(prices).toEqual([...prices].sort((a, b) => b - a));
    expect(body).not.toMatch(/"potential"|growthRate|agingProfile|rangeSeed|attributeProgress/);
    expect(s.finance).toMatchObject({ blocked: 0, leadingCount: 0, leadingWages: 0 });
  });

  it("kış dönemi devre arasında her dalgada her mevkiden 2 oyuncuyla (144) açılır; eski süreyle yazılmış dönem 72 saate uzar", async () => {
    const scheduled = await window("winter");
    // Dalgalardan önce 48 saatle takvime yazılmış dönem.
    await db
      .update(auctions)
      .set({ endsAt: new Date(scheduled.startsAt.getTime() + 48 * HOUR) })
      .where(eq(auctions.id, scheduled.id));
    const winter = await window("winter");
    expect(await runDueAuctions(db, new Date(winter.startsAt.getTime() - MINUTE))).toEqual([]);
    expect(await runDueAuctions(db, winter.startsAt)).toEqual([
      { season: 1, kind: "winter", lots: 144 },
    ]);
    // Kış havuzu 6 dalgaya 24'er; son dalga açılınca hepsi görünür.
    const opens = await db
      .select({ at: auctionLots.opensAt })
      .from(auctionLots)
      .where(eq(auctionLots.auctionId, winter.id));
    const counts = new Map<number, number>();
    for (const o of opens) counts.set(o.at.getTime(), (counts.get(o.at.getTime()) ?? 0) + 1);
    expect([...counts.values()]).toEqual([24, 24, 24, 24, 24, 24]);
    clock = winter.startsAt.getTime() + HOUR;
    expect((await state()).state.lots).toHaveLength(24);
    clock = winter.startsAt.getTime() + 60 * HOUR;
    const { state: s } = await state();
    expect(s.auction).toMatchObject({
      id: winter.id,
      kind: "winter",
      status: "open",
      endsAt: new Date(winter.startsAt.getTime() + 72 * HOUR).toISOString(),
    });
    expect(s.lots).toHaveLength(144);
  });

  it("sezon sonu işi açık havuzdaki oyunculara dokunmaz (henüz ligde değiller)", async () => {
    const pool = await db.select().from(players).where(isNull(players.clubId));
    expect(pool.length).toBe(432);
    // Yaşlı bir havuz oyuncusu: ligde olsaydı emekliliğini açıklardı.
    await db.update(players).set({ age: 44 }).where(eq(players.id, pool[0]!.id));
    // Sözleşmeler uzun: sezon sonunda kimse serbest kalmasın (bu test yalnızca havuza bakar).
    await db.update(players).set({ contractUntilSeason: 99 }).where(isNotNull(players.clubId));
    await db.update(fixtures).set({ status: "played" });
    const summary = await runSeasonEnd(db, 1, new Date());
    expect(summary?.season).toBe(1);
    expect(summary!.retired.concat(summary!.announced).some((x) => x.includes("Serbest"))).toBe(
      false,
    );
    const after = new Map(
      (await db.select().from(players).where(isNull(players.clubId))).map((p) => [p.id, p]),
    );
    expect(after.size).toBe(432);
    for (const p of pool) {
      expect(after.get(p.id)).toMatchObject({
        age: p.id === pool[0]!.id ? 44 : p.age,
        retiresAfterSeason: null,
        retiredSeason: null,
      });
    }
    // Kulüplü oyuncular yaşlandı.
    const [clubbed] = await db.select().from(players).where(eq(players.id, A.first[0]!));
    expect(clubbed!.age).toBeGreaterThan(16);
  });
});

describe.runIf(HAS_TEST_DB)("transfer dönemleri kapalıyken (gerçek veritabanı)", () => {
  it("dönem takvime yazılmaz; sözleşmeler yine de atanır", async () => {
    const { db, close } = await createTestDb();
    const app = await buildApp({ db, config: testConfig });
    try {
      const [A] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
      await db.insert(settings).values([
        { key: "league.teams", value: 2 },
        { key: "auction.enabled", value: false },
        // Kupa ayrı testte (cup.int.test.ts).
        { key: "cup.enabled", value: false },
      ]);
      await startSeason(db, { startsOn: inDays(3), actor: null });
      expect(await db.select().from(auctions)).toEqual([]);
      const squad = (await db.select().from(players).where(isNotNull(players.clubId))).filter(
        (p) => p.squad === "first",
      );
      expect(squad.every((p) => p.salary > 0 && p.contractUntilSeason !== null)).toBe(true);

      const res = await app.inject({
        method: "GET",
        url: "/api/auction",
        headers: { cookie: await login(app, A.email) },
      });
      const state = AuctionStateSchema.parse(res.json());
      expect(state.auction).toBeNull();
      expect(state.lots).toEqual([]);
      expect(state.finance).toMatchObject({ clubId: A.id, squadCount: 20 });
    } finally {
      await app.close();
      await close();
    }
  });
});

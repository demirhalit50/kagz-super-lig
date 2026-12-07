import {
  AuctionStateSchema,
  PlaceBidResponseSchema,
  minNextBid,
  type AuctionState,
} from "@kagz/shared";
import { and, eq, isNull } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  auctionLots,
  auctions,
  auditLog,
  bids,
  budgetTransactions,
  clubs,
  players,
  settings,
} from "../db/schema";
import { runMatchday } from "../jobs/matchday";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { runDueAuctions, settleAuctions } from "./auction";
import { startSeason } from "./service";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Sezon başındaki bütçe: açılış bakiyesi (14 M €) + sezonluk ortak gelir (6 M €). */
const OPENING = 20_000_000;
const inDays = (d: number) => new Date(Date.now() + d * DAY).toISOString().slice(0, 10);

describe.runIf(HAS_TEST_DB)("açık artırma: teklif, bloke ve kapanış (gerçek veritabanı)", () => {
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
  let lots: AuctionState["lots"];

  const state = async (cookie: string) => {
    const res = await app.inject({ method: "GET", url: "/api/auction", headers: { cookie } });
    expect(res.statusCode).toBe(200);
    return AuctionStateSchema.parse(res.json());
  };
  const bid = (cookie: string | null, lotId: string, amount: unknown) =>
    app.inject({
      method: "POST",
      url: `/api/auction/lots/${lotId}/bids`,
      headers: cookie ? { cookie } : {},
      payload: { amount },
    });
  const code = (res: { json: () => unknown }) =>
    (res.json() as { error: { code: string; details?: { minNextBid?: number } } }).error;
  const budgetOf = async (clubId: string) =>
    (await db.select({ budget: clubs.budget }).from(clubs).where(eq(clubs.id, clubId)))[0]!.budget;
  const setSetting = (key: string, value: unknown) =>
    db
      .insert(settings)
      .values({ key, value })
      .onConflictDoUpdate({ target: settings.key, set: { value } });
  const dropSetting = (key: string) => db.delete(settings).where(eq(settings.key, key));

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
    await db.insert(settings).values([
      { key: "league.teams", value: 4 },
      // Teklif kuralları tek dalgayla sınanır (dalgalar auction.int.test.ts'te).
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
    expect(await runDueAuctions(db, summer!.startsAt)).toHaveLength(1);
    endsAt = summer!.endsAt.getTime();
    clock = summer!.startsAt.getTime() + HOUR;
    lots = (await state(cookieA)).lots;
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("sezon başında her kulübe açılış bakiyesi yazılır (bir kez)", async () => {
    const all = await db.select().from(clubs);
    expect(all).toHaveLength(4);
    for (const club of all) expect(club.budget).toBe(OPENING);
    const opening = await db
      .select()
      .from(budgetTransactions)
      .where(eq(budgetTransactions.kind, "opening"));
    expect(opening).toHaveLength(4);
    expect(opening.every((t) => t.amount === 14_000_000 && t.season === 1)).toBe(true);
    expect((await state(cookieA)).finance).toMatchObject({
      budget: OPENING,
      blocked: 0,
      available: OPENING,
    });
  });

  it("ilk teklif taban fiyattan: tutar bloke olur; rakip tutarı görür, kimin verdiğini görmez", async () => {
    const lot = lots[0]!;
    const res = await bid(cookieA, lot.id, lot.basePrice);
    expect(res.statusCode).toBe(200);
    const out = PlaceBidResponseSchema.parse(res.json());
    expect(out.lot).toMatchObject({
      id: lot.id,
      highestBid: lot.basePrice,
      bidCount: 1,
      leading: true,
      myBid: lot.basePrice,
      minNextBid: minNextBid(lot.basePrice, lot.basePrice),
      status: "open",
      winnerClubId: null,
    });
    expect(out.finance).toMatchObject({
      budget: OPENING,
      blocked: lot.basePrice,
      available: OPENING - lot.basePrice,
      leadingCount: 1,
      leadingWages: lot.salary,
    });
    // Bütçe değişmez: para yalnızca blokedir, hareket yazılmaz.
    expect(await budgetOf(A.id)).toBe(OPENING);
    // Finans ayrıntısında da bloke görünür; herkese açık özette yoktur.
    const detail = await app.inject({
      method: "GET",
      url: `/api/clubs/${A.id}/finance`,
      headers: { cookie: cookieA },
    });
    expect(detail.json()).toMatchObject({
      blocked: lot.basePrice,
      available: OPENING - lot.basePrice,
      summary: { budget: OPENING },
    });
    const summaries = await app.inject({
      method: "GET",
      url: "/api/finances",
      headers: { cookie: cookieB },
    });
    expect(summaries.statusCode).toBe(200);
    expect(summaries.body).not.toContain("blocked");

    const rival = await app.inject({
      method: "GET",
      url: "/api/auction",
      headers: { cookie: cookieB },
    });
    const seen = AuctionStateSchema.parse(rival.json());
    expect(seen.lots.find((l) => l.id === lot.id)).toMatchObject({
      highestBid: lot.basePrice,
      bidCount: 1,
      leading: false,
      // Rakip yalnızca kendi teklifini görür.
      myBid: null,
      winnerClubId: null,
    });
    expect(seen.finance).toMatchObject({ clubId: B.id, blocked: 0 });
    expect(rival.body).not.toContain(A.id);
  });

  it("hatalar: zaten önde, düşük teklif (en düşük teklif döner), kulüpsüz, bilinmeyen oyuncu", async () => {
    const lot = lots[0]!;
    const min = minNextBid(lot.basePrice, lot.basePrice);
    const again = await bid(cookieA, lot.id, min);
    expect(again.statusCode).toBe(409);
    expect(code(again).code).toBe("already_leading");

    const low = await bid(cookieB, lot.id, min - 1);
    expect(low.statusCode).toBe(409);
    expect(code(low)).toMatchObject({ code: "bid_too_low", details: { minNextBid: min } });
    // Teklifsiz oyuncuda taban fiyatın altı da düşüktür.
    const under = await bid(cookieB, lots[1]!.id, lots[1]!.basePrice - 1);
    expect(code(under)).toMatchObject({
      code: "bid_too_low",
      details: { minNextBid: lots[1]!.basePrice },
    });

    expect((await bid(null, lot.id, min)).statusCode).toBe(401);
    expect((await bid(adminCookie, lot.id, min)).statusCode).toBe(403);
    expect((await bid(cookieB, "00000000-0000-4000-8000-000000000000", min)).statusCode).toBe(404);
    expect((await bid(cookieB, lot.id, 0)).statusCode).toBe(400);
    expect((await bid(cookieB, lot.id, 1.5)).statusCode).toBe(400);
    expect(await db.select().from(bids)).toHaveLength(1);
  });

  it("teklif geçilince para anında serbest kalır; kendi teklifi görünmeye devam eder", async () => {
    const lot = lots[0]!;
    const min = minNextBid(lot.basePrice, lot.basePrice);
    expect(min).toBe(Math.ceil(lot.basePrice * 1.05));
    const res = await bid(cookieB, lot.id, min);
    expect(res.statusCode).toBe(200);
    expect(PlaceBidResponseSchema.parse(res.json()).finance).toMatchObject({
      blocked: min,
      available: OPENING - min,
      leadingCount: 1,
    });
    const mine = await state(cookieA);
    expect(mine.finance).toMatchObject({ blocked: 0, available: OPENING, leadingCount: 0 });
    // Geçilen teklif "Teklif verdiklerim"de kalır (kulübün kendi en yüksek teklifi).
    expect(mine.lots.find((l) => l.id === lot.id)).toMatchObject({
      highestBid: min,
      bidCount: 2,
      leading: false,
      myBid: lot.basePrice,
    });
  });

  it("kullanılabilir bütçeyi aşan teklif reddedilir; aynı anda iki teklif olmayan parayı harcayamaz", async () => {
    const [x, y] = [lots[2]!, lots[3]!];
    // C'nin parası iki oyuncudan yalnızca birine yeter.
    await db
      .update(clubs)
      .set({ budget: x.basePrice + 1 })
      .where(eq(clubs.id, C.id));
    const over = await bid(cookieC, lots[0]!.id, OPENING);
    expect(code(over).code).toBe("insufficient_funds");

    const results = await Promise.all([
      bid(cookieC, x.id, x.basePrice),
      bid(cookieC, y.id, y.basePrice),
    ]);
    const statuses = results.map((r) => r.statusCode).sort();
    expect(statuses).toEqual([200, 409]);
    expect(code(results.find((r) => r.statusCode === 409)!).code).toBe("insufficient_funds");
    const after = await state(cookieC);
    expect(after.finance!.leadingCount).toBe(1);
    expect(after.finance!.available).toBeGreaterThanOrEqual(0);
    await db.update(clubs).set({ budget: OPENING }).where(eq(clubs.id, C.id));
  });

  it("kadro sınırı ve maaş tavanı teklif verirken kontrol edilir", async () => {
    const lot = lots[4]!;
    // A'nın kadrosu 20 kişi: sınır 20 olunca bir oyuncu daha sığmaz.
    await setSetting("league.squadMax", 20);
    expect(code(await bid(cookieA, lot.id, lot.basePrice)).code).toBe("squad_full");
    await dropSetting("league.squadMax");

    // Maaş tavanı kadronun maaşının altına inince hiçbir oyuncu alınamaz.
    await setSetting("economy.wageCapMultiple", 0.01);
    expect(code(await bid(cookieA, lot.id, lot.basePrice)).code).toBe("wage_cap_exceeded");
    await dropSetting("economy.wageCapMultiple");

    // Önde olunan oyuncular da kadroya sayılır: sınır 21 iken ikinci oyuncuya teklif verilemez.
    await setSetting("league.squadMax", 21);
    expect((await bid(cookieA, lot.id, lot.basePrice)).statusCode).toBe(200);
    expect(code(await bid(cookieA, lots[5]!.id, lots[5]!.basePrice)).code).toBe("squad_full");
    await dropSetting("league.squadMax");
  });

  it("son dakika koruması: bitişe 10 dakikadan az kala gelen teklif süreyi 10 dakika uzatır", async () => {
    const lot = lots[6]!;
    // 11 dakika kala: uzamaz.
    clock = endsAt - 11 * MINUTE;
    expect((await bid(cookieA, lot.id, lot.basePrice)).statusCode).toBe(200);
    const row = async () =>
      (await db.select().from(auctionLots).where(eq(auctionLots.id, lot.id)))[0]!;
    expect((await row()).endsAt.getTime()).toBe(endsAt);

    // 4 dakika kala: bu oyuncunun bitişi şu andan 10 dakika sonraya uzar; diğerleri değişmez.
    clock = endsAt - 4 * MINUTE;
    const res = await bid(cookieB, lot.id, minNextBid(lot.basePrice, lot.basePrice));
    expect(res.statusCode).toBe(200);
    expect(PlaceBidResponseSchema.parse(res.json()).lot.endsAt).toBe(
      new Date(clock + 10 * MINUTE).toISOString(),
    );
    expect((await row()).endsAt.getTime()).toBe(clock + 10 * MINUTE);
    const others = await db.select().from(auctionLots);
    expect(others.filter((l) => l.endsAt.getTime() !== endsAt)).toHaveLength(1);
  });

  it("süre dolunca: teklif kapanır, uzayan oyuncu açık kalır; kesinleşene kadar para blokede", async () => {
    clock = endsAt + 30_000;
    const closed = await bid(cookieC, lots[7]!.id, lots[7]!.basePrice);
    expect(code(closed).code).toBe("auction_closed");
    // Uzayan oyuncuya hâlâ teklif verilebilir.
    const extended = lots[6]!;
    const s = await state(cookieA);
    expect(s.lots.find((l) => l.id === extended.id)!.status).toBe("open");
    // İş henüz çalışmadı: süresi dolan oyuncu sonucuyla görünür, kazanan açıklanır.
    const won = s.lots.find((l) => l.id === lots[4]!.id)!;
    expect(won).toMatchObject({ status: "sold", leading: false, winnerClubId: A.id });
    expect(s.lots.find((l) => l.id === lots[7]!.id)!.status).toBe("unsold");
    expect(s.finance).toMatchObject({ budget: OPENING, blocked: lots[4]!.basePrice });

    // Kesinleştirme: süresi dolanlar işlenir ama dönem, uzayan oyuncu bitene kadar kapanmaz.
    const summary = await runMatchday(db, { now: new Date(clock) });
    expect(summary.failed).toEqual([]);
    expect(summary.auctionsClosed).toEqual([]);
    const rows = await db.select().from(auctionLots);
    expect(rows.filter((l) => l.status === "open").map((l) => l.id)).toEqual([extended.id]);
    expect((await state(cookieA)).auction!.status).toBe("open");
  });

  it("kazanan oyuncuyu alır: A takıma geçer, maaşı ve sözleşmesi yazılır, bedeli bütçeden düşer", async () => {
    const lot = lots[4]!;
    const [player] = await db.select().from(players).where(eq(players.id, lot.player.id));
    expect(player).toMatchObject({
      clubId: A.id,
      squad: "first",
      salary: lot.salary,
      contractUntilSeason: lot.contractSeasons,
      // Kulüpte 1–21 dolu (20 A takım + PAF): boştaki en küçük numara.
      shirtNumber: 22,
    });
    expect(await budgetOf(A.id)).toBe(OPENING - lot.basePrice);
    const [purchase] = await db
      .select()
      .from(budgetTransactions)
      .where(
        and(eq(budgetTransactions.clubId, A.id), eq(budgetTransactions.kind, "transferPurchase")),
      );
    expect(purchase).toMatchObject({ amount: -lot.basePrice, reference: lot.id });
    expect(purchase!.description).toContain(player!.lastName);

    const s = await state(cookieA);
    expect(s.finance).toMatchObject({
      budget: OPENING - lot.basePrice,
      blocked: 0,
      available: OPENING - lot.basePrice,
      squadCount: 21,
      leadingCount: 0,
    });
    // B iki oyuncu aldı (ilk oyuncu ve C'nin kazandığı hariç): bütçesi tekliflerinin toplamı kadar düştü.
    const first = lots[0]!;
    expect(
      (await db.select().from(players).where(eq(players.id, first.player.id)))[0],
    ).toMatchObject({ clubId: B.id, squad: "first" });
    // Teklif almayan oyuncunun kulübü yok.
    const [unsold] = await db.select().from(players).where(eq(players.id, lots[7]!.player.id));
    expect(unsold!.clubId).toBeNull();
  });

  it("uzayan oyuncu da bitince dönem kapanır; satışlar işlem kaydına yazılır", async () => {
    const extended = lots[6]!;
    const [row] = await db.select().from(auctionLots).where(eq(auctionLots.id, extended.id));
    clock = row!.endsAt.getTime();
    const closed = await settleAuctions(db, new Date(clock));
    const sold = (await db.select().from(auctionLots)).filter((l) => l.status === "sold");
    expect(closed).toEqual([
      { season: 1, kind: "summer", sold: sold.length, unsold: 48 - sold.length },
    ]);
    expect(sold.length).toBe(4);
    // Teklif almayan 44 oyuncu ligden silindi (tek dalga: her mevkiden 4); havuzda yalnızca satılanların kaydı kaldı.
    expect(await db.select().from(auctionLots)).toHaveLength(4);
    expect(await db.select().from(players).where(isNull(players.clubId))).toEqual([]);
    // İkinci çalışma hiçbir şey yapmaz.
    expect(await settleAuctions(db, new Date(clock + MINUTE))).toEqual([]);

    const [audit] = await db.select().from(auditLog).where(eq(auditLog.action, "auction.close"));
    const after = audit!.after as {
      sold: number;
      total: number;
      sales: { player: string; club: string; amount: number }[];
    };
    expect(after.sold).toBe(4);
    expect(after.sales).toHaveLength(4);
    expect(after.total).toBe(after.sales.reduce((s, x) => s + x.amount, 0));
    expect(after.sales.map((x) => x.amount)).toEqual(
      [...after.sales.map((x) => x.amount)].sort((a, b) => b - a),
    );
    // Bütçeler hareketlerin toplamıdır.
    for (const club of await db.select().from(clubs)) {
      const txs = await db
        .select()
        .from(budgetTransactions)
        .where(eq(budgetTransactions.clubId, club.id));
      expect(club.budget).toBe(txs.reduce((s, t) => s + t.amount, 0));
    }
    // Yaz dönemi kapandı: sıradaki (kış) dönem görünür, havuzu henüz yok.
    const s = await state(cookieA);
    expect(s.auction).toMatchObject({ kind: "winter", status: "scheduled" });
    expect(s.lots).toEqual([]);
  });
});

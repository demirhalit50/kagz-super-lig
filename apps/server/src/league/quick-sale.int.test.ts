import { autoPickTactic } from "@kagz/engine";
import {
  ClubFinanceDetailSchema,
  ClubTradesSchema,
  SellPlayerResponseSchema,
  TacticSchema,
  TradeBoardSchema,
} from "@kagz/shared";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  auctionLots,
  auctions,
  budgetTransactions,
  clubs,
  players,
  settings,
  tactics,
} from "../db/schema";
import { basePrice } from "../domain/pricing";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { pricingRules, runDueAuctions, settleAuctions } from "./auction";
import { startSeason } from "./service";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const inDays = (d: number) => new Date(Date.now() + d * DAY).toISOString().slice(0, 10);
/** Taban fiyatın adımı (`domain/pricing.ts`). */
const roundPrice = (v: number) => Math.round(v / 10_000) * 10_000;

describe.runIf(HAS_TEST_DB)("lige direkt satış (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let cookieA: string;
  let cookieB: string;
  let clock = Date.now();
  let summer: typeof auctions.$inferSelect;
  let winter: typeof auctions.$inferSelect;
  /** A'nın ilk 11'deki satılacak oyuncusu ve havuza konacak oyuncusu. */
  let sold: string;
  let listed: string;

  const call = (method: "GET" | "POST", url: string, cookie?: string, payload?: unknown) =>
    app.inject({
      method,
      url: `/api${url}`,
      headers: cookie ? { cookie } : {},
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });
  const sell = (cookie: string | undefined, clubId: string, playerId: string) =>
    call("POST", `/clubs/${clubId}/players/${playerId}/sale`, cookie);
  const code = (res: { json: () => unknown }) =>
    (res.json() as { error: { code: string } }).error.code;
  const detail = async (cookie: string, clubId: string) =>
    ClubFinanceDetailSchema.parse((await call("GET", `/clubs/${clubId}/finance`, cookie)).json());
  const row = async (id: string) => (await db.select().from(players).where(eq(players.id, id)))[0]!;
  const budgetOf = async (clubId: string) =>
    (await db.select({ budget: clubs.budget }).from(clubs).where(eq(clubs.id, clubId)))[0]!.budget;
  const firstTeam = (clubId: string) =>
    db
      .select()
      .from(players)
      .where(and(eq(players.clubId, clubId), eq(players.squad, "first")));
  const priceOf = async (id: string) => {
    const p = await row(id);
    return roundPrice(basePrice(p.currentAbility, p.age, await pricingRules(db)) * 0.75);
  };

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
    await db.insert(settings).values([
      { key: "league.teams", value: 4 },
      { key: "cup.enabled", value: false },
      { key: "bigMoments.baseChance", value: 0 },
      { key: "auction.poolPerPosition", value: { summer: 1, winter: 1 } },
    ]);
    app = await buildApp({ db, config: testConfig, now: () => new Date(clock) });
    cookieA = await login(app, A.email);
    cookieB = await login(app, B.email);
    await startSeason(db, { startsOn: inDays(10), actor: null });
    summer = (await db.select().from(auctions).where(eq(auctions.kind, "summer")))[0]!;
    winter = (await db.select().from(auctions).where(eq(auctions.kind, "winter")))[0]!;

    // A'nın kayıtlı taktiği var: satılan oyuncu ilk 11'den çıkmalı.
    const squad = await firstTeam(A.id);
    const tactic = autoPickTactic(
      squad.map((p) => ({ id: p.id, position: p.position, currentAbility: p.currentAbility })),
    );
    await db.insert(tactics).values({ clubId: A.id, tactic });
    const lineup = new Set(tactic.lineup.map((s) => s.playerId));
    sold = squad.find((p) => lineup.has(p.id) && p.position !== "GK")!.id;
    listed = squad.find((p) => !lineup.has(p.id))!.id;
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("maaş listesinde A takım oyuncusunun lige satış fiyatı: taban fiyatın %75'i", async () => {
    const wages = (await detail(cookieA, A.id)).wages;
    expect(wages.find((w) => w.playerId === sold)?.quickSalePrice).toBe(await priceOf(sold));
    for (const w of wages) {
      const p = await row(w.playerId);
      expect(w.quickSalePrice !== undefined).toBe(p.squad === "first");
    }
  });

  it("yalnızca sahibi, yalnızca kendi A takım oyuncusunu satar", async () => {
    expect((await sell(undefined, A.id, sold)).statusCode).toBe(401);
    expect((await sell(cookieB, A.id, sold)).statusCode).toBe(403);
    const other = (await firstTeam(B.id))[0]!.id;
    expect((await sell(cookieA, A.id, other)).statusCode).toBe(404);
    expect(code(await sell(cookieA, A.id, A.paf))).toBe("not_first_team");
  });

  it("havuza konmuş oyuncu satılamaz ve satış fiyatı görünmez", async () => {
    expect(
      (await call("POST", `/clubs/${A.id}/players/${listed}/listing`, cookieA)).statusCode,
    ).toBe(200);
    expect(code(await sell(cookieA, A.id, listed))).toBe("player_listed");
    const w = (await detail(cookieA, A.id)).wages.find((x) => x.playerId === listed);
    expect(w).toMatchObject({ listed: true });
    expect(w?.quickSalePrice).toBeUndefined();
  });

  it("A takım en az 18 kişi kalmalı (havuzdakiler gitmiş sayılır)", async () => {
    // A takım 20 kişi, biri havuzda: alt sınır 19 olunca satış olmaz.
    await db.insert(settings).values({ key: "league.squadMin", value: 19 });
    expect(code(await sell(cookieA, A.id, sold))).toBe("squad_too_small");
    await db.delete(settings).where(eq(settings.key, "league.squadMin"));
  });

  it("dönem dışında da satılır: para hemen bütçeye, oyuncu serbest, ilk 11'den çıkar, takası düşer", async () => {
    // Takas teklifi için dönemi aç; teklifte satılacak oyuncu var.
    expect(await runDueAuctions(db, summer.startsAt)).toHaveLength(1);
    clock = summer.startsAt.getTime() + HOUR;
    const board = TradeBoardSchema.parse(
      (await call("GET", `/clubs/${A.id}/trades/board/${B.id}`, cookieA)).json(),
    );
    const mine = board.own.players.find((p) => p.player.id === sold)!;
    const theirs = [...board.partner.players].sort(
      (x, y) => Math.abs(x.basePrice - mine.basePrice) - Math.abs(y.basePrice - mine.basePrice),
    )[0]!;
    const proposed = await call("POST", `/clubs/${A.id}/trades`, cookieA, {
      receiverClubId: B.id,
      offeredPlayerIds: [sold],
      requestedPlayerIds: [theirs.player.id],
    });
    expect(proposed.statusCode).toBe(200);
    // Dönem kapansın: satış yine yapılır.
    await settleAuctions(db, new Date(summer.endsAt.getTime() + MINUTE));
    clock = summer.endsAt.getTime() + HOUR;

    const price = await priceOf(sold);
    const before = await budgetOf(A.id);
    const res = await sell(cookieA, A.id, sold);
    expect(res.statusCode).toBe(200);
    expect(SellPlayerResponseSchema.parse(res.json())).toMatchObject({
      price,
      summary: { clubId: A.id, budget: before + price },
    });
    expect(await row(sold)).toMatchObject({
      clubId: null,
      shirtNumber: null,
      salary: 0,
      contractUntilSeason: null,
    });
    const [tx] = await db
      .select()
      .from(budgetTransactions)
      .where(
        and(eq(budgetTransactions.kind, "transferSale"), eq(budgetTransactions.reference, sold)),
      );
    expect(tx).toMatchObject({ clubId: A.id, amount: price, season: 1 });
    const [saved] = await db.select().from(tactics).where(eq(tactics.clubId, A.id));
    const tactic = TacticSchema.parse(saved!.tactic);
    expect(tactic.lineup.some((s) => s.playerId === sold)).toBe(false);
    // Oyuncunun açık takası düştü (dönem kapandığı için zaten düşmüş de olabilir: ikisi de olur).
    const trades = ClubTradesSchema.parse(
      (await call("GET", `/clubs/${A.id}/trades`, cookieA)).json(),
    );
    expect(trades.trades[0]?.status).not.toBe("pending");
    // Aynı oyuncu ikinci kez satılamaz.
    expect((await sell(cookieA, A.id, sold)).statusCode).toBe(404);
  });

  it("açık takası olan oyuncu dönem açıkken satılınca teklif düşer", async () => {
    // Kış dönemini aç; satılan oyuncu (serbest) kış havuzuna girer.
    clock = winter.startsAt.getTime() + HOUR;
    expect(await runDueAuctions(db, winter.startsAt)).toHaveLength(1);
    const [lot] = await db.select().from(auctionLots).where(eq(auctionLots.playerId, sold));
    expect(lot).toMatchObject({ origin: "free", sellerClubId: null, auctionId: winter.id });

    const board = TradeBoardSchema.parse(
      (await call("GET", `/clubs/${B.id}/trades/board/${A.id}`, cookieB)).json(),
    );
    const want = board.partner.players.find((p) => !p.listed)!;
    const give = [...board.own.players].sort(
      (x, y) => Math.abs(x.basePrice - want.basePrice) - Math.abs(y.basePrice - want.basePrice),
    )[0]!;
    const proposed = await call("POST", `/clubs/${B.id}/trades`, cookieB, {
      receiverClubId: A.id,
      offeredPlayerIds: [give.player.id],
      requestedPlayerIds: [want.player.id],
    });
    expect(proposed.statusCode).toBe(200);
    const tradeId = (proposed.json() as { id: string }).id;

    expect((await sell(cookieA, A.id, want.player.id)).statusCode).toBe(200);
    const trades = ClubTradesSchema.parse(
      (await call("GET", `/clubs/${A.id}/trades`, cookieA)).json(),
    );
    expect(trades.trades.find((t) => t.id === tradeId)?.status).toBe("cancelled");
  });

  it("eksi bütçeli kulüp satınca para eksiyi kapatır; özet eksiyi gizlemez", async () => {
    // Maaş ve bakım bütçeyi sıfırın altına itmiş olsun.
    await db.update(clubs).set({ budget: -2_000_000 }).where(eq(clubs.id, A.id));
    // Önceki satışlardan sonra kadro alt sınırı engel olmasın.
    await db.insert(settings).values({ key: "league.squadMin", value: 1 });
    const target = (await firstTeam(A.id)).find((p) => p.id !== listed)!.id;
    const price = await priceOf(target);
    const res = await sell(cookieA, A.id, target);
    await db.delete(settings).where(eq(settings.key, "league.squadMin"));
    expect(res.statusCode).toBe(200);
    expect(SellPlayerResponseSchema.parse(res.json())).toMatchObject({
      price,
      summary: { budget: -2_000_000 + price },
    });
    expect(await budgetOf(A.id)).toBe(-2_000_000 + price);
    expect((await detail(cookieA, A.id)).summary.budget).toBe(-2_000_000 + price);
  });
});

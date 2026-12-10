import {
  ClubTradesSchema,
  TradeBoardSchema,
  TradeSchema,
  TransfersPageSchema,
  type Trade,
  type TradeBoard,
} from "@kagz/shared";
import { and, eq, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { auctions, budgetTransactions, clubs, news, players, settings } from "../db/schema";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { runDueAuctions } from "./auction";
import { startSeason } from "./service";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const inDays = (d: number) => new Date(Date.now() + d * DAY).toISOString().slice(0, 10);

describe.runIf(HAS_TEST_DB)("takas ve doğrudan satış (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let C: TestClub;
  let botId: string;
  let cookieA: string;
  let cookieB: string;
  let cookieC: string;
  let adminCookie: string;
  let clock = Date.now();
  let opensAt: number;

  const call = (method: "GET" | "POST", url: string, cookie: string, payload?: unknown) =>
    app.inject({
      method,
      url: `/api${url}`,
      headers: { cookie },
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });
  const errorOf = (res: { json: () => unknown }) =>
    (res.json() as { error: { code: string; details?: Record<string, unknown> } }).error;
  const setSetting = (key: string, value: unknown) =>
    db
      .insert(settings)
      .values({ key, value })
      .onConflictDoUpdate({ target: settings.key, set: { value } });
  const dropSetting = (key: string) => db.delete(settings).where(eq(settings.key, key));
  const budgetOf = async (clubId: string) =>
    (await db.select({ budget: clubs.budget }).from(clubs).where(eq(clubs.id, clubId)))[0]!.budget;
  const board = async (cookie: string, clubId: string, partnerId: string): Promise<TradeBoard> => {
    const res = await call("GET", `/clubs/${clubId}/trades/board/${partnerId}`, cookie);
    expect(res.statusCode).toBe(200);
    return TradeBoardSchema.parse(res.json());
  };
  const propose = (cookie: string, clubId: string, body: unknown) =>
    call("POST", `/clubs/${clubId}/trades`, cookie, body);
  const act = (cookie: string, clubId: string, tradeId: string, action: string) =>
    call("POST", `/clubs/${clubId}/trades/${tradeId}/${action}`, cookie);
  const list = async (cookie: string, clubId: string) => {
    const res = await call("GET", `/clubs/${clubId}/trades`, cookie);
    expect(res.statusCode).toBe(200);
    return ClubTradesSchema.parse(res.json());
  };
  /** Taban fiyatı birbirine en yakın oyuncu çifti (biri benden, biri karşıdan). */
  const closestPair = (b: TradeBoard, skip: ReadonlySet<string> = new Set()) => {
    let best: { mine: string; theirs: string; gap: number; price: number } | null = null;
    for (const m of b.own.players) {
      if (m.listed || skip.has(m.player.id)) continue;
      for (const t of b.partner.players) {
        if (t.listed || skip.has(t.player.id)) continue;
        const gap = Math.abs(m.basePrice - t.basePrice) / Math.max(m.basePrice, t.basePrice);
        if (!best || gap < best.gap) {
          best = { mine: m.player.id, theirs: t.player.id, gap, price: t.basePrice };
        }
      }
    }
    return best!;
  };

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
    await db.insert(settings).values([
      { key: "league.teams", value: 4 },
      { key: "cup.enabled", value: false },
    ]);
    app = await buildApp({ db, config: testConfig, now: () => new Date(clock) });
    cookieA = await login(app, A.email);
    cookieB = await login(app, B.email);
    cookieC = await login(app, C.email);
    adminCookie = await login(app, await addAdmin(db));
    await startSeason(db, { startsOn: inDays(10), actor: null });
    const [bot] = await db.select({ id: clubs.id }).from(clubs).where(eq(clubs.isBot, true));
    botId = bot!.id;
    const [summer] = await db.select().from(auctions).where(eq(auctions.kind, "summer"));
    opensAt = summer!.startsAt.getTime();
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("transfer dönemi kapalıyken teklif gönderilemez; tahta pencereyi kapalı gösterir", async () => {
    const b = await board(cookieA, A.id, B.id);
    expect(b.window).toEqual({ open: false, endsAt: null });
    const pair = closestPair(b);
    const res = await propose(cookieA, A.id, {
      receiverClubId: B.id,
      offeredPlayerIds: [pair.mine],
      requestedPlayerIds: [pair.theirs],
    });
    expect(res.statusCode).toBe(409);
    expect(errorOf(res).code).toBe("window_closed");
    // Dönemi aç.
    expect(await runDueAuctions(db, new Date(opensAt))).toHaveLength(1);
    clock = opensAt + HOUR;
  });

  it("tahta: iki A takımı, taban fiyatlar; karşı kulübün maaşları gizli; bot ve kendi kulübün olmaz", async () => {
    const b = await board(cookieA, A.id, B.id);
    expect(b.window.open).toBe(true);
    expect(b.own.players).toHaveLength(20);
    expect(b.partner.players).toHaveLength(20);
    expect(b.own.players.every((p) => p.salary !== null && p.salary > 0)).toBe(true);
    expect(b.partner.players.every((p) => p.salary === null)).toBe(true);
    expect(b.own.players.every((p) => p.basePrice > 0 && !p.listed)).toBe(true);
    expect(b.rules).toMatchObject({ maxValueGap: 0.3, maxOpen: 5, ttlHours: 24, squadMin: 18 });
    expect(b.own).toMatchObject({ squadCount: 20, openCount: 0, leadingCount: 0 });
    // PAF oyuncusu tahtada yok.
    expect(b.own.players.some((p) => p.player.id === A.paf)).toBe(false);

    for (const partner of [botId, A.id]) {
      const res = await call("GET", `/clubs/${A.id}/trades/board/${partner}`, cookieA);
      expect(res.statusCode).toBe(409);
      expect(errorOf(res).code).toBe("invalid_partner");
    }
    expect((await call("GET", `/clubs/${A.id}/trades/board/${B.id}`, cookieB)).statusCode).toBe(
      403,
    );
    expect((await call("GET", `/clubs/${A.id}/trades`, cookieB)).statusCode).toBe(403);
  });

  it("gönderme kuralları: adalet sınırı, A takım oyuncusu, havuz, bot", async () => {
    const b = await board(cookieA, A.id, B.id);
    const cheapest = [...b.own.players].sort((x, y) => x.basePrice - y.basePrice)[0]!;
    const priciest = [...b.partner.players].sort((x, y) => y.basePrice - x.basePrice)[0]!;
    // Hediye: karşılıksız oyuncu istemek.
    let res = await propose(cookieA, A.id, {
      receiverClubId: B.id,
      offeredPlayerIds: [],
      requestedPlayerIds: [priciest.player.id],
    });
    expect(res.statusCode).toBe(409);
    expect(errorOf(res)).toMatchObject({
      code: "value_gap",
      details: { proposer: 0, receiver: priciest.basePrice, minRatio: 0.7 },
    });
    // %70'in hemen altı geçmez, tam %70 geçer (para ile).
    const need = Math.ceil(priciest.basePrice * 0.7);
    res = await propose(cookieA, A.id, {
      receiverClubId: B.id,
      offeredPlayerIds: [],
      requestedPlayerIds: [priciest.player.id],
      money: { amount: need - 1, payer: "proposer" },
    });
    expect(errorOf(res).code).toBe("value_gap");

    // PAF oyuncusu ve başka kulübün oyuncusu takasa konamaz.
    for (const offered of [A.paf, C.first[0]!]) {
      res = await propose(cookieA, A.id, {
        receiverClubId: B.id,
        offeredPlayerIds: [offered],
        requestedPlayerIds: [],
        money: { amount: 1_000_000, payer: "receiver" },
      });
      expect(res.statusCode).toBe(409);
      expect(errorOf(res).code).toBe("player_unavailable");
    }
    // Bot kulüple takas yok; kendine teklif yok.
    for (const receiverClubId of [botId, A.id]) {
      res = await propose(cookieA, A.id, {
        receiverClubId,
        offeredPlayerIds: [cheapest.player.id],
        requestedPlayerIds: [],
        money: { amount: cheapest.basePrice, payer: "receiver" },
      });
      expect(errorOf(res).code).toBe("invalid_partner");
    }
    // Havuza konmuş oyuncu takasa konamaz.
    const listedId = b.own.players[b.own.players.length - 1]!.player.id;
    expect(
      (await call("POST", `/clubs/${A.id}/players/${listedId}/listing`, cookieA)).statusCode,
    ).toBe(200);
    res = await propose(cookieA, A.id, {
      receiverClubId: B.id,
      offeredPlayerIds: [listedId],
      requestedPlayerIds: [],
      money: { amount: 1_000_000, payer: "receiver" },
    });
    expect(errorOf(res).code).toBe("player_listed");
    expect(
      (await board(cookieA, A.id, B.id)).own.players.find((p) => p.player.id === listedId),
    ).toMatchObject({ listed: true });
    // Boş teklif ve tekrar eden oyuncu şemada reddedilir.
    res = await propose(cookieA, A.id, {
      receiverClubId: B.id,
      offeredPlayerIds: [],
      requestedPlayerIds: [],
    });
    expect(res.statusCode).toBe(400);
  });

  let first: Trade;
  let rival: Trade;

  it("teklif: iki taraf görür, üçüncü kulüp görmez; değerler teklif anındaki taban fiyat", async () => {
    const b = await board(cookieA, A.id, B.id);
    const pair = closestPair(b);
    const res = await propose(cookieA, A.id, {
      receiverClubId: B.id,
      offeredPlayerIds: [pair.mine],
      requestedPlayerIds: [pair.theirs],
    });
    expect(res.statusCode).toBe(200);
    first = TradeSchema.parse(res.json());
    const mine = b.own.players.find((p) => p.player.id === pair.mine)!;
    expect(first).toMatchObject({
      proposerClubId: A.id,
      receiverClubId: B.id,
      status: "pending",
      money: null,
      values: { proposer: mine.basePrice, receiver: pair.price },
      respondedAt: null,
      expiresAt: new Date(clock + 24 * HOUR).toISOString(),
    });
    // Teklifteki oyuncunun sözleşmesi iki tarafa da görünür.
    expect(first.receiverPlayers[0]!.salary).toBeGreaterThan(0);
    expect(first.receiverPlayers[0]!.contractSeasonsLeft).toBeGreaterThan(0);

    expect((await list(cookieA, A.id)).trades.map((t) => t.id)).toEqual([first.id]);
    expect((await list(cookieB, B.id)).trades.map((t) => t.id)).toEqual([first.id]);
    expect((await list(cookieC, C.id)).trades).toEqual([]);
    expect((await board(cookieA, A.id, B.id)).own.openCount).toBe(1);

    // Aynı oyuncu C'nin teklifinde de olabilir: C, B'nin oyuncusunu parayla istiyor.
    const theirs = b.partner.players.find((p) => p.player.id === pair.theirs)!;
    clock += 1000;
    const res2 = await propose(cookieC, C.id, {
      receiverClubId: B.id,
      offeredPlayerIds: [],
      requestedPlayerIds: [pair.theirs],
      money: { amount: theirs.basePrice, payer: "proposer" },
    });
    expect(res2.statusCode).toBe(200);
    rival = TradeSchema.parse(res2.json());
    expect(rival.money).toEqual({ amount: theirs.basePrice, payer: "proposer" });
  });

  it("yetki: kabul ve ret karşı tarafın, geri çekme gönderenin; üçüncü kulüp teklifi göremez", async () => {
    expect((await act(cookieA, A.id, first.id, "accept")).statusCode).toBe(403);
    expect((await act(cookieA, A.id, first.id, "reject")).statusCode).toBe(403);
    expect((await act(cookieB, B.id, first.id, "withdraw")).statusCode).toBe(403);
    expect((await act(cookieC, C.id, first.id, "accept")).statusCode).toBe(404);
    // Başkasının kulübü adına işlem yapılamaz.
    expect((await act(cookieA, B.id, first.id, "accept")).statusCode).toBe(403);
  });

  it("açık teklif sınırı", async () => {
    await setSetting("trade.maxOpen", 1);
    const b = await board(cookieA, A.id, C.id);
    const pair = closestPair(b, new Set([first.proposerPlayers[0]!.player.id]));
    const res = await propose(cookieA, A.id, {
      receiverClubId: C.id,
      offeredPlayerIds: [pair.mine],
      requestedPlayerIds: [pair.theirs],
    });
    expect(res.statusCode).toBe(409);
    expect(errorOf(res).code).toBe("too_many_open");
    await dropSetting("trade.maxOpen");
  });

  it("kabul: oyuncular sözleşmesiyle geçer, numaralar çakışmaz, diğer teklif düşer, haber çıkar", async () => {
    const mineId = first.proposerPlayers[0]!.player.id;
    const theirsId = first.receiverPlayers[0]!.player.id;
    const before = await db
      .select()
      .from(players)
      .where(inArray(players.id, [mineId, theirsId]));
    const res = await act(cookieB, B.id, first.id, "accept");
    expect(res.statusCode).toBe(200);
    const accepted = TradeSchema.parse(res.json());
    expect(accepted).toMatchObject({
      status: "accepted",
      respondedAt: new Date(clock).toISOString(),
    });

    const after = await db
      .select()
      .from(players)
      .where(inArray(players.id, [mineId, theirsId]));
    const row = (id: string, rows: typeof after) => rows.find((p) => p.id === id)!;
    expect(row(mineId, after)).toMatchObject({
      clubId: B.id,
      squad: "first",
      salary: row(mineId, before).salary,
      contractUntilSeason: row(mineId, before).contractUntilSeason,
    });
    expect(row(theirsId, after)).toMatchObject({
      clubId: A.id,
      salary: row(theirsId, before).salary,
    });
    for (const club of [A.id, B.id]) {
      const numbers = (
        await db.select({ n: players.shirtNumber }).from(players).where(eq(players.clubId, club))
      )
        .map((r) => r.n)
        .filter((n) => n !== null);
      expect(new Set(numbers).size).toBe(numbers.length);
    }
    // C'nin aynı oyuncuyu isteyen teklifi düştü; para yoktu, bütçe hareketi yok.
    const tradesB = await list(cookieB, B.id);
    expect(tradesB.trades.find((t) => t.id === rival.id)!.status).toBe("cancelled");
    expect(
      await db.select().from(budgetTransactions).where(eq(budgetTransactions.reference, first.id)),
    ).toEqual([]);
    const [item] = await db
      .select()
      .from(news)
      .where(eq(news.title, `Takas: Test Kulübü 1 – Test Kulübü 2`));
    expect(item).toMatchObject({ kind: "headline", source: "system" });
    expect(item!.clubIds.sort()).toEqual([A.id, B.id].sort());
    expect(item!.playerIds.sort()).toEqual([mineId, theirsId].sort());
    // Kabul edilen teklif ikinci kez kabul edilemez.
    const again = await act(cookieB, B.id, first.id, "accept");
    expect(errorOf(again).code).toBe("not_pending");
    // Kabul edilen takas herkese açık transfer listesine iki satır olarak düşer.
    const page = TransfersPageSchema.parse(
      (await app.inject({ method: "GET", url: "/api/league/transfers" })).json(),
    );
    const rows = page.transfers.filter((t) => t.dealId === `trade:${first.id}`);
    expect(rows.map((t) => [t.kind, t.player.playerId, t.fromClubId, t.toClubId]).sort()).toEqual(
      [
        ["trade", mineId, A.id, B.id],
        ["trade", theirsId, B.id, A.id],
      ].sort(),
    );
    expect(rows.every((t) => t.at === new Date(clock).toISOString())).toBe(true);
  });

  it("doğrudan satış: para kesintisiz geçer; ödeyenin bütçesi kabul anında denetlenir", async () => {
    const b = await board(cookieC, C.id, A.id);
    const target = b.partner.players
      .filter((p) => !p.listed)
      .sort((x, y) => x.basePrice - y.basePrice)[0]!;
    // C, A'nın oyuncusunu parayla istiyor; ama bütçesi yetmezse gönderemez.
    const budgetC = await budgetOf(C.id);
    let res = await propose(cookieC, C.id, {
      receiverClubId: A.id,
      offeredPlayerIds: [],
      requestedPlayerIds: [target.player.id],
      money: { amount: budgetC + 1, payer: "proposer" },
    });
    // Değer farkı büyük olsa da önce adalet bakılır: çok para da %30'u aşar.
    expect(errorOf(res).code).toBe("value_gap");
    await setSetting("trade.maxValueGap", 1);
    res = await propose(cookieC, C.id, {
      receiverClubId: A.id,
      offeredPlayerIds: [],
      requestedPlayerIds: [target.player.id],
      money: { amount: budgetC + 1, payer: "proposer" },
    });
    expect(errorOf(res)).toMatchObject({ code: "insufficient_funds", details: { clubId: C.id } });
    await dropSetting("trade.maxValueGap");

    res = await propose(cookieC, C.id, {
      receiverClubId: A.id,
      offeredPlayerIds: [],
      requestedPlayerIds: [target.player.id],
      money: { amount: target.basePrice, payer: "proposer" },
    });
    expect(res.statusCode).toBe(200);
    const sale = TradeSchema.parse(res.json());
    const beforeA = await budgetOf(A.id);
    const beforeC = await budgetOf(C.id);
    res = await act(cookieA, A.id, sale.id, "accept");
    expect(res.statusCode).toBe(200);
    expect(await budgetOf(A.id)).toBe(beforeA + target.basePrice);
    expect(await budgetOf(C.id)).toBe(beforeC - target.basePrice);
    const txs = await db
      .select()
      .from(budgetTransactions)
      .where(eq(budgetTransactions.reference, sale.id));
    expect(txs.map((t) => [t.clubId, t.kind, t.amount]).sort()).toEqual(
      [
        [A.id, "transferSale", target.basePrice],
        [C.id, "transferPurchase", -target.basePrice],
      ].sort(),
    );
    const [moved] = await db.select().from(players).where(eq(players.id, target.player.id));
    expect(moved!.clubId).toBe(C.id);
    // Doğrudan satış transfer listesinde bedeliyle görünür.
    const page = TransfersPageSchema.parse(
      (await app.inject({ method: "GET", url: "/api/league/transfers" })).json(),
    );
    expect(page.transfers.find((t) => t.dealId === `trade:${sale.id}`)).toMatchObject({
      kind: "sale",
      player: { playerId: target.player.id },
      fromClubId: A.id,
      toClubId: C.id,
      fee: target.basePrice,
      dealMoney: null,
    });
  });

  it("kadro sınırı: A takım 18'in altına düşemez", async () => {
    // A'nın A takımı: 20 (1 havuzda) − 1 + 1 − 1 = 19; havuzdaki gitmiş sayılır → 18.
    const b = await board(cookieA, A.id, B.id);
    const giving = b.own.players.filter((p) => !p.listed).slice(0, 1);
    const value = giving.reduce((s, p) => s + p.basePrice, 0);
    const res = await propose(cookieA, A.id, {
      receiverClubId: B.id,
      offeredPlayerIds: giving.map((p) => p.player.id),
      requestedPlayerIds: [],
      money: { amount: value, payer: "receiver" },
    });
    expect(res.statusCode).toBe(409);
    expect(errorOf(res)).toMatchObject({ code: "squad_size", details: { clubId: A.id } });
  });

  it("maaş tavanı kabul anında iki taraf için denetlenir", async () => {
    const b = await board(cookieB, B.id, C.id);
    const pair = closestPair(b);
    const res = await propose(cookieB, B.id, {
      receiverClubId: C.id,
      offeredPlayerIds: [pair.mine],
      requestedPlayerIds: [pair.theirs],
    });
    expect(res.statusCode).toBe(200);
    const trade = TradeSchema.parse(res.json());
    const [c] = await db
      .select({ salary: players.salary })
      .from(players)
      .where(eq(players.id, pair.mine));
    const [d] = await db
      .select({ salary: players.salary })
      .from(players)
      .where(eq(players.id, pair.theirs));
    // Maaşı artacak tarafın tavanını mevcut toplamına indir.
    const gainer = c!.salary > d!.salary ? C.id : B.id;
    const total = (
      await db.select({ s: players.salary }).from(players).where(eq(players.clubId, gainer))
    ).reduce((s, r) => s + r.s, 0);
    // Tavan = ortak gelir × kat; katı toplamı tam karşılayacak kadar küçült.
    const share = 6_000_000;
    await setSetting("economy.leagueSharePerClub", share);
    await setSetting("economy.wageCapMultiple", total / share);
    const accept = await act(cookieC, C.id, trade.id, "accept");
    if (c!.salary === d!.salary) {
      expect(accept.statusCode).toBe(200);
    } else {
      expect(accept.statusCode).toBe(409);
      expect(errorOf(accept)).toMatchObject({
        code: "wage_cap_exceeded",
        details: { clubId: gainer },
      });
      // Ret: teklif kapanır.
      const rejected = TradeSchema.parse((await act(cookieC, C.id, trade.id, "reject")).json());
      expect(rejected.status).toBe("rejected");
    }
    await dropSetting("economy.leagueSharePerClub");
    await dropSetting("economy.wageCapMultiple");
  });

  it("geri çekme; süre dolunca ve dönem kapanınca teklif düşer", async () => {
    const b = await board(cookieB, B.id, C.id);
    const pair = closestPair(b);
    const body = {
      receiverClubId: C.id,
      offeredPlayerIds: [pair.mine],
      requestedPlayerIds: [pair.theirs],
    };
    const t1 = TradeSchema.parse((await propose(cookieB, B.id, body)).json());
    const withdrawn = TradeSchema.parse((await act(cookieB, B.id, t1.id, "withdraw")).json());
    expect(withdrawn.status).toBe("withdrawn");
    expect(errorOf(await act(cookieC, C.id, t1.id, "accept")).code).toBe("not_pending");

    // Süre: 24 saat sonra okunurken `expired`, kabul edilemez.
    const t2 = TradeSchema.parse((await propose(cookieB, B.id, body)).json());
    clock += 24 * HOUR;
    expect((await list(cookieC, C.id)).trades.find((t) => t.id === t2.id)!.status).toBe("expired");
    expect(errorOf(await act(cookieC, C.id, t2.id, "accept")).code).toBe("not_pending");

    // Dönem: admin erken kapatınca bekleyen teklif düşer, yenisi gönderilemez.
    const t3 = TradeSchema.parse((await propose(cookieB, B.id, body)).json());
    const close = await call("POST", "/admin/auction/close", adminCookie, {
      reason: "Takas testi: dönem erken kapanıyor",
    });
    expect(close.statusCode).toBe(200);
    const listed = await list(cookieC, C.id);
    expect(listed.window.open).toBe(false);
    expect(listed.trades.find((t) => t.id === t3.id)!.status).toBe("expired");
    expect(errorOf(await act(cookieC, C.id, t3.id, "accept")).code).toBe("window_closed");
    expect(errorOf(await propose(cookieB, B.id, body)).code).toBe("window_closed");
    // Ödeyen yok: süresi dolan teklifler bütçeye dokunmaz.
    const txs = await db
      .select()
      .from(budgetTransactions)
      .where(and(eq(budgetTransactions.clubId, B.id), eq(budgetTransactions.kind, "transferSale")));
    expect(txs).toEqual([]);
  });
});

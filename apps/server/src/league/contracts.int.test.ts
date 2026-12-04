import { autoPickTactic } from "@kagz/engine";
import {
  AuctionStateSchema,
  ClubFinanceDetailSchema,
  ListPlayerResponseSchema,
  ReleasePlayerResponseSchema,
  RenewContractResponseSchema,
  TacticSchema,
} from "@kagz/shared";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  auctionLots,
  auctions,
  auditLog,
  budgetTransactions,
  clubs,
  fixtures,
  players,
  settings,
  tactics,
} from "../db/schema";
import { basePrice, contractSeasons, seasonSalary } from "../domain/pricing";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { pricingRules, runDueAuctions, settleAuctions } from "./auction";
import { runSeasonEnd } from "./season-end";
import { startSeason } from "./service";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const inDays = (d: number) => new Date(Date.now() + d * DAY).toISOString().slice(0, 10);

describe.runIf(HAS_TEST_DB)("oyuncu satma, serbest bırakma ve sözleşme (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let cookieA: string;
  let cookieB: string;
  let botId: string;
  let clock = Date.now();
  let summer: typeof auctions.$inferSelect;
  let winter: typeof auctions.$inferSelect;
  /** A'nın satılacak oyuncusu (ilk 11'de), geri alınacak oyuncusu ve serbest bırakılacak oyuncusu. */
  let sold: string;
  let withdrawn: string;
  let released: string;
  /** B'nin havuza koyup teklif almayan oyuncusu. */
  let unwanted: string;
  let soldPrice: number;

  const call = (
    method: "GET" | "POST" | "DELETE",
    url: string,
    cookie?: string,
    payload?: unknown,
  ) =>
    app.inject({
      method,
      url,
      headers: cookie ? { cookie } : {},
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });
  const list = (cookie: string | undefined, clubId: string, playerId: string) =>
    call("POST", `/api/clubs/${clubId}/players/${playerId}/listing`, cookie);
  const unlist = (cookie: string, clubId: string, playerId: string) =>
    call("DELETE", `/api/clubs/${clubId}/players/${playerId}/listing`, cookie);
  const release = (cookie: string, clubId: string, playerId: string) =>
    call("POST", `/api/clubs/${clubId}/players/${playerId}/release`, cookie);
  const renew = (cookie: string, clubId: string, playerId: string) =>
    call("POST", `/api/clubs/${clubId}/players/${playerId}/renewal`, cookie);
  const code = (res: { json: () => unknown }) =>
    (res.json() as { error: { code: string } }).error.code;
  const state = async (cookie: string) =>
    AuctionStateSchema.parse((await call("GET", "/api/auction", cookie)).json());
  const detail = async (cookie: string, clubId: string) =>
    ClubFinanceDetailSchema.parse(
      (await call("GET", `/api/clubs/${clubId}/finance`, cookie)).json(),
    );
  const row = async (id: string) => (await db.select().from(players).where(eq(players.id, id)))[0]!;
  const budgetOf = async (clubId: string) =>
    (await db.select({ budget: clubs.budget }).from(clubs).where(eq(clubs.id, clubId)))[0]!.budget;
  const firstTeam = (clubId: string) =>
    db
      .select()
      .from(players)
      .where(and(eq(players.clubId, clubId), eq(players.squad, "first")));

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
    await db.insert(settings).values([
      { key: "league.teams", value: 4 },
      { key: "bigMoments.baseChance", value: 0 },
      // Havuz küçük: her dalgada her mevkiden 1 (dönemde 72).
      { key: "auction.poolPerPosition", value: { summer: 1, winter: 1 } },
    ]);
    app = await buildApp({ db, config: testConfig, now: () => new Date(clock) });
    cookieA = await login(app, A.email);
    cookieB = await login(app, B.email);
    await startSeason(db, { startsOn: inDays(10), actor: null });
    summer = (await db.select().from(auctions).where(eq(auctions.kind, "summer")))[0]!;
    winter = (await db.select().from(auctions).where(eq(auctions.kind, "winter")))[0]!;
    botId = (await db.select().from(clubs).where(eq(clubs.isBot, true)))[0]!.id;
    // Sözleşmeler belirli olsun: herkes 3 sezonluk; testler gerekeni kendisi kısaltır.
    await db.update(players).set({ contractUntilSeason: 3 });

    // A'nın kayıtlı taktiği var: satılan oyuncu ilk 11'den çıkmalı.
    const squad = await firstTeam(A.id);
    const tactic = autoPickTactic(
      squad.map((p) => ({ id: p.id, position: p.position, currentAbility: p.currentAbility })),
    );
    await db.insert(tactics).values({ clubId: A.id, tactic });
    const lineup = new Set(tactic.lineup.map((s) => s.playerId));
    sold = squad.find((p) => lineup.has(p.id) && p.position !== "GK")!.id;
    [withdrawn, released] = squad.filter((p) => !lineup.has(p.id)).map((p) => p.id) as [
      string,
      string,
    ];
    unwanted = (await firstTeam(B.id))[5]!.id;
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("dönem açılmadan: kulüp oyuncusunu havuza koyar; yalnızca kendisi görür, geri alabilir", async () => {
    expect((await list(undefined, A.id, sold)).statusCode).toBe(401);
    expect((await list(cookieB, A.id, sold)).statusCode).toBe(403);
    expect((await list(cookieA, A.id, unwanted)).statusCode).toBe(404);

    const res = await list(cookieA, A.id, sold);
    expect(res.statusCode).toBe(200);
    const { lot } = ListPlayerResponseSchema.parse(res.json());
    const player = await row(sold);
    const rules = await pricingRules(db);
    expect(lot).toMatchObject({
      sellerClubId: A.id,
      basePrice: basePrice(player.currentAbility, player.age, rules),
      salary: seasonSalary(player.currentAbility, player.age, rules),
      contractSeasons: contractSeasons(player.age, rules),
      status: "open",
      highestBid: null,
      leading: false,
    });
    expect(lot.player.id).toBe(sold);
    // Oyuncu satılana kadar kulübünde kalır.
    expect(player.clubId).toBe(A.id);
    expect(code(await list(cookieA, A.id, sold))).toBe("already_listed");

    // Planlanmış dönemde havuz gizlidir: yalnızca koyan kulüp kendi oyuncusunu görür.
    expect((await state(cookieA)).lots.map((l) => l.player.id)).toEqual([sold]);
    expect((await state(cookieB)).lots).toEqual([]);
    expect((await detail(cookieA, A.id)).wages.find((w) => w.playerId === sold)?.listed).toBe(true);

    // A takım 18'in altına düşemez: 20 kişilik kadrodan en çok iki oyuncu konabilir.
    expect((await list(cookieA, A.id, withdrawn)).statusCode).toBe(200);
    expect(code(await list(cookieA, A.id, released))).toBe("squad_too_small");
    // Geri alma.
    expect((await unlist(cookieA, A.id, withdrawn)).json()).toEqual({ ok: true });
    expect(code(await unlist(cookieA, A.id, withdrawn))).toBe("not_listed");
    expect(await db.select().from(auctionLots)).toHaveLength(1);
  });

  it("dönem açılınca: kulübün koyduğu oyuncu havuzda; artık geri alınamaz, sahibi teklif veremez", async () => {
    const opened = await runDueAuctions(db, summer.startsAt);
    expect(opened).toEqual([{ season: 1, kind: "summer", lots: 73 }]);
    const [audit] = await db.select().from(auditLog).where(eq(auditLog.action, "auction.open"));
    expect(audit!.after).toMatchObject({ lots: 73, listed: 1 });

    clock = summer.startsAt.getTime() + HOUR;
    const seen = await state(cookieB);
    // İlk dalga: ligin 12 oyuncusu (her mevkiden 1) + dönem açılmadan konan oyuncu.
    expect(seen.lots).toHaveLength(13);
    const lot = seen.lots.find((l) => l.player.id === sold)!;
    expect(lot.endsAt).toBe(new Date(summer.startsAt.getTime() + 12 * HOUR).toISOString());
    expect(lot.sellerClubId).toBe(A.id);
    expect(code(await unlist(cookieA, A.id, sold))).toBe("listing_started");
    const own = await call("POST", `/api/auction/lots/${lot.id}/bids`, cookieA, {
      amount: lot.basePrice,
    });
    expect(code(own)).toBe("own_player");
    // Havuza konmuş oyuncu serbest bırakılamaz.
    expect(code(await release(cookieA, A.id, sold))).toBe("player_listed");

    soldPrice = lot.basePrice + 40_000;
    const bid = await call("POST", `/api/auction/lots/${lot.id}/bids`, cookieB, {
      amount: soldPrice,
    });
    expect(bid.statusCode).toBe(200);
  });

  it("dönem açıkken konan oyuncu sıradaki dalgaya girer; son dalga açılınca oyuncu konamaz", async () => {
    // 59. saat: son dalga (60. saat) henüz açılmadı.
    clock = summer.startsAt.getTime() + 59 * HOUR;
    const listed = await list(cookieB, B.id, unwanted);
    expect(listed.statusCode).toBe(200);
    expect(listed.json().lot.endsAt).toBe(summer.endsAt.toISOString());
    // Dalgası açılana kadar yalnızca koyan kulüp görür.
    expect((await state(cookieB)).lots.some((l) => l.player.id === unwanted)).toBe(true);
    expect((await state(cookieA)).lots.some((l) => l.player.id === unwanted)).toBe(false);
    clock = summer.startsAt.getTime() + 60 * HOUR;
    expect((await state(cookieA)).lots.some((l) => l.player.id === unwanted)).toBe(true);
    const late = await list(cookieB, B.id, (await firstTeam(B.id))[6]!.id);
    expect(late.statusCode).toBe(409);
    expect(code(late)).toBe("listing_closed");
  });

  it("satış: alan öder, satan bedelin %85'ini alır; teklif almayan oyuncu kulübünde kalır", async () => {
    const before = { a: await budgetOf(A.id), b: await budgetOf(B.id) };
    clock = summer.endsAt.getTime() + MINUTE;
    const closed = await settleAuctions(db, new Date(clock));
    expect(closed).toEqual([{ season: 1, kind: "summer", sold: 1, unsold: 73 }]);

    const moved = await row(sold);
    expect(moved).toMatchObject({ clubId: B.id, squad: "first" });
    expect(moved.contractUntilSeason).toBe(contractSeasons(moved.age, await pricingRules(db)));
    expect(await budgetOf(B.id)).toBe(before.b - soldPrice);
    expect(await budgetOf(A.id)).toBe(before.a + Math.round(soldPrice * 0.85));
    const [sale] = await db
      .select()
      .from(budgetTransactions)
      .where(and(eq(budgetTransactions.clubId, A.id), eq(budgetTransactions.kind, "transferSale")));
    expect(sale).toMatchObject({ amount: Math.round(soldPrice * 0.85), season: 1 });
    expect(sale!.description).toContain(moved.lastName);

    // Satanın kayıtlı taktiğinde oyuncu artık yok; dizilim tamamlanmış.
    const [saved] = await db.select().from(tactics).where(eq(tactics.clubId, A.id));
    const ids = TacticSchema.parse(saved!.tactic).lineup.map((s) => s.playerId);
    expect(ids).not.toContain(sold);
    expect(new Set(ids).size).toBe(11);
    expect(await firstTeam(A.id)).toHaveLength(19);
    expect(await firstTeam(B.id)).toHaveLength(21);

    // B'nin koyduğu oyuncu teklif almadı: kulübünde kalır (silinmez).
    expect(await row(unwanted)).toMatchObject({ clubId: B.id, retiredSeason: null });
    // Ligin ürettiği ve teklif almayan oyuncular silindi.
    expect(await db.select().from(players).where(isNull(players.clubId))).toEqual([]);
    expect((await detail(cookieB, B.id)).wages.find((w) => w.playerId === unwanted)?.listed).toBe(
      undefined,
    );
  });

  it("serbest bırakma: kalan sözleşmenin yarısı tazminat; oyuncu serbest kalır", async () => {
    const player = await row(released);
    const before = await budgetOf(A.id);
    const cost = Math.round((player.salary * 3 * 0.5) / 1000) * 1000;
    expect((await detail(cookieA, A.id)).wages.find((w) => w.playerId === released)).toMatchObject({
      contractSeasonsLeft: 3,
      releaseCost: cost,
    });
    expect((await release(cookieB, A.id, released)).statusCode).toBe(403);
    expect((await release(cookieA, A.id, unwanted)).statusCode).toBe(404);

    // Bütçe yetmiyorsa bırakılamaz.
    await db
      .update(clubs)
      .set({ budget: cost - 1 })
      .where(eq(clubs.id, A.id));
    expect(code(await release(cookieA, A.id, released))).toBe("insufficient_funds");
    await db.update(clubs).set({ budget: before }).where(eq(clubs.id, A.id));

    const res = await release(cookieA, A.id, released);
    expect(res.statusCode).toBe(200);
    const out = ReleasePlayerResponseSchema.parse(res.json());
    expect(out).toMatchObject({
      compensation: cost,
      summary: { clubId: A.id, budget: before - cost },
    });
    expect(await row(released)).toMatchObject({
      clubId: null,
      shirtNumber: null,
      salary: 0,
      contractUntilSeason: null,
      retiredSeason: null,
    });
    const [tx] = await db
      .select()
      .from(budgetTransactions)
      .where(eq(budgetTransactions.kind, "releaseCompensation"));
    expect(tx).toMatchObject({ clubId: A.id, amount: -cost, reference: released });
    // A takım 18 kişi kaldı: bir oyuncu daha bırakılamaz.
    expect(await firstTeam(A.id)).toHaveLength(18);
    expect(code(await release(cookieA, A.id, withdrawn))).toBe("squad_too_small");
  });

  it("serbest oyuncu sıradaki dönemin havuzuna düşer; teklif almazsa ligden ayrılır", async () => {
    expect(await runDueAuctions(db, winter.startsAt)).toEqual([
      { season: 1, kind: "winter", lots: 73 },
    ]);
    const [lot] = await db.select().from(auctionLots).where(eq(auctionLots.playerId, released));
    expect(lot).toMatchObject({ origin: "free", sellerClubId: null, auctionId: winter.id });
    const [audit] = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "auction.open"))
      .orderBy(sql`${auditLog.id} desc`)
      .limit(1);
    expect(audit!.after).toMatchObject({ lots: 73, freeAgents: 1 });

    await settleAuctions(db, new Date(winter.endsAt.getTime() + MINUTE));
    // Kaydı geçmiş için durur; ligden ayrıldığı sezon yazılır.
    expect(await row(released)).toMatchObject({ clubId: null, retiredSeason: 1 });
    expect(
      await db.select().from(auctionLots).where(eq(auctionLots.auctionId, winter.id)),
    ).toHaveLength(1);
  });

  it("sözleşme yenileme: yalnızca son sezonunda; maaş güncellenir, süre uzar; tavan aşılamaz", async () => {
    const squad = await firstTeam(A.id);
    const [ending, long] = [squad[0]!, squad[1]!];
    await db
      .update(players)
      .set({ contractUntilSeason: 1, age: 31, salary: 10_000 })
      .where(eq(players.id, ending.id));
    clock = winter.endsAt.getTime() + HOUR;
    const rules = await pricingRules(db);
    const offer = {
      salary: seasonSalary(ending.currentAbility, 31, rules),
      seasons: contractSeasons(31, rules),
    };
    const wages = (await detail(cookieA, A.id)).wages;
    expect(wages.find((w) => w.playerId === ending.id)).toMatchObject({
      contractSeasonsLeft: 1,
      renewal: offer,
    });
    expect(wages.find((w) => w.playerId === long.id)?.renewal).toBeUndefined();

    expect((await renew(cookieB, A.id, ending.id)).statusCode).toBe(403);
    expect(code(await renew(cookieA, A.id, long.id))).toBe("not_renewable");
    await db.insert(settings).values({ key: "economy.wageCapMultiple", value: 0.01 });
    expect(code(await renew(cookieA, A.id, ending.id))).toBe("wage_cap_exceeded");
    await db.delete(settings).where(eq(settings.key, "economy.wageCapMultiple"));

    const res = await renew(cookieA, A.id, ending.id);
    expect(res.statusCode).toBe(200);
    const out = RenewContractResponseSchema.parse(res.json());
    expect(out.wage).toMatchObject({
      playerId: ending.id,
      salary: offer.salary,
      contractSeasonsLeft: 1 + offer.seasons,
    });
    expect(out.wage.renewal).toBeUndefined();
    expect(await row(ending.id)).toMatchObject({
      salary: offer.salary,
      contractUntilSeason: 1 + offer.seasons,
    });
    // İkinci kez yenilenemez (artık son sezonunda değil).
    expect(code(await renew(cookieA, A.id, ending.id))).toBe("not_renewable");
  });

  it("sezon sonu: yenilenmeyen oyuncu serbest kalır, bot kulüp kendiliğinden yeniler", async () => {
    const squad = await firstTeam(A.id);
    const expiring = squad[2]!;
    await db.update(players).set({ contractUntilSeason: 1 }).where(eq(players.id, expiring.id));
    const botSquad = await firstTeam(botId);
    await db.update(players).set({ contractUntilSeason: 1 }).where(eq(players.id, botSquad[0]!.id));
    await db.update(fixtures).set({ status: "played" });

    const summary = await runSeasonEnd(db, 1, new Date(clock));
    expect(summary).toMatchObject({ season: 1, contractsRenewedByBots: 1 });
    expect(summary!.contractsExpired).toEqual([
      `${expiring.firstName} ${expiring.lastName} (Test Kulübü 1)`,
    ]);
    expect(await row(expiring.id)).toMatchObject({
      clubId: null,
      salary: 0,
      contractUntilSeason: null,
      retiredSeason: null,
    });
    const renewed = await row(botSquad[0]!.id);
    expect(renewed.clubId).toBe(botId);
    expect(renewed.contractUntilSeason).toBeGreaterThan(1);
    const [audit] = await db.select().from(auditLog).where(eq(auditLog.action, "season.end"));
    expect(audit!.after).toMatchObject({
      contractsExpired: summary!.contractsExpired,
      contractsRenewedByBots: 1,
    });
    // Sezon bitti: sözleşme artık yenilenemez.
    expect(code(await renew(cookieA, A.id, squad[3]!.id))).toBe("not_renewable");

    // Yeni sezonun yaz döneminde serbest oyuncu havuzdadır; alan olursa kulübüne katılır.
    await startSeason(db, { startsOn: inDays(40), actor: null });
    const [next] = await db
      .select()
      .from(auctions)
      .where(and(eq(auctions.season, 2), eq(auctions.kind, "summer")));
    const opened = await runDueAuctions(db, next!.startsAt);
    expect(opened[0]).toMatchObject({ season: 2, kind: "summer" });
    const [lot] = await db.select().from(auctionLots).where(eq(auctionLots.playerId, expiring.id));
    expect(lot).toMatchObject({ origin: "free", auctionId: next!.id });
    // Serbest oyuncu da dalgalardan birinde çıkar.
    clock = lot!.opensAt.getTime() + HOUR;
    const bid = await call("POST", `/api/auction/lots/${lot!.id}/bids`, cookieB, {
      amount: lot!.basePrice,
    });
    expect(bid.statusCode).toBe(200);
    await settleAuctions(db, new Date(next!.endsAt.getTime() + MINUTE));
    expect(await row(expiring.id)).toMatchObject({ clubId: B.id, retiredSeason: null });
  }, 120_000);
});

import {
  ClubFinanceDetailSchema,
  ClubTradesSchema,
  MatchTacticSchema,
  TradeBoardSchema,
  TradeSchema,
  type Tactic,
  type Trade,
  type TradeBoard,
} from "@kagz/shared";
import { and, asc, eq, inArray, isNull, or } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  auctions,
  auditLog,
  budgetTransactions,
  clubs,
  fixtures,
  inboxMessages,
  matchInputs,
  news,
  playerLoans,
  players,
  playingTimeRequests,
  settings,
  tactics,
} from "../db/schema";
import { seasonSalary } from "../domain/pricing";
import { runMatchday } from "../jobs/matchday";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { pricingRules, runDueAuctions } from "./auction";
import { loanSeason, shiftLoanSeasons } from "./player-loans";
import { runSeasonEnd } from "./season-end";
import { startSeason } from "./service";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const inDays = (d: number) => new Date(Date.now() + d * DAY).toISOString().slice(0, 10);

describe.runIf(HAS_TEST_DB)("kiralık oyuncu (gerçek veritabanı)", () => {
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
  /** A'nın oyuncuları: kiralanabilir iki genç, yaşı büyük, sözleşmesi bu sezon biten. */
  let young: string;
  let young2: string;
  let old: string;
  let ending: string;
  /** B'nin ve C'nin kiralanabilir birer genci. */
  let bYoung: string;
  let cYoung: string;

  const call = (method: "GET" | "POST" | "PUT", url: string, cookie: string, payload?: unknown) =>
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
  const playerRow = async (id: string) =>
    (await db.select().from(players).where(eq(players.id, id)))[0]!;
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
  const inboxTitles = async (clubId: string) => {
    const [club] = await db
      .select({ owner: clubs.ownerUserId })
      .from(clubs)
      .where(eq(clubs.id, clubId));
    return (
      await db
        .select({ title: inboxMessages.title })
        .from(inboxMessages)
        .where(eq(inboxMessages.userId, club!.owner!))
    ).map((m) => m.title);
  };
  const matchTactic = async (cookie: string, clubId: string) => {
    const res = await call("GET", `/clubs/${clubId}/tactic`, cookie);
    expect(res.statusCode).toBe(200);
    return MatchTacticSchema.parse((res.json() as { matchTactic: unknown }).matchTactic);
  };
  const usedIds = (t: Tactic) => [...t.lineup.map((s) => s.playerId), ...t.bench];
  /** İki kulübün karşılaştığı ilk lig maçını en yakın maça çevirir (ötekiler ileride kalır). */
  const makeNext = async (one: string, two: string, at: Date) => {
    const [fixture] = await db
      .select({ id: fixtures.id })
      .from(fixtures)
      .where(
        or(
          and(eq(fixtures.homeClubId, one), eq(fixtures.awayClubId, two)),
          and(eq(fixtures.homeClubId, two), eq(fixtures.awayClubId, one)),
        ),
      )
      .orderBy(asc(fixtures.round))
      .limit(1);
    await db.update(fixtures).set({ scheduledAt: at }).where(eq(fixtures.id, fixture!.id));
    return fixture!.id;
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

    // Sahadaki oyuncular (kaleci değil): yaş ve sözleşme teste göre ayarlanır.
    const outfield = async (club: TestClub) =>
      (
        await db
          .select({ id: players.id, position: players.position })
          .from(players)
          .where(inArray(players.id, club.first))
      )
        .filter((p) => p.position !== "GK")
        .map((p) => p.id)
        .sort((x, y) => club.first.indexOf(x) - club.first.indexOf(y));
    const set = (id: string, age: number, contractUntilSeason: number) =>
      db.update(players).set({ age, contractUntilSeason }).where(eq(players.id, id));
    [young, young2, old, ending] = (await outfield(A)) as [string, string, string, string];
    [bYoung] = (await outfield(B)) as [string];
    [cYoung] = (await outfield(C)) as [string];
    await set(young, 20, 3);
    await set(young2, 22, 3);
    await set(old, 24, 3);
    await set(ending, 20, 1);
    await set(bYoung, 21, 3);
    await set(cYoung, 21, 3);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("transfer dönemi kapalıyken kiralama teklifi gönderilemez", async () => {
    const res = await propose(cookieA, A.id, {
      receiverClubId: B.id,
      kind: "loan",
      offeredPlayerIds: [young],
      requestedPlayerIds: [],
    });
    expect(res.statusCode).toBe(409);
    expect(errorOf(res).code).toBe("window_closed");
    expect(await runDueAuctions(db, new Date(opensAt))).toHaveLength(1);
    clock = opensAt + HOUR;
  });

  it("tahta: kiralama sayıları, kiralanabilir oyuncular ve PAF kadrosu", async () => {
    const b = await board(cookieA, A.id, B.id);
    expect(b.rules.loan).toEqual({ maxAge: 23, maxIn: 2, maxOut: 2 });
    expect(b.own).toMatchObject({ loanedIn: 0, loanedOut: 0 });
    expect(b.partner).toMatchObject({ loanedIn: 0, loanedOut: 0 });
    const own = (id: string) => b.own.players.find((p) => p.player.id === id);
    expect(own(young)).toMatchObject({ loanable: true });
    expect(own(young2)).toMatchObject({ loanable: true });
    // Yaş sınırının üstü ve sözleşmesi bu sezon biten kiralanamaz.
    expect(own(old)).toMatchObject({ loanable: false });
    expect(own(ending)).toMatchObject({ loanable: false });
    // PAF oyuncusu takas listesinde yok, kiralama listesinde var; kendi gencinde kiralayanın
    // ödeyeceği (formül) maaş görünür, karşı kulübünki gizli.
    expect(b.own.players.some((p) => p.player.id === A.paf)).toBe(false);
    const paf = await playerRow(A.paf);
    expect(b.own.youthPlayers!.find((p) => p.player.id === A.paf)).toMatchObject({
      loanable: true,
      listed: false,
      salary: seasonSalary(paf.currentAbility, paf.age, await pricingRules(db)),
    });
    expect(b.partner.youthPlayers!.find((p) => p.player.id === B.paf)).toMatchObject({
      loanable: true,
      salary: null,
    });
    // Sezon başında kurulan PAF kadrosunun tamamı listede (hepsi PAF'ta).
    const youthIds = b.own.youthPlayers!.map((p) => p.player.id);
    const pafRows = await db
      .select({ id: players.id })
      .from(players)
      .where(and(eq(players.clubId, A.id), eq(players.squad, "paf")));
    expect(youthIds.sort()).toEqual(pafRows.map((r) => r.id).sort());
  });

  it("gönderme kuralları: tek yön, bedeli kiralayan öder, yaş, sözleşme, bot", async () => {
    const loan = (body: Record<string, unknown>) =>
      propose(cookieA, A.id, { receiverClubId: B.id, kind: "loan", ...body });
    // Oyuncular tek yönde gider (şema).
    let res = await loan({ offeredPlayerIds: [young], requestedPlayerIds: [bYoung] });
    expect(res.statusCode).toBe(400);
    // Bedeli kiraya veren ödeyemez (şema).
    res = await loan({
      offeredPlayerIds: [young],
      requestedPlayerIds: [],
      money: { amount: 50_000, payer: "proposer" },
    });
    expect(res.statusCode).toBe(400);
    res = await loan({
      offeredPlayerIds: [],
      requestedPlayerIds: [bYoung],
      money: { amount: 50_000, payer: "receiver" },
    });
    expect(res.statusCode).toBe(400);

    res = await loan({ offeredPlayerIds: [old], requestedPlayerIds: [] });
    expect(res.statusCode).toBe(409);
    expect(errorOf(res)).toMatchObject({ code: "loan_too_old", details: { playerId: old } });
    res = await loan({ offeredPlayerIds: [ending], requestedPlayerIds: [] });
    expect(errorOf(res)).toMatchObject({
      code: "loan_contract_ending",
      details: { playerId: ending },
    });
    // Başka kulübün oyuncusu ve bot kulüp.
    res = await loan({ offeredPlayerIds: [cYoung], requestedPlayerIds: [] });
    expect(errorOf(res).code).toBe("player_unavailable");
    res = await propose(cookieA, A.id, {
      receiverClubId: botId,
      kind: "loan",
      offeredPlayerIds: [young],
      requestedPlayerIds: [],
    });
    expect(errorOf(res).code).toBe("invalid_partner");
    // Yaş sınırı ayardan okunur.
    await setSetting("loanPlayer.maxAge", 19);
    res = await loan({ offeredPlayerIds: [young], requestedPlayerIds: [] });
    expect(errorOf(res).code).toBe("loan_too_old");
    await dropSetting("loanPlayer.maxAge");
  });

  let lend: Trade;
  let youngBefore: Awaited<ReturnType<typeof playerRow>>;

  it("kiraya verme teklifi: bedelli, adalet sınırı aranmaz; karşı tarafa mesaj gider", async () => {
    youngBefore = await playerRow(young);
    const res = await propose(cookieA, A.id, {
      receiverClubId: B.id,
      kind: "loan",
      offeredPlayerIds: [young],
      requestedPlayerIds: [],
      money: { amount: 100_000, payer: "receiver" },
    });
    expect(res.statusCode).toBe(200);
    lend = TradeSchema.parse(res.json());
    expect(lend).toMatchObject({
      kind: "loan",
      proposerClubId: A.id,
      receiverClubId: B.id,
      status: "pending",
      money: { amount: 100_000, payer: "receiver" },
      receiverPlayers: [],
      expiresAt: new Date(clock + 24 * HOUR).toISOString(),
    });
    expect(lend.proposerPlayers).toHaveLength(1);
    expect(lend.proposerPlayers[0]).toMatchObject({
      player: { id: young },
      salary: youngBefore.salary,
    });
    expect(await inboxTitles(B.id)).toContain("Test Kulübü 1 kiralama teklif etti");
    // Teklif beklerken oyuncu yerinde; listede `kind` ile gelir.
    expect((await list(cookieB, B.id)).trades[0]).toMatchObject({ id: lend.id, kind: "loan" });
    expect((await playerRow(young)).clubId).toBe(A.id);
  });

  it("kabul: oyuncu kiralayanın A takımına geçer, maaşını kiralayan öder, bedel kesintisiz geçer", async () => {
    const [budgetA, budgetB] = [await budgetOf(A.id), await budgetOf(B.id)];
    const before = await board(cookieB, B.id, A.id);
    // "Süre istiyor" etiketi olan oyuncu kiralanınca etiketi kalkar (dönünce eskisi görünmesin).
    const [anyFixture] = await db.select({ id: fixtures.id }).from(fixtures).limit(1);
    await db
      .insert(playingTimeRequests)
      .values({ playerId: young, clubId: A.id, fixtureId: anyFixture!.id, since: new Date(clock) });
    expect((await act(cookieA, A.id, lend.id, "accept")).statusCode).toBe(403);
    const res = await act(cookieB, B.id, lend.id, "accept");
    expect(res.statusCode).toBe(200);
    expect(TradeSchema.parse(res.json())).toMatchObject({ kind: "loan", status: "accepted" });

    const row = await playerRow(young);
    expect(row).toMatchObject({
      clubId: B.id,
      squad: "first",
      loanFromClubId: A.id,
      loanUntilSeason: 1,
      salary: youngBefore.salary,
      contractUntilSeason: youngBefore.contractUntilSeason,
    });
    const numbers = (
      await db.select({ n: players.shirtNumber }).from(players).where(eq(players.clubId, B.id))
    ).map((r) => r.n);
    expect(row.shirtNumber).not.toBeNull();
    expect(numbers.filter((n) => n === row.shirtNumber)).toHaveLength(1);
    expect(
      await db.select().from(playerLoans).where(eq(playerLoans.playerId, young)),
    ).toMatchObject([
      {
        ownerClubId: A.id,
        borrowerClubId: B.id,
        season: 1,
        fromSquad: "first",
        ownerSalary: youngBefore.salary,
        ownerContractUntilSeason: youngBefore.contractUntilSeason,
        tradeId: lend.id,
        returnedAt: null,
      },
    ]);

    expect(
      await db.select().from(playingTimeRequests).where(eq(playingTimeRequests.playerId, young)),
    ).toHaveLength(0);

    // Bedel: kiralayan öder, sahibi alır (kesinti yok).
    expect(await budgetOf(A.id)).toBe(budgetA + 100_000);
    expect(await budgetOf(B.id)).toBe(budgetB - 100_000);
    const moves = await db
      .select({ clubId: budgetTransactions.clubId, description: budgetTransactions.description })
      .from(budgetTransactions)
      .where(eq(budgetTransactions.reference, lend.id));
    expect(moves.map((m) => m.description).sort()).toEqual([
      "Kiralama: Test Kulübü 1",
      "Kiralama: Test Kulübü 2",
    ]);

    // Kadro ve maaş kiralayana sayılır, sahibinden düşer.
    const after = await board(cookieB, B.id, A.id);
    expect(after.own.squadCount).toBe(before.own.squadCount + 1);
    expect(after.own.wageTotal).toBe(before.own.wageTotal + youngBefore.salary);
    expect(after.partner.squadCount).toBe(before.partner.squadCount - 1);
    expect(after.partner.wageTotal).toBe(before.partner.wageTotal - youngBefore.salary);
    expect(after.own).toMatchObject({ loanedIn: 1, loanedOut: 0 });
    expect(after.partner).toMatchObject({ loanedIn: 0, loanedOut: 1 });
    expect(after.own.players.find((p) => p.player.id === young)).toMatchObject({
      loanable: false,
      player: { clubId: B.id, loan: { fromClubId: A.id, untilSeason: 1 } },
    });

    // Herkese açık: kulüp kadrosunda kiralık işareti, haber akışında kiralama.
    const squad = (await call("GET", `/clubs/${B.id}`, cookieC)).json() as {
      players: { id: string; loan?: { fromClubId: string; untilSeason: number } }[];
    };
    expect(squad.players.find((p) => p.id === young)?.loan).toEqual({
      fromClubId: A.id,
      untilSeason: 1,
    });
    const [item] = await db
      .select()
      .from(news)
      .where(eq(news.title, "Kiralık: Test Kulübü 1 – Test Kulübü 2"));
    expect(item).toMatchObject({ kind: "headline", playerIds: [young] });
    expect(item!.body).toContain("Sezon sonuna kadar kiralık.");
    expect(item!.body).toContain("Kiralama bedeli");

    // İki kulüp de süren kiralamayı görür; mesaj kutularına düşer.
    for (const [cookie, club] of [
      [cookieA, A],
      [cookieB, B],
    ] as const) {
      expect((await list(cookie, club.id)).loans).toMatchObject([
        { player: { id: young }, ownerClubId: A.id, borrowerClubId: B.id, untilSeason: 1 },
      ]);
    }
    expect((await list(cookieC, C.id)).loans).toEqual([]);
    expect(await inboxTitles(A.id)).toEqual(
      expect.arrayContaining([
        "Test Kulübü 2 kiralama teklifini kabul etti",
        "Kiralama tamam: Test Kulübü 2",
      ]),
    );
    expect(await inboxTitles(B.id)).toContain("Kiralama tamam: Test Kulübü 1");
  });

  it("PAF oyuncusu kiralama (isteyen taraf gönderir): formül maaşıyla kiralayanın A takımına", async () => {
    const paf = await playerRow(A.paf);
    const salary = seasonSalary(paf.currentAbility, paf.age, await pricingRules(db));
    expect(paf).toMatchObject({ squad: "paf", salary: 0, contractUntilSeason: null });
    const res = await propose(cookieB, B.id, {
      receiverClubId: A.id,
      kind: "loan",
      offeredPlayerIds: [],
      requestedPlayerIds: [A.paf],
    });
    expect(res.statusCode).toBe(200);
    const offer = TradeSchema.parse(res.json());
    expect(offer).toMatchObject({ kind: "loan", money: null, proposerPlayers: [] });
    // Teklifte kiralayanın ödeyeceği maaş görünür.
    expect(offer.receiverPlayers[0]).toMatchObject({ player: { id: A.paf }, salary });

    const wagesBefore = (await board(cookieB, B.id, A.id)).own.wageTotal;
    expect((await act(cookieA, A.id, offer.id, "accept")).statusCode).toBe(200);
    const row = await playerRow(A.paf);
    expect(row).toMatchObject({
      clubId: B.id,
      squad: "first",
      loanFromClubId: A.id,
      loanUntilSeason: 1,
      salary,
      contractUntilSeason: null,
    });
    expect(row.shirtNumber).not.toBeNull();
    expect(
      await db.select().from(playerLoans).where(eq(playerLoans.playerId, A.paf)),
    ).toMatchObject([{ fromSquad: "paf", ownerSalary: 0, ownerContractUntilSeason: null }]);
    const after = await board(cookieB, B.id, A.id);
    expect(after.own.wageTotal).toBe(wagesBefore + salary);
    expect(after.own).toMatchObject({ loanedIn: 2 });
    expect(after.partner).toMatchObject({ loanedOut: 2 });
    // Kiraya giden genç sahibinin PAF listesinden çıkar, kiralayanın A takımında görünür.
    expect(after.partner.youthPlayers!.some((p) => p.player.id === A.paf)).toBe(false);
    expect(after.own.players.find((p) => p.player.id === A.paf)).toMatchObject({
      loanable: false,
    });
  });

  it("kiralama sınırı: en çok 2 kiralar, en çok 2 kiraya verir (ayardan)", async () => {
    // B üçüncü oyuncuyu kiralayamaz.
    let res = await propose(cookieB, B.id, {
      receiverClubId: C.id,
      kind: "loan",
      offeredPlayerIds: [],
      requestedPlayerIds: [cYoung],
    });
    expect(res.statusCode).toBe(409);
    expect(errorOf(res)).toMatchObject({
      code: "loan_limit",
      details: { clubId: B.id, side: "in" },
    });
    // A üçüncü oyuncuyu kiraya veremez (isteyen C olsa da).
    res = await propose(cookieC, C.id, {
      receiverClubId: A.id,
      kind: "loan",
      offeredPlayerIds: [],
      requestedPlayerIds: [young2],
    });
    expect(errorOf(res)).toMatchObject({
      code: "loan_limit",
      details: { clubId: A.id, side: "out" },
    });
    // Sınır yükselince teklif gider; kabulde sınır yeniden denetlenir.
    await setSetting("loanPlayer.maxOut", 3);
    res = await propose(cookieC, C.id, {
      receiverClubId: A.id,
      kind: "loan",
      offeredPlayerIds: [],
      requestedPlayerIds: [young2],
    });
    expect(res.statusCode).toBe(200);
    const offer = TradeSchema.parse(res.json());
    await dropSetting("loanPlayer.maxOut");
    res = await act(cookieA, A.id, offer.id, "accept");
    expect(errorOf(res)).toMatchObject({ code: "loan_limit", details: { side: "out" } });
    expect((await act(cookieC, C.id, offer.id, "withdraw")).statusCode).toBe(200);
    expect(await inboxTitles(A.id)).toContain("Test Kulübü 3 kiralama teklifini geri çekti");
    expect((await playerRow(young2)).clubId).toBe(A.id);
  });

  it("kısıtlar: kiralık oyuncu satılamaz, bırakılamaz, yenilenemez, havuza, PAF'a ve teklife konamaz", async () => {
    const post = (path: string, body?: unknown) =>
      call("POST", `/clubs/${B.id}/players/${young}/${path}`, cookieB, body);
    for (const res of [
      await post("sale"),
      await post("release"),
      await post("renewal"),
      await post("listing"),
      await post("move", { to: "youth" }),
    ]) {
      expect(res.statusCode).toBe(409);
      expect(errorOf(res).code).toBe("player_on_loan");
    }
    // Kiralayan onu takasa koyamaz, yeniden kiraya veremez; isteyen de alamaz.
    for (const body of [
      {
        receiverClubId: C.id,
        offeredPlayerIds: [young],
        requestedPlayerIds: [],
        money: { amount: 1_000_000, payer: "receiver" },
      },
      { receiverClubId: C.id, kind: "loan", offeredPlayerIds: [young], requestedPlayerIds: [] },
    ]) {
      expect(errorOf(await propose(cookieB, B.id, body)).code).toBe("player_on_loan");
    }
    const res = await propose(cookieC, C.id, {
      receiverClubId: B.id,
      offeredPlayerIds: [],
      requestedPlayerIds: [young],
      money: { amount: 5_000_000, payer: "proposer" },
    });
    expect(errorOf(res).code).toBe("player_on_loan");
    // Sahibi de (oyuncu kulübünde değilken) teklife koyamaz.
    expect(
      errorOf(
        await propose(cookieA, A.id, {
          receiverClubId: C.id,
          kind: "loan",
          offeredPlayerIds: [young],
          requestedPlayerIds: [],
        }),
      ).code,
    ).toBe("player_unavailable");
    expect((await playerRow(young)).clubId).toBe(B.id);

    // Finans: maaş kiralayanın listesinde, `onLoan` ile; yenileme, tazminat ve satış fiyatı yok.
    const finance = ClubFinanceDetailSchema.parse(
      (await call("GET", `/clubs/${B.id}/finance`, cookieB)).json(),
    );
    const wage = finance.wages.find((w) => w.playerId === young)!;
    expect(wage).toMatchObject({ salary: youngBefore.salary, onLoan: true });
    expect(wage).not.toHaveProperty("renewal");
    expect(wage).not.toHaveProperty("releaseCost");
    expect(wage).not.toHaveProperty("quickSalePrice");
    const ownerFinance = ClubFinanceDetailSchema.parse(
      (await call("GET", `/clubs/${A.id}/finance`, cookieA)).json(),
    );
    expect(ownerFinance.wages.some((w) => w.playerId === young)).toBe(false);
  });

  it("kendi kulübüne karşı oynayamaz: sıradaki maç sahibiyleyse taktik onarılır", async () => {
    const loaned = [young, A.paf];
    // Sıradaki maç A – B.
    await makeNext(A.id, B.id, new Date(clock + 2 * DAY));
    const auto = await matchTactic(cookieB, B.id);
    expect(auto.source).toBe("auto");
    expect(usedIds(auto.tactic)).not.toEqual(expect.arrayContaining([young]));
    expect(usedIds(auto.tactic)).not.toContain(A.paf);

    // Menajer ikisini de ilk 11'e yazar (kaleci olmayan iki yuvaya).
    const positions = new Map(
      (
        await db
          .select({ id: players.id, position: players.position })
          .from(players)
          .where(eq(players.clubId, B.id))
      ).map((p) => [p.id, p.position]),
    );
    const slots = auto.tactic.lineup.filter((s) => positions.get(s.playerId) !== "GK").slice(0, 2);
    const saved: Tactic = {
      formation: auto.tactic.formation,
      lineup: auto.tactic.lineup.map((s) => {
        const i = slots.indexOf(s);
        return i === -1 ? s : { ...s, playerId: loaned[i]! };
      }),
      bench: auto.tactic.bench,
      instructions: auto.tactic.instructions,
    };
    expect((await call("PUT", `/clubs/${B.id}/tactic`, cookieB, saved)).statusCode).toBe(200);
    const vsOwner = await matchTactic(cookieB, B.id);
    expect(vsOwner.source).toBe("saved");
    expect(usedIds(vsOwner.tactic)).not.toContain(young);
    expect(usedIds(vsOwner.tactic)).not.toContain(A.paf);
    // Sahibi rakibin diziliminde kendi oyuncusunu görmez.
    const opponent = (await call("GET", `/clubs/${A.id}/next-opponent`, cookieA)).json() as {
      opponentClubId: string;
      lineup: { starters: { playerId: string }[] } | null;
    };
    expect(opponent.opponentClubId).toBe(B.id);
    expect(opponent.lineup!.starters.map((s) => s.playerId)).not.toContain(young);

    // Sıradaki maç başka kulüpleyse ikisi de oynar.
    await makeNext(A.id, B.id, new Date(clock + 200 * DAY));
    await makeNext(B.id, C.id, new Date(clock + 2 * DAY));
    const vsOther = await matchTactic(cookieB, B.id);
    expect(vsOther.tactic.lineup.map((s) => s.playerId)).toEqual(
      expect.arrayContaining([young, A.paf]),
    );
  });

  it("maç günü: sahibine karşı maçın dondurulan kadrosunda kiralık oyuncu yok", async () => {
    await makeNext(B.id, C.id, new Date(clock + 200 * DAY));
    const fixtureId = await makeNext(A.id, B.id, new Date(clock + 10 * 60_000));
    const summary = await runMatchday(db, { now: new Date(clock) });
    expect(summary.locked).toEqual([fixtureId]);
    const [row] = await db.select().from(matchInputs).where(eq(matchInputs.fixtureId, fixtureId));
    const side = row!.input.home.meta?.id === B.id ? row!.input.home : row!.input.away;
    expect(side.meta?.id).toBe(B.id);
    const ids = side.players.map((p) => p.id);
    expect(ids.length).toBeGreaterThanOrEqual(11);
    expect(ids).not.toContain(young);
    expect(ids).not.toContain(A.paf);
    expect([...side.tactic.lineup.map((s) => s.playerId), ...side.tactic.bench]).not.toContain(
      young,
    );
  });

  it("admin oyuncuyu başka kulübe taşırsa kiralaması kapanır (işlem kaydıyla)", async () => {
    // B kendi gencini C'ye kiraya verir.
    const res = await propose(cookieB, B.id, {
      receiverClubId: C.id,
      kind: "loan",
      offeredPlayerIds: [bYoung],
      requestedPlayerIds: [],
    });
    expect(res.statusCode).toBe(200);
    const offer = TradeSchema.parse(res.json());
    expect((await act(cookieC, C.id, offer.id, "accept")).statusCode).toBe(200);
    expect(await playerRow(bYoung)).toMatchObject({ clubId: C.id, loanFromClubId: B.id });

    const moved = await call("PUT", `/admin/players/${bYoung}`, adminCookie, {
      changes: { clubId: A.id, shirtNumber: 77 },
      reason: "Kiralama düzeltmesi: oyuncu yanlış kulübe gitmiş",
    });
    expect(moved.statusCode).toBe(200);
    expect(moved.json()).not.toHaveProperty("loan");
    expect(await playerRow(bYoung)).toMatchObject({
      clubId: A.id,
      loanFromClubId: null,
      loanUntilSeason: null,
    });
    const [loan] = await db.select().from(playerLoans).where(eq(playerLoans.playerId, bYoung));
    expect(loan!.returnedAt).not.toBeNull();
    const audits = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, "player.update"), eq(auditLog.target, bYoung)));
    expect(audits.at(-1)).toMatchObject({
      before: { club: "Test Kulübü 3", loanFrom: "Test Kulübü 2" },
      after: { club: "Test Kulübü 1", loanFrom: null },
    });
    expect((await list(cookieB, B.id)).loans!.map((l) => l.player.id)).not.toContain(bYoung);
  });

  it("sezon sonu: kiralık oyuncular yaşlanmadan önce kulübüne, kadrosuna ve sözleşmesine döner", async () => {
    await db.update(fixtures).set({ status: "played" });
    const summary = await runSeasonEnd(db, 1, new Date(clock));
    expect(summary!.loansReturned).toHaveLength(2);
    expect(summary!.loansReturned).toEqual(
      expect.arrayContaining([expect.stringContaining("(Test Kulübü 2 → Test Kulübü 1)")]),
    );

    // A takım oyuncusu: kendi maaşı ve sözleşmesiyle A takıma; yaşı sahibinde artar.
    const back = await playerRow(young);
    expect(back).toMatchObject({
      clubId: A.id,
      squad: "first",
      loanFromClubId: null,
      loanUntilSeason: null,
      salary: youngBefore.salary,
      contractUntilSeason: youngBefore.contractUntilSeason,
      age: 21,
    });
    const numbers = (
      await db.select({ n: players.shirtNumber }).from(players).where(eq(players.clubId, A.id))
    ).map((r) => r.n);
    expect(back.shirtNumber).not.toBeNull();
    expect(numbers.filter((n) => n === back.shirtNumber)).toHaveLength(1);
    // PAF oyuncusu: sözleşmesiz ve maaşsız olarak PAF'a.
    expect(await playerRow(A.paf)).toMatchObject({
      clubId: A.id,
      squad: "paf",
      loanFromClubId: null,
      salary: 0,
      contractUntilSeason: null,
      shirtNumber: null,
    });
    // Admin'in taşıdığı oyuncu dönmez.
    expect((await playerRow(bYoung)).clubId).toBe(A.id);
    expect(await db.select().from(playerLoans).where(isNull(playerLoans.returnedAt))).toEqual([]);

    // Kiralayanın kayıtlı taktiğinden çıkarlar.
    const [saved] = await db.select().from(tactics).where(eq(tactics.clubId, B.id));
    if (saved) {
      expect(usedIds(saved.tactic)).not.toContain(young);
      expect(usedIds(saved.tactic)).not.toContain(A.paf);
    }
    expect(
      (await inboxTitles(A.id)).filter((t) => t.startsWith("Kiralık oyuncun döndü")),
    ).toHaveLength(2);
    expect(
      (await inboxTitles(B.id)).filter((t) => t.startsWith("Kiralık oyuncu kulübüne döndü")),
    ).toHaveLength(2);
    const [audit] = await db.select().from(auditLog).where(eq(auditLog.action, "season.end"));
    expect((audit!.after as { loansReturned: string[] }).loansReturned).toHaveLength(2);

    // Sezon kapandıktan sonra yapılan kiralama sıradaki sezonun sonuna kadar sürer.
    expect(await loanSeason(db, { season: 1 })).toBe(2);
  });

  it("sezon numarası yeniden kullanılınca süren kiralamanın sezonu ve sözleşmesi kayar", async () => {
    await db.insert(playerLoans).values({
      playerId: C.paf,
      ownerClubId: C.id,
      borrowerClubId: A.id,
      season: 5,
      fromSquad: "paf",
      ownerContractUntilSeason: 7,
    });
    await db
      .update(players)
      .set({ loanFromClubId: C.id, loanUntilSeason: 5 })
      .where(eq(players.id, C.paf));
    await shiftLoanSeasons(db, 3, 5);
    expect(
      await db.select().from(playerLoans).where(eq(playerLoans.playerId, C.paf)),
    ).toMatchObject([{ season: 3, ownerContractUntilSeason: 5 }]);
    expect((await playerRow(C.paf)).loanUntilSeason).toBe(3);
  });
});

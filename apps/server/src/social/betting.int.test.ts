import {
  BettingBoardSchema,
  CouponSchema,
  CouponsSchema,
  WalletSchema,
  type CouponPick,
} from "@kagz/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { hashPassword } from "../auth/password";
import type { Db } from "../db/client";
import { favoriteHistory, fixtures, matchEvents, matches, users } from "../db/schema";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import {
  TEST_PASSWORD,
  addFixture,
  login,
  seedTestLeague,
  testConfig,
  type TestClub,
} from "../test/league";
import { settleBetting } from "./betting";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let B: TestClub;
let C: TestClub;
/** A–B (A'nın kendi maçı), B–C, kapanmış C–A. */
let f1: string;
let f2: string;
let f0: string;
const cookies: Record<"A" | "B" | "guest", string> = { A: "", B: "", guest: "" };
const GUEST = "misafir-iddia@test.local";
const DAY_MIN = 24 * 60;

describe.runIf(HAS_TEST_DB)("iddia ve jeton (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
    const [guest] = await db
      .insert(users)
      .values({
        email: GUEST,
        passwordHash: await hashPassword(TEST_PASSWORD),
        displayName: "Misafir",
        role: "guest",
      })
      .returning({ id: users.id });
    // Misafir başından beri A'yı tutuyor.
    await db.insert(favoriteHistory).values({
      userId: guest!.id,
      clubId: A.id,
      since: new Date(Date.now() - 7 * DAY_MIN * 60_000),
    });
    app = await buildApp({ db, config: testConfig });
    cookies.A = await login(app, A.email);
    cookies.B = await login(app, B.email);
    cookies.guest = await login(app, GUEST);

    f1 = await addFixture(db, A.id, B.id, 2 * DAY_MIN, "scheduled", 1);
    f2 = await addFixture(db, B.id, C.id, 2 * DAY_MIN, "scheduled", 1);
    // Kupon maçtan 1 dakika önce kapanır.
    f0 = await addFixture(db, C.id, A.id, 0.5, "scheduled", 1);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const call = (who: keyof typeof cookies, method: "GET" | "POST", url: string, payload?: object) =>
    app.inject({ method, url: `/api${url}`, headers: { cookie: cookies[who] }, payload });
  const wallet = async (who: keyof typeof cookies) =>
    WalletSchema.parse((await call(who, "GET", "/wallet")).json());
  const coupon = (who: keyof typeof cookies, stake: number, picks: CouponPick[]) =>
    call(who, "POST", "/betting/coupons", { stake, picks });
  const pick = (fixtureId: string, market: string, p: string, banko = true) =>
    ({ fixtureId, market, pick: p, banko }) as CouponPick;
  const codeOf = (res: { json: () => { error: { code: string } } }) => res.json().error.code;

  it("giriş ister; cüzdan 1000 jetonla başlar", async () => {
    expect((await app.inject({ method: "GET", url: "/api/wallet" })).statusCode).toBe(401);
    const w = await wallet("A");
    expect(w.balance).toBe(1000);
    expect(w.transactions.map((t) => t.kind)).toEqual(["start"]);
    // İkinci istek başlangıç jetonunu tekrar yazmaz.
    expect((await wallet("A")).balance).toBe(1000);
  });

  it("bülten: kapanmış maç yok; kendi maçında aleyhine seçim kapalı, misafirde kısıt yok", async () => {
    const board = BettingBoardSchema.parse((await call("A", "GET", "/betting/board")).json());
    expect(board.rules).toMatchObject({ minStake: 10, maxStake: 500, closeMinutes: 1 });
    const ids = board.fixtures.map((f) => f.fixtureId);
    expect(ids).toEqual(expect.arrayContaining([f1, f2]));
    expect(ids).not.toContain(f0);
    const own = board.fixtures.find((f) => f.fixtureId === f1)!;
    expect(own.ownMatch).toBe(true);
    const opt = (market: string, p: string) =>
      own.markets.find((m) => m.market === market)!.options.find((o) => o.pick === p)!;
    expect(opt("result", "1").restricted).toBe(false);
    expect(opt("result", "2").restricted).toBe(true);
    expect(opt("totalGoals", "over").restricted).toBe(true);
    expect(opt("anytimeScorer", A.first[9]!)?.restricted ?? false).toBe(false);

    const guest = BettingBoardSchema.parse((await call("guest", "GET", "/betting/board")).json());
    expect(guest.fixtures.every((f) => !f.ownMatch)).toBe(true);
    expect(
      guest.fixtures.flatMap((f) => f.markets.flatMap((m) => m.options)).some((o) => o.restricted),
    ).toBe(false);
  });

  it("kupon hataları: banko, bilinmeyen seçim, kendi maçı, kapanmış maç", async () => {
    let res = await coupon("A", 100, [pick(f1, "result", "1", false)]);
    expect([res.statusCode, codeOf(res)]).toEqual([400, "invalid_coupon"]);
    res = await coupon("A", 100, [pick(f1, "result", "7")]);
    expect([res.statusCode, codeOf(res)]).toEqual([400, "invalid_coupon"]);
    res = await coupon("A", 100, [pick(f1, "result", "2")]);
    expect([res.statusCode, codeOf(res)]).toEqual([409, "own_match_restricted"]);
    res = await coupon("A", 100, [pick(f0, "result", "2")]);
    expect([res.statusCode, codeOf(res)]).toEqual([409, "betting_closed"]);
    res = await coupon("A", 5, [pick(f1, "result", "1")]);
    expect([res.statusCode, codeOf(res)]).toEqual([400, "invalid_coupon"]);
    expect((await wallet("A")).balance).toBe(1000);
  });

  let wonOdds: number;

  it("kupon: jeton düşer, oran sabitlenir; bakiye yetmezse 409", async () => {
    const res = await coupon("A", 500, [pick(f1, "result", "1"), pick(f2, "btts", "yes", false)]);
    expect(res.statusCode).toBe(200);
    const c = CouponSchema.parse(res.json());
    expect(c).toMatchObject({ status: "open", stake: 500, payout: null });
    wonOdds = c.selections[0]!.odds;
    expect(c.guaranteedPayout).toBe(Math.floor(500 * wonOdds));

    expect((await coupon("A", 500, [pick(f2, "totalGoals", "over")])).statusCode).toBe(200);
    expect((await wallet("A")).balance).toBe(0);
    const broke = await coupon("A", 10, [pick(f2, "btts", "no")]);
    expect([broke.statusCode, codeOf(broke)]).toEqual([409, "insufficient_balance"]);

    expect((await coupon("guest", 100, [pick(f1, "result", "2")])).statusCode).toBe(200);
  });

  it("maç işlenince: kazanan kulübün sahibine ve favorisi olan misafire ödül, kuponlar sonuçlanır", async () => {
    // A–B 2-0 (A'nın forveti iki gol); B–C ertelendi.
    await db.update(fixtures).set({ status: "played" }).where(eq(fixtures.id, f1));
    await db.update(fixtures).set({ status: "postponed" }).where(eq(fixtures.id, f2));
    await db.insert(matches).values({
      fixtureId: f1,
      homeScore: 2,
      awayScore: 0,
      stats: { corners: { home: 5, away: 3 } } as never,
      lineups: { home: [], away: [] } as never,
      engineInput: {},
      positions: [],
    });
    const ev = (seq: number, type: string, minute: number, playerId: string | null = null) => ({
      fixtureId: f1,
      seq,
      t: minute * 60,
      minute,
      type,
      side: playerId ? "home" : null,
      playerId,
      snapshot: {} as never,
    });
    await db
      .insert(matchEvents)
      .values([
        ev(1, "kickoff", 0),
        ev(2, "goal", 10, A.first[9]!),
        ev(3, "halfTime", 45),
        ev(4, "goal", 50, A.first[9]!),
        ev(5, "fullTime", 90),
      ]);

    const now = new Date();
    expect(await settleBetting(db, now)).toEqual({ fixtures: 1, coupons: 3, liveBets: 0 });
    expect(await settleBetting(db, now)).toEqual({ fixtures: 0, coupons: 0, liveBets: 0 });

    // A: 1500 ödül + kupon 1 (banko tuttu, ek seçim ertelendi) + kupon 2 (banko ertelendi: 1,00).
    const a = await wallet("A");
    expect(a.balance).toBe(1500 + Math.floor(500 * wonOdds) + 500);
    expect(a.transactions.filter((t) => t.kind === "matchWin")).toHaveLength(1);
    const list = CouponsSchema.parse((await call("A", "GET", "/betting/coupons")).json());
    expect(list.map((c) => c.status)).toEqual(["won", "won"]);
    expect(list[1]!.selections.map((s) => s.status)).toEqual(["won", "void"]);

    // Misafir: favorisi A kazandı (ödül), kuponu yandı.
    const g = await wallet("guest");
    expect(g.balance).toBe(1000 - 100 + 1500);
    const gc = CouponsSchema.parse((await call("guest", "GET", "/betting/coupons")).json());
    expect(gc[0]).toMatchObject({ status: "lost", payout: 0 });

    // B kaybetti: kaybedilen maçın jetonu (600).
    expect((await wallet("B")).balance).toBe(1000 + 600);
    expect((await wallet("B")).transactions.filter((t) => t.kind === "matchLoss")).toHaveLength(1);
  });

  it("hükmen maçta maç ödülü yok", async () => {
    const f = await addFixture(db, B.id, C.id, -DAY_MIN, "played", 2);
    await db.update(fixtures).set({ forfeit: true }).where(eq(fixtures.id, f));
    await db.insert(matches).values({
      fixtureId: f,
      homeScore: 3,
      awayScore: 0,
      stats: {} as never,
      lineups: { home: [], away: [] } as never,
      engineInput: {},
      positions: [],
    });
    const before = (await wallet("B")).balance;
    expect((await settleBetting(db, new Date())).fixtures).toBe(1);
    const b = await wallet("B");
    expect(b.balance).toBe(before);
    expect(b.transactions.some((t) => t.refId === f)).toBe(false);
  });
});

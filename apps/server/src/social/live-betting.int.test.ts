import {
  LiveBetSchema,
  LiveBetsSchema,
  LiveBoardSchema,
  WalletSchema,
  type LiveFixtureOdds,
  type MatchLineups,
  type PlaceLiveBetBody,
  GOAL_PAUSE_MS,
  playbackRate,
} from "@kagz/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { fixtures, matchEvents, matches } from "../db/schema";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { settleBetting } from "./betting";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
/** f1: A–B canlı (A kendi maçı); f2: C–E canlı (sonra ertelenir); D bahisçi. */
let A: TestClub;
let B: TestClub;
let C: TestClub;
let D: TestClub;
let E: TestClub;
let f1: string;
let f2: string;
/** 1x yayında maçın bu saniyesine kadar geçen gerçek süre (gol duraklamalarıyla). */
const realMs = (matchSeconds: number, goals: number) =>
  Math.ceil((matchSeconds / playbackRate(1)) * 1000) + goals * GOAL_PAUSE_MS;

let clock = new Date();
let startedAt: Date;
const cookies: Record<"A" | "D", string> = { A: "", D: "" };

const lineup = (ids: string[]) =>
  ids.slice(0, 11).map((playerId, slot) => ({
    slot,
    playerId,
    shirtNumber: slot + 1,
    name: `Oyuncu ${slot + 1}`,
    position: slot === 0 ? "GK" : "ST",
  }));

/**
 * Canlı maç: goller `[t, side]`. 1x hızda maç saniyesi = gerçek saniye × 2,7 (`playbackRate`), her gol 2 sn durur.
 * Saat 20. dakikanın sonunda, bir gol duraklamasıyla.
 */
async function liveMatch(home: TestClub, away: TestClub, goals: [number, "home" | "away"][]) {
  const id = await addFixture(db, home.id, away.id, -10, "live");
  const lineups: MatchLineups = { home: lineup(home.first), away: lineup(away.first) };
  await db.insert(matches).values({
    fixtureId: id,
    homeScore: goals.filter((g) => g[1] === "home").length,
    awayScore: goals.filter((g) => g[1] === "away").length,
    stats: {} as never,
    lineups,
    engineInput: {},
    positions: [],
    liveStartedAt: startedAt,
  });
  const ev = (seq: number, t: number, type: string, side: "home" | "away" | null) => ({
    fixtureId: id,
    seq,
    t,
    minute: Math.floor(t / 60),
    type,
    side,
    playerId: side ? (side === "home" ? home.first[9]! : away.first[9]!) : null,
    snapshot: {} as never,
  });
  await db.insert(matchEvents).values(
    // Devre düdüğü 45:00'te (eklenen süre yok): saat ikinci yarıda da geçen süreyle aynı.
    [
      [0, "kickoff", null] as const,
      ...goals.map(([t, side]) => [t, "goal", side] as const),
      [2700, "halfTime", null] as const,
      [5400, "fullTime", null] as const,
    ]
      .sort((x, y) => x[0] - y[0])
      .map(([t, type, side], seq) => ev(seq, t, type, side)),
  );
  return id;
}

describe.runIf(HAS_TEST_DB)("canlı iddia (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C, D, E] = (await seedTestLeague(db, 5)) as [
      TestClub,
      TestClub,
      TestClub,
      TestClub,
      TestClub,
    ];
    startedAt = new Date(clock.getTime() - realMs(20 * 60 - 1, 1));
    // A 5'te ve 20:20'de (ekranın 21 sn ilerisinde) atar; B 33'te atar. Sonuç 2-1.
    f1 = await liveMatch(A, B, [
      [300, "home"],
      [1220, "home"],
      [2000, "away"],
    ]);
    f2 = await liveMatch(C, E, []);
    app = await buildApp({ db, config: testConfig, now: () => clock });
    cookies.A = await login(app, A.email);
    cookies.D = await login(app, D.email);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const call = (who: keyof typeof cookies, method: "GET" | "POST", url: string, payload?: object) =>
    app.inject({ method, url: `/api${url}`, headers: { cookie: cookies[who] }, payload });
  const board = async (who: keyof typeof cookies) =>
    LiveBoardSchema.parse((await call(who, "GET", "/betting/live")).json());
  const fixtureOf = (b: { fixtures: LiveFixtureOdds[] }, id: string) =>
    b.fixtures.find((f) => f.fixtureId === id)!;
  const optOf = (f: LiveFixtureOdds, market: string, pick: string) =>
    f.markets.find((m) => m.market === market)?.options.find((o) => o.pick === pick);
  const bet = (who: keyof typeof cookies, body: PlaceLiveBetBody) =>
    call(who, "POST", "/betting/live/bets", body);
  const codeOf = (res: { json: () => { error: { code: string } } }) => res.json().error.code;
  /** Bültendeki güncel oranla bahis. */
  const betAt = async (
    fixtureId: string,
    market: PlaceLiveBetBody["market"],
    pick: string,
    stake: number,
  ) => {
    const o = optOf(fixtureOf(await board("D"), fixtureId), market, pick)!;
    return bet("D", { fixtureId, market, pick, stake, odds: o.odds });
  };

  it("bülten: ekrandaki dakika ve skor (önden bilinen gol söylenmez); kendi maçında kısıt", async () => {
    expect((await app.inject({ method: "GET", url: "/api/betting/live" })).statusCode).toBe(401);
    const b = await board("A");
    expect(b.rules).toMatchObject({ oddsFactor: 0.6, closeMinute: 80, minStake: 10 });
    const own = fixtureOf(b, f1);
    expect(own).toMatchObject({
      minute: 20,
      score: { home: 1, away: 0 },
      open: true,
      ownMatch: true,
    });
    expect(optOf(own, "result", "1")!.restricted).toBe(false);
    expect(optOf(own, "result", "X")!.restricted).toBe(true);
    expect(optOf(own, "nextGoal", "home")!.restricted).toBe(false);
    expect(optOf(own, "totalGoals", "under")!.restricted).toBe(true);
    const other = fixtureOf(await board("D"), f1);
    expect(other.ownMatch).toBe(false);
    expect(other.markets.flatMap((m) => m.options).some((o) => o.restricted)).toBe(false);
    // Fiyat önden bilinen golü (2-0) içerir: "alt" için artık hiç gol olmamalı (1-0'da ~1,6 olurdu).
    expect(optOf(other, "totalGoals", "under")!.odds).toBeGreaterThan(3);
  });

  it("bahis hataları: jeton sınırı, bilinmeyen seçim, kendi maçı, oran düştü, canlı olmayan maç", async () => {
    const o = optOf(fixtureOf(await board("D"), f1), "result", "1")!;
    let res = await bet("D", {
      fixtureId: f1,
      market: "result",
      pick: "1",
      stake: 5,
      odds: o.odds,
    });
    expect([res.statusCode, codeOf(res)]).toEqual([400, "invalid_bet"]);
    res = await bet("D", { fixtureId: f1, market: "result", pick: "7", stake: 10, odds: 2 });
    expect([res.statusCode, codeOf(res)]).toEqual([400, "invalid_bet"]);
    const x = optOf(fixtureOf(await board("A"), f1), "result", "X")!;
    res = await bet("A", { fixtureId: f1, market: "result", pick: "X", stake: 10, odds: x.odds });
    expect([res.statusCode, codeOf(res)]).toEqual([409, "own_match_restricted"]);
    res = await bet("D", {
      fixtureId: f1,
      market: "result",
      pick: "1",
      stake: 10,
      odds: o.odds + 1,
    });
    expect([res.statusCode, codeOf(res)]).toEqual([409, "odds_changed"]);
    res = await bet("D", {
      fixtureId: "00000000-0000-4000-8000-000000000000",
      market: "result",
      pick: "1",
      stake: 10,
      odds: 1.5,
    });
    expect([res.statusCode, codeOf(res)]).toEqual([409, "betting_closed"]);
  });

  const placed: Record<string, number> = {};

  it("bahis: oran sabitlenir, jeton düşer; bakiye yetmezse 409", async () => {
    for (const [market, pick, stake] of [
      ["result", "1", 100],
      ["nextGoal", "away", 100],
      ["totalGoals", "under", 100],
      ["result", "X", 500],
    ] as const) {
      const res = await betAt(f1, market, pick, stake);
      expect(res.statusCode).toBe(200);
      const b = LiveBetSchema.parse(res.json());
      expect(b).toMatchObject({ status: "open", minute: 20, scoreAtBet: { home: 1, away: 0 } });
      placed[`${market}:${pick}`] = b.odds;
    }
    expect((await betAt(f2, "result", "1", 100)).statusCode).toBe(200);
    const w = WalletSchema.parse((await call("D", "GET", "/wallet")).json());
    expect(w.balance).toBe(100);
    const broke = await betAt(f1, "result", "1", 300);
    expect([broke.statusCode, codeOf(broke)]).toEqual([409, "insufficient_balance"]);
  });

  it("80. dakikadan sonra kapanır", async () => {
    const saved = clock;
    // 81. dakika, üç gol duraklamasıyla.
    clock = new Date(startedAt.getTime() + realMs(81 * 60, 3));
    const f = fixtureOf(await board("D"), f1);
    expect(f.minute).toBeGreaterThanOrEqual(80);
    expect(f.open).toBe(false);
    const res = await bet("D", {
      fixtureId: f1,
      market: "result",
      pick: "1",
      stake: 10,
      odds: 1.01,
    });
    expect([res.statusCode, codeOf(res)]).toEqual([409, "betting_closed"]);
    clock = saved;
  });

  it("maç bitince sonuçlanır: sıradaki gol bahis anından sonrakine bakar; ertelenen iade", async () => {
    await db.update(fixtures).set({ status: "played" }).where(eq(fixtures.id, f1));
    await db.update(fixtures).set({ status: "postponed" }).where(eq(fixtures.id, f2));
    expect((await settleBetting(db, clock)).liveBets).toBe(5);
    expect((await settleBetting(db, clock)).liveBets).toBe(0);

    const list = LiveBetsSchema.parse((await call("D", "GET", "/betting/live/bets")).json());
    // f2'de de `result:1` var; anahtar çakışmasın diye yalnızca f1.
    const byPick = new Map(
      list.filter((b) => b.fixtureId === f1).map((b) => [`${b.market}:${b.pick}`, b]),
    );
    expect(byPick.get("result:1")).toMatchObject({ status: "won" });
    // 20:20'deki gol fiyattaydı; sıradaki gol B'nin 33'teki golü.
    expect(byPick.get("nextGoal:away")).toMatchObject({ status: "won" });
    expect(byPick.get("totalGoals:under")).toMatchObject({ status: "lost", payout: 0 });
    expect(byPick.get("result:X")).toMatchObject({ status: "lost" });
    expect(list.find((b) => b.fixtureId === f2)).toMatchObject({ status: "void", payout: 100 });

    const w = WalletSchema.parse((await call("D", "GET", "/wallet")).json());
    expect(w.balance).toBe(
      100 +
        Math.round(100 * placed["result:1"]!) +
        Math.round(100 * placed["nextGoal:away"]!) +
        100,
    );
  });
});

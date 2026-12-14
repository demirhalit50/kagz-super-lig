import { describe, expect, it } from "vitest";
import {
  couponPayout,
  couponProblem,
  marketPicks,
  matchOutcome,
  ownMatchAllowed,
  selectionWins,
  type BettingRules,
} from "./betting";
import type { MatchEvent, PositionFrame } from "./match";

const frame: PositionFrame = {
  t: 0,
  ball: [0, 0],
  home: Array(22).fill(0),
  away: Array(22).fill(0),
};
let seq = 0;
const ev = (
  minute: number,
  type: MatchEvent["type"],
  extra: Partial<MatchEvent> = {},
): MatchEvent => ({
  seq: seq++,
  t: minute * 60,
  minute,
  type,
  side: "home",
  playerId: null,
  targetPlayerId: null,
  zone: null,
  xg: null,
  snapshot: frame,
  ...extra,
});

// 1–0 ilk yarı, 2–2 maç sonu; ev sahibi kendi kalesine gol atıyor; 85' gol; uzatmada gol sayılmaz.
const events = [
  ev(0, "kickoff"),
  ev(12, "goal", { playerId: "h9" }),
  ev(30, "yellowCard", { side: "away", playerId: "a4" }),
  ev(45, "halfTime", { side: null }),
  ev(50, "penalty", { side: "away", playerId: "a9" }),
  ev(50, "goal", { side: "away", playerId: "a9" }),
  ev(60, "ownGoal", { side: "home", playerId: "h4" }),
  ev(60, "goal", { side: "away", playerId: "h4" }),
  ev(85, "goal", { playerId: "h9" }),
  ev(90, "fullTime", { side: null }),
  ev(100, "goal", { playerId: "h7" }),
];
const stats = {
  possession: { home: 50, away: 50 },
  shots: { home: 5, away: 5 },
  shotsOnTarget: { home: 3, away: 3 },
  xg: { home: 1, away: 1 },
  fouls: { home: 5, away: 5 },
  corners: { home: 6, away: 5 },
};
const o = matchOutcome(events, stats, "h9");

describe("bahis değerlendirme", () => {
  it("özet: uzatma sayılmaz, kendi kalesine gol golcü değil", () => {
    expect(o.ht).toEqual({ home: 1, away: 0 });
    expect(o.ft).toEqual({ home: 2, away: 2 });
    expect(o.scorers).toEqual(["h9", "a9", "h9"]);
    expect(o.firstScorer).toBe("h9");
    expect(o.ownGoals).toBe(1);
    expect(o.lateGoal).toBe(true);
    expect(o.corners).toBe(11);
  });
  it("pazarlar", () => {
    const w = (m: Parameters<typeof selectionWins>[0], p: string) => selectionWins(m, p, o);
    expect(w("result", "X")).toBe(true);
    expect(w("halfTime", "1")).toBe(true);
    expect(w("htft", "1/X")).toBe(true);
    expect(w("doubleChance", "1X")).toBe(true);
    expect(w("doubleChance", "12")).toBe(false);
    expect(w("totalGoals", "over")).toBe(true);
    expect(w("btts", "yes")).toBe(true);
    expect(w("goalRange", "4-5")).toBe(true);
    expect(w("correctScore", "2-2")).toBe(true);
    expect(w("anytimeScorer", "h4")).toBe(false);
    expect(w("anytimeScorer", "a9")).toBe(true);
    expect(w("firstScorer", "h9")).toBe(true);
    expect(w("firstGoalTime", "0-15")).toBe(true);
    expect(w("redCard", "no")).toBe(true);
    expect(w("penalty", "yes")).toBe(true);
    expect(w("corners", "over")).toBe(true);
    expect(w("yellowCards", "under")).toBe(true);
    expect(w("playerOfMatch", "h9")).toBe(true);
    expect(w("ownGoal", "yes")).toBe(true);
    expect(w("lateGoal", "yes")).toBe(true);
    expect(w("hatTrick", "no")).toBe(true);
  });
  it("golsüz maç", () => {
    const z = matchOutcome([ev(0, "kickoff"), ev(90, "fullTime", { side: null })], null, null);
    expect(selectionWins("firstScorer", "none", z)).toBe(true);
    expect(selectionWins("firstGoalTime", "none", z)).toBe(true);
    expect(selectionWins("goalRange", "0-1", z)).toBe(true);
  });
  it("tam skor seçenekleri 0–4 ve diğer", () => {
    expect(marketPicks("correctScore")).toHaveLength(26);
  });
});

describe("kendi maçı", () => {
  it("yalnızca lehine", () => {
    expect(ownMatchAllowed("result", "2", "away", false)).toBe(true);
    expect(ownMatchAllowed("result", "X", "away", false)).toBe(false);
    expect(ownMatchAllowed("doubleChance", "X2", "away", false)).toBe(true);
    expect(ownMatchAllowed("doubleChance", "12", "home", false)).toBe(false);
    expect(ownMatchAllowed("correctScore", "2-1", "home", false)).toBe(true);
    expect(ownMatchAllowed("correctScore", "1-1", "home", false)).toBe(false);
    expect(ownMatchAllowed("anytimeScorer", "x", "home", true)).toBe(true);
    expect(ownMatchAllowed("anytimeScorer", "x", "home", false)).toBe(false);
    expect(ownMatchAllowed("totalGoals", "over", "home", false)).toBe(false);
  });
});

const rules: BettingRules = {
  winReward: 1000,
  drawReward: 400,
  lossReward: 0,
  startBalance: 1000,
  minStake: 10,
  maxStake: 500,
  minBankos: 1,
  maxBankos: 3,
  maxExtras: 8,
  closeMinutes: 1,
  oddsBoost: 0.1,
};

describe("banko kupon", () => {
  const s = (banko: boolean, odds: number, status: "pending" | "won" | "lost" | "void") => ({
    banko,
    odds,
    status,
  });
  it("banko tutarsa garanti; tutan ek çarpar, tutmayan yakmaz", () => {
    const r = couponPayout(100, [s(true, 2, "won"), s(false, 3, "won"), s(false, 5, "lost")]);
    expect(r).toMatchObject({ guaranteed: 200, max: 3000, payout: 600, status: "won" });
  });
  it("kayan nokta yüzünden jeton eksilmez (100 × 2,51 = 251)", () => {
    expect(couponPayout(100, [s(true, 2.51, "won")])).toMatchObject({
      guaranteed: 251,
      payout: 251,
    });
  });
  it("banko yatarsa kupon yanar (diğerleri beklese de)", () => {
    expect(couponPayout(100, [s(true, 2, "lost"), s(false, 3, "pending")])).toMatchObject({
      payout: 0,
      status: "lost",
    });
  });
  it("ertelenen maç 1,00", () => {
    expect(couponPayout(100, [s(true, 2, "void"), s(false, 3, "won")]).payout).toBe(300);
  });
  it("kural denetimi", () => {
    const p = (fixtureId: string, banko: boolean) => ({
      fixtureId,
      market: "result" as const,
      pick: "1",
      banko,
    });
    expect(couponProblem({ stake: 100, picks: [p("f1", false)] }, rules)).toMatch(/banko/);
    expect(couponProblem({ stake: 100, picks: [p("f1", true), p("f1", false)] }, rules)).toMatch(
      /aynı maç/,
    );
    expect(couponProblem({ stake: 5, picks: [p("f1", true)] }, rules)).toMatch(/10–500/);
    expect(
      couponProblem(
        { stake: 100, picks: [p("f1", true), p("f2", true), p("f3", true), p("f4", true)] },
        rules,
      ),
    ).toMatch(/En çok 3/);
    expect(couponProblem({ stake: 100, picks: [p("f1", true), p("f2", false)] }, rules)).toBeNull();
  });
});

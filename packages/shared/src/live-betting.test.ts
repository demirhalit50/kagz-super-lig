import { describe, expect, it } from "vitest";
import { liveBetWins, liveOwnMatchAllowed } from "./live-betting";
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
  side: MatchEvent["side"] = "home",
): MatchEvent => ({
  seq: seq++,
  t: minute * 60,
  minute,
  type,
  side,
  playerId: null,
  targetPlayerId: null,
  zone: null,
  xg: null,
  snapshot: frame,
});
// 20' ev, 70' deplasman, 95' (uzatma) ev — normal süre 1–1.
const events = [
  ev(0, "kickoff"),
  ev(20, "goal"),
  ev(70, "goal", "away"),
  ev(90, "fullTime", null),
  ev(95, "goal"),
];

describe("canlı bahis sonucu", () => {
  it("sıradaki gol: bahisten sonraki ilk gol; gelmediyse bekler", () => {
    expect(liveBetWins("nextGoal", "away", events, 30 * 60, 60 * 60)).toBeNull();
    expect(liveBetWins("nextGoal", "away", events, 30 * 60, 75 * 60)).toBe(true);
    expect(liveBetWins("nextGoal", "home", events, 10 * 60, 25 * 60)).toBe(true);
    expect(liveBetWins("nextGoal", "none", events, 80 * 60, Infinity)).toBe(true);
  });
  it("maç sonucu ve alt/üst maç bitince; uzatma sayılmaz", () => {
    expect(liveBetWins("result", "X", events, 0, 80 * 60)).toBeNull();
    expect(liveBetWins("result", "X", events, 0, Infinity)).toBe(true);
    expect(liveBetWins("totalGoals", "under", events, 0, Infinity)).toBe(true);
  });
  it("kendi maçı", () => {
    expect(liveOwnMatchAllowed("result", "2", "away")).toBe(true);
    expect(liveOwnMatchAllowed("nextGoal", "home", "away")).toBe(false);
    expect(liveOwnMatchAllowed("totalGoals", "over", "home")).toBe(false);
  });
});

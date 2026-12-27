import { it, expect } from "vitest";
import type { PositionFrame, Side } from "@kagz/shared";
import { beyond } from "./tactical-lab";
import { simulateMatch, simulateTacticalMatch } from "./simulate";
import { makeBalancedTeams } from "./test-helpers";
import type { EngineTeam } from "./types";
const [h, a] = makeBalancedTeams("timing", 2) as [EngineTeam, EngineTeam];
it.each(["home", "away"] as Side[])(
  "pas anında topu, yarı sahayı ve sondan ikinci rakibi dikkate alır %s",
  (side) => {
    function check(x: number, ball: number, line: number, absent: number[] = []) {
      const pos = (x: number) => (side === "home" ? x : 1050 - x);
      const f: PositionFrame = { ball: [pos(ball), 300], t: 1, home: [], away: [] };
      f[side] = [pos(x), 300];
      f[side === "home" ? "away" : "home"] = [pos(1010), 300, pos(line), 100, pos(450), 50];
      return beyond(f, side, 0, absent);
    }
    expect(check(840, 720, 820)).toBe(true);
    expect(check(820, 720, 820)).toBe(false);
    expect(check(820, 830, 800)).toBe(false);
    expect(check(520, 350, 400)).toBe(false);
    expect(check(810, 710, 850, [1])).toBe(true);
    expect(check(810, 710, 850, [0, 1])).toBe(false);
  },
);
it("varsayılan yol ve tekrar üretimi deneyden etkilenmez", () => {
  const cfg = { matchLengthSeconds: 360, recordFrames: false };
  const base = simulateMatch(h, a, "lab", cfg);
  const test = simulateTacticalMatch(h, a, "lab", cfg);
  const again = simulateTacticalMatch(h, a, "lab", { ...cfg, recordFrames: true });
  expect(again.frames.length).toBeGreaterThan(0);
  expect({ ...again, frames: [] }).toEqual(test);
  expect(test.meta.engineVersion).not.toEqual(base.meta.engineVersion);
  expect(simulateMatch(h, a, "lab", cfg)).toEqual(base);
}, 30000);
it("ofsayt verilen oyuncuyu ilk kadroda ve pas anında doğrular", () => {
  let count = 0;
  for (const seed of ["review", "review-2", "review-3", "5", "9", "10"]) {
    const m = simulateTacticalMatch(h, a, seed, { substitutions: false, cardMultiplier: 0 });
    for (const [i, e] of m.events.entries()) {
      if (e.type !== "offside") continue;
      count++;
      const side = e.side!;
      const runner = m.lineups[side].find((p) => p.playerId === e.playerId)!;
      const pass = m.events[i - 1]!;
      expect(pass.side).toBe(side);
      expect(["pass", "longBall"]).toContain(pass.type);
      expect(beyond(pass.snapshot, side, runner.slot, [])).toBe(true);
      expect(m.events[i + 1]?.type).toBe("freeKick");
    }
  }
  expect(count).toBeGreaterThan(0);
}, 60000);

it("kilitli V2.7 maçı doğrulama sırasında kareler kapalıyken aynı sonucu üretir", () => {
  const config = { tacticalMovement: true, substitutions: true, matchLengthSeconds: 360 };
  const match = simulateMatch(h, a, "matchday", config);
  expect(match.frames.length).toBeGreaterThan(0);
  const replay = simulateMatch(h, a, "matchday", { ...config, recordFrames: false });
  expect(replay).toEqual({ ...match, frames: [] });
  const lab = simulateTacticalMatch(h, a, "matchday", config);
  expect(lab.events).toEqual(match.events);
}, 30000);

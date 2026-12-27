import { expect, it } from "vitest";
import { corridor, exploitSpace } from "./pitch-reading";
import { coverInstead, guardRunner, supportPoint } from "./unit-shape";
it("pas yoluna giren rakip ile hedefteki baskıyı ayırır", () => {
  const a = corridor(
    [30, 34],
    [53, 34],
    [
      [40, 34],
      [56, 34],
    ],
  );
  expect(a.lane).toBe(0);
  expect(a.room).toBe(3);
  expect(
    corridor(
      [30, 34],
      [53, 34],
      [
        [56, 34],
        [25, 34],
      ],
    ).lane,
  ).toBe(12);
});
it("merkezde ikinci oyuncu kademede, çizgide yakınsa baskıda", () => {
  expect(coverInstead(5, 0.4, 0.52, 56)).toBe(true);
  expect(coverInstead(5, 0.4, 0.92, 56)).toBe(false);
  expect(coverInstead(5, 0.4, 0.92, 130)).toBe(true);
  expect(coverInstead(3, 0.4, 0.92, 56)).toBe(true);
});
it("sağ ve sol kanat aynı derinlikte ön ve arka direği paylaşır", () => {
  const near = supportPoint(0.83, 0.7, 0.85, 0.9, 0.8, 0.8, true);
  const far = supportPoint(0.83, 0.3, 0.85, 0.9, 0.8, 0.2, true);
  const mirrored = supportPoint(0.83, 0.3, 0.85, 0.1, 0.8, 0.2, true);
  expect(near[1]).toBeGreaterThan(0.5);
  expect(far[1]).toBeLessThan(0.5);
  expect(near[1] + mirrored[1]).toBeCloseTo(1);
  expect(far[0]).toBeGreaterThan(near[0]);
  const support = supportPoint(0.78, 0.72, 0.85, 0.9, 0.5, 0.6, true);
  expect(support[0]).toBeLessThan(0.78);
});
it("topun uzağındaki bek içeri kapanır ve stoper koşucunun kale tarafına geçer", () => {
  const far = guardRunner(0.27, 0.2, 0.19, 0.92, 0.15, Infinity, 0.5);
  expect(far[0]).toBeLessThan(0.19);
  expect(far[1]).toBeGreaterThan(0.2);
  const stop = guardRunner(0.2, 0.5, 0.26, 0.51, 0.6, 0.19, 0.55);
  expect(stop[0]).toBeLessThan(0.19);
  expect(stop[1]).toBeGreaterThan(0.5);
});
it("kısa oyunda tek hizada iki oyuncu beklemez", () => {
  const left = supportPoint(0.57, 0.35, 0.59, 0.51, 0.5, 0.35, true);
  const right = supportPoint(0.57, 0.62, 0.59, 0.51, 0.5, 0.65, true);
  expect(left[0] - right[0]).toBeGreaterThan(0.1);
});
import type { MatchContext } from "./context";

it("kısa oyun yalnız yüksek hatla yoğun baskı birleşince erken ilerler", () => {
  const setup = (passingStyle: number, pressing: number, defensiveLine: number) =>
    ({
      pos: "home",
      teams: { home: { ins: { passingStyle } }, away: { ins: { pressing, defensiveLine } } },
    }) as unknown as MatchContext;
  expect(exploitSpace(setup(1, 5, 5))).toBe(true);
  expect(exploitSpace(setup(2, 5, 2))).toBe(false);
  expect(exploitSpace(setup(2, 2, 5))).toBe(false);
  expect(exploitSpace(setup(4, 5, 5))).toBe(false);
});

import { point } from "./pitch-reading";
import { simulateTacticalMatch } from "./simulate";
import { makeBalancedTeams } from "./test-helpers";
import type { EngineTeam } from "./types";
it("iki takımın aynı fizik karesini hücum yönüne çevirir", () => {
  const frame = { t: 1, home: [600, 210], away: [450, 470], ball: [530, 350] as [number, number] };
  expect(point(frame, "home", 0, "home")).toEqual([60, 21]);
  expect(point(frame, "away", 0, "away")).toEqual([60, 21]);
  expect(point(frame, "home", 0, "away")).toEqual([45, 47]);
});
it("devre arası emirleri geçmiş kareleri etkilemez, sonraki yerleşimi değiştirir", () => {
  const [home, away] = makeBalancedTeams("pitch", 2) as [EngineTeam, EngineTeam];
  const cfg = { matchLengthSeconds: 480, substitutions: false };
  const play = (n: 1 | 5) =>
    simulateTacticalMatch(home, away, "prefix", cfg, [
      {
        side: "home",
        minute: 45,
        unfamiliarity: 0,
        change: {
          instructions: { ...home.tactic.instructions, defensiveLine: n, pressing: n, width: n },
        },
      },
    ]);
  const low = play(1),
    high = play(5);
  const half = low.events.find((e) => e.type === "halfTime")!.t;
  expect(low.frames.filter((f) => f.t < half)).toEqual(high.frames.filter((f) => f.t < half));
  expect(low.frames.filter((f) => f.t > half)).not.toEqual(high.frames.filter((f) => f.t > half));
  expect(
    high.tactics.some((t) => t.side === "home" && t.t >= half && t.instructions.pressing === 5),
  ).toBe(true);
}, 30000);

import { expect, it } from "vitest";
import type { MatchLineups, PositionFrame } from "@kagz/shared";
import { flairFor, flairPath, playingStyle, type MotionTraits } from "./player-motion";
import { groundPlay } from "./duels";
import { mirrorFrame } from "../match/replay";

const skilled: MotionTraits = {
  pace: 1,
  strength: 1,
  agility: 1,
  touch: 1,
  dribbling: 15,
  marking: 1,
};
it("aynı oyuncunun adımı, omuz gücü ve karşılaması görünür özelliklerine bağlıdır", () => {
  const mild = playingStyle("p", "CM", { ...skilled, strength: 0, pace: 0, agility: 0, touch: 0 });
  const wing = playingStyle("p", "LW", skilled),
    back = playingStyle("p", "CB", skilled);
  expect(wing.burst).toBeGreaterThan(mild.burst);
  expect(wing.control).toBeGreaterThan(mild.control);
  expect(back.power).toBeGreaterThan(mild.power);
  expect(back.brace).toBeGreaterThan(wing.brace);
  expect(back.width).toBeGreaterThan(wing.width);
  expect(playingStyle("p", "GK", skilled).burst).toBe(0);
});
it("seçim olay başına tekrarlanır, yalnız uygun mevkilerde yüzde iki ve üç", () => {
  const n = 50000;
  for (const [rating, rate] of [
    [13, 0],
    [14, 0.02],
    [17, 0.03],
  ] as const) {
    const seen = new Set<string>();
    let count = 0;
    for (let i = 0; i < n; i++) {
      const f = flairFor("player-" + (i % 37), "AM", i, i * 0.45, rating);
      if (f) {
        seen.add(f);
        count++;
      }
    }
    expect(Math.abs(count / n - rate)).toBeLessThan(0.0025);
    expect(seen.size).toBe(rate ? 3 : 0);
  }
  for (const pos of ["GK", "CB", "LB", "ST"])
    expect(flairFor("club2-p13", pos, 457, 2043.8, 20)).toBeUndefined();
});
it("gerçek çalımda ayna ve geri sarma seçimi korur, özellik olmadan gösteriş eklemez", () => {
  const at = 2043.8;
  const frame: PositionFrame = {
    home: [0, 0, 507, 340],
    away: [0, 0, 500, 340],
    ball: [500, 345],
    t: at,
  };
  const lineups = {
    home: [],
    away: [{ playerId: "club2-p13", position: "LM", slot: 1 }],
  } as unknown as MatchLineups;
  const play = (mirror: boolean, active = true) =>
    groundPlay(
      mirror ? mirrorFrame(frame) : frame,
      [
        {
          kind: "cut",
          seq: 457,
          at,
          until: at + 0.7,
          player: { side: "away", slot: 1 },
          rival: { side: "home", slot: 1 },
          foot: 1,
          facing: [0, 1],
        },
      ],
      at,
      0,
      mirror,
      {
        frames: [],
        interval: 0.5,
        lineups,
        profiles: new Map(active ? [["club2-p13", skilled]] : []),
      },
    );
  const result = play(false);
  expect(result.cues.away[1]?.flair).toBe("chop");
  expect(play(true).cues.away[1]?.flair).toBe("chop");
  expect(play(false, false).cues.away[1]?.flair).toBeUndefined();
  expect(play(false)).toEqual(result);
  expect(frame.ball).toEqual([500, 345]);
  for (const kind of ["chop", "double", "elastic"] as const) {
    expect(flairPath(kind, -0.4).side).toBeCloseTo(-3.65);
    expect(flairPath(kind, 0.3).side).toBeCloseTo(5.65);
    expect(flairPath(kind, 0.3).back).toBe(0);
  }
});

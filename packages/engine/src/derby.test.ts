import { describe, expect, it } from "vitest";
import { simulateMatch } from "./simulate";
import { makeBalancedTeams } from "./test-helpers";
import type { EngineTeam, MatchResult } from "./types";

/** Derbide kart olasılığı çarpanı (GAME_DESIGN › Derbiler); sunucu derbi maçının girdisine yazar. */
const ON = { recordFrames: false, substitutions: true } as const;
const teams = makeBalancedTeams("derbi", 12);
const pair = (i: number): [EngineTeam, EngineTeam] => {
  const h = i % 12;
  return [teams[h]!, teams[(h + 1 + (Math.floor(i / 12) % 11)) % 12]!];
};
const cards = (r: MatchResult) =>
  r.events.filter((e) => e.type === "yellowCard" || e.type === "redCard").length;

describe("derbi: kart çarpanı", () => {
  it("çarpan 1 iken maç birebir aynı", () => {
    for (let i = 0; i < 10; i++) {
      const [home, away] = pair(i);
      const base = simulateMatch(home, away, `derbi:${i}`, ON);
      const same = simulateMatch(home, away, `derbi:${i}`, { ...ON, cardMultiplier: 1 });
      expect(same.events.length).toBe(base.events.length);
      expect(same.score).toEqual(base.score);
    }
  });

  it("×1,25 kart sayısını yaklaşık o oranda artırır (ölçüm)", () => {
    let normal = 0;
    let derby = 0;
    const n = 300;
    for (let i = 0; i < n; i++) {
      const [home, away] = pair(i);
      normal += cards(simulateMatch(home, away, `kart:${i}`, ON));
      derby += cards(simulateMatch(home, away, `kart:${i}`, { ...ON, cardMultiplier: 1.25 }));
    }
    const ratio = derby / normal;
    expect(ratio).toBeGreaterThan(1.12);
    expect(ratio).toBeLessThan(1.4);
  });
});

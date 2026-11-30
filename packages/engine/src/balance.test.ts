import { describe, expect, it } from "vitest";
import { simulateMatch } from "./simulate";
import { makeBalancedTeams } from "./test-helpers";

/**
 * Denge testi (Faz 0): 1.000 maçta ortalama gol 2–3 aralığında.
 * Faz 1 hedefi daha dar: 2,5–2,8 gol ve ~%25 beraberlik (CLI ile ölçülür).
 */
describe("denge", () => {
  it("1.000 maçta ortalama gol 2–3 aralığında", () => {
    const teams = makeBalancedTeams("balance", 12);
    const n = 1000;
    let goals = 0;
    let draws = 0;
    for (let i = 0; i < n; i++) {
      const h = i % 12;
      const a = (h + 1 + (i % 11)) % 12;
      const r = simulateMatch(teams[h]!, teams[a]!, `balance:${i}`, { recordFrames: false });
      goals += r.score.home + r.score.away;
      if (r.score.home === r.score.away) draws++;
    }
    const avg = goals / n;
    console.info(
      `Denge: ortalama gol ${avg.toFixed(2)}, beraberlik %${((100 * draws) / n).toFixed(1)}`,
    );
    expect(avg).toBeGreaterThanOrEqual(2);
    expect(avg).toBeLessThanOrEqual(3);
  });
});

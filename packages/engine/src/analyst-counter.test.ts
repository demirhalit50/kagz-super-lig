import { describe, expect, it } from "vitest";
import { simulateMatch } from "./simulate";
import { makeBalancedTeams } from "./test-helpers";
import type { EngineTeam } from "./types";

/**
 * Analistin karşı taktik etkisi (GAME_DESIGN › Analist › Maça küçük etki): girdideki
 * `staff.counterBonus` topa sahip takımın taktik gücünü artırır. Etki küçüktür.
 */
const [A, B] = makeBalancedTeams("analyst-counter", 2) as [EngineTeam, EngineTeam];
const withIns = (t: EngineTeam, ins: object, counterBonus?: number): EngineTeam => ({
  ...t,
  tactic: { ...t.tactic, instructions: { ...t.tactic.instructions, ...ins } },
  ...(counterBonus !== undefined ? { staff: { counterBonus } } : {}),
});

describe("analist karşı taktik çarpanı", () => {
  it("0 iken maç aynen oynanır", () => {
    for (let i = 0; i < 5; i++) {
      const plain = simulateMatch(A, B, `ac:same:${i}`, { recordFrames: false });
      const zero = simulateMatch(withIns(A, {}, 0), B, `ac:same:${i}`, { recordFrames: false });
      expect(zero.events).toEqual(plain.events);
    }
  });

  it("doğru karşı taktikte (uzun top ↔ yüksek hat) bonus averajı artırır, ama küçük kalır", () => {
    // Etki küçük: 2000 maçta averaj +0,05 (0.25.0); daha az maçta işaret gürültüye takılır.
    const N = 1000;
    const run = (bonus: number) => {
      let gd = 0;
      let pts = 0;
      for (let i = 0; i < N; i++) {
        const home = withIns(i % 2 ? A : B, { passingStyle: 5 }, bonus);
        const away = withIns(i % 2 ? B : A, { defensiveLine: 5 });
        const r = simulateMatch(home, away, `ac:${i}`, { recordFrames: false });
        gd += r.score.home - r.score.away;
        pts += r.score.home > r.score.away ? 3 : r.score.home === r.score.away ? 1 : 0;
      }
      return { gd: gd / N, ppg: pts / N };
    };
    const off = run(0);
    const on = run(1);
    expect(on.gd).toBeGreaterThan(off.gd);
    // Küçük etki: en büyük bonusta bile maç başı puan farkı 0,3'ü geçmez.
    expect(on.ppg - off.ppg).toBeLessThan(0.3);
  });
});

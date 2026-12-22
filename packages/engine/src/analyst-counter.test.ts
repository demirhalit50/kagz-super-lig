import { describe, expect, it } from "vitest";
import { simulateMatch } from "./simulate";
import { makeBalancedTeams } from "./test-helpers";
import type { EngineTeam } from "./types";

/**
 * Analistin karşı taktik etkisi (GAME_DESIGN › Analist › Maça küçük etki): girdideki
 * `staff.counterBonus`, taktiklerin birbirini kesmesi tablosundaki etkilerden takımın lehine
 * olanları büyütür (hücumda da savunmada da); rakibin talimatlarını büyütmez. Etki küçüktür.
 */
const [A, B] = makeBalancedTeams("analyst-counter", 2) as [EngineTeam, EngineTeam];
const withIns = (t: EngineTeam, ins: object, counterBonus?: number): EngineTeam => ({
  ...t,
  tactic: { ...t.tactic, instructions: { ...t.tactic.instructions, ...ins } },
  ...(counterBonus !== undefined ? { staff: { counterBonus } } : {}),
});

/** Ev sahibi `own` talimatlarıyla ve bonusla, deplasman `opp` ile; maç başına averaj ve puan. */
function measure(label: string, own: object, opp: object, bonus: number, n: number) {
  let gd = 0;
  let pts = 0;
  for (let i = 0; i < n; i++) {
    const home = withIns(i % 2 ? A : B, own, bonus);
    const away = withIns(i % 2 ? B : A, opp);
    const r = simulateMatch(home, away, `${label}:${i}`, { recordFrames: false });
    gd += r.score.home - r.score.away;
    pts += r.score.home > r.score.away ? 3 : r.score.home === r.score.away ? 1 : 0;
  }
  return { gd: gd / n, ppg: pts / n };
}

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

  // Önce bonus yalnızca topa sahipken uygulanıyordu: savunmaya dayanan karşı taktikte (derin blok +
  // kontra) ölçülen etki 0'dı (0.30.2; 3000 maçta puan 0,00).
  // Etki maç başına averajda +0,13 ± 0,05 (2000 maç çifti; 0.34.2'de +0,17 ± 0,04): 300 maçta
  // işaret gürültüye takılır (±0,12), 1000 maçta ayrışır.
  it("savunmaya dayanan karşı taktikte de işler: hücumcu rakibe derin blok + kontra", () => {
    const own = { defensiveLine: 1, mentality: 1 };
    const off = measure("ac:derin", own, { mentality: 5 }, 0, 1000);
    const on = measure("ac:derin", own, { mentality: 5 }, 1, 1000);
    expect(on.gd).toBeGreaterThan(off.gd);
    expect(on.ppg - off.ppg).toBeLessThan(0.3);
  });

  it("dar savunana geniş oyunda işler", () => {
    // 2400 maç çiftinde averaj farkı +0,09 ± 0,03 (0.56.0; 0.55.0'da +0,16 ± 0,03). 300 maçta
    // işaret gürültüye takılır (±0,08).
    const off = measure("ac:genis", { width: 5 }, { width: 1 }, 0, 1000);
    const on = measure("ac:genis", { width: 5 }, { width: 1 }, 1, 1000);
    expect(on.gd).toBeGreaterThan(off.gd + 0.05);
    expect(on.ppg - off.ppg).toBeLessThan(0.3);
  });

  // Önce topa sahip takımın bonusu bütün taktik etkilerini, rakibin savunma talimatlarını da
  // (sertlik, ofsayt tuzağı, adam adama, pres yönü) büyütüyordu: bonus sahibinin aleyhine.
  it("rakibin talimatlarını güçlendirmez: karşı taktik yokken bonus sonucu değiştirmez", () => {
    const opp = { aggression: "hard", offsideTrap: true, marking: "man", pressDirection: "inside" };
    // 2500 maç çiftinde fark averajda +0,04 ± 0,01, puanda +0,03 ± 0,01 (0.35.0): rakibin
    // talimatlarının bonus sahibine yarayan yanı büyür. Aleyhine olmamalı ve küçük kalmalı.
    const off = measure("ac:rakip", {}, opp, 0, 600);
    const on = measure("ac:rakip", {}, opp, 1, 600);
    for (const diff of [on.gd - off.gd, on.ppg - off.ppg]) {
      expect(diff).toBeGreaterThan(-0.06);
      expect(diff).toBeLessThan(0.12);
    }
  });
});

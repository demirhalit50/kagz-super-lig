import { describe, expect, it } from "vitest";
import { simulateMatch } from "./simulate";
import { makeBalancedTeams, relabel } from "./test-helpers";
import type { MatchResult } from "./types";

/**
 * Adalet testi (GAME_DESIGN: Admin paneli ve güven).
 * Motor kimliğe (id, isim, sahip) bağlı hiçbir şey yapmamalı.
 */

const [A, B] = makeBalancedTeams("fairness", 2) as [
  ReturnType<typeof makeBalancedTeams>[number],
  ReturnType<typeof makeBalancedTeams>[number],
];

/** Kimlikten bağımsız sonuç özeti: skor, istatistik ve olay türleri/zamanları. */
const outcome = (r: MatchResult) => ({
  score: r.score,
  stats: r.stats,
  events: r.events.map((e) => [e.type, e.t, e.side, e.zone, e.xg]),
});

type Wdl = { home: number; draw: number; away: number };
/** Sonucu sayaca ekler (bellek için maçlar saklanmaz). */
const tally = (out: Wdl, r: MatchResult) => {
  if (r.score.home > r.score.away) out.home++;
  else if (r.score.home < r.score.away) out.away++;
  else out.draw++;
};

/** İki W/D/L dağılımı için ki-kare istatistiği (2×3 tablo, sd = 2). */
function chiSquare(x: Wdl, y: Wdl): number {
  const keys = ["home", "draw", "away"] as const;
  const nx = x.home + x.draw + x.away;
  const ny = y.home + y.draw + y.away;
  let chi = 0;
  for (const k of keys) {
    const total = x[k] + y[k];
    const ex = (total * nx) / (nx + ny);
    const ey = (total * ny) / (nx + ny);
    if (ex > 0) chi += (x[k] - ex) ** 2 / ex;
    if (ey > 0) chi += (y[k] - ey) ** 2 / ey;
  }
  return chi;
}
/** sd = 2 için p = 0,001 kritik değeri. */
const CHI2_CRITICAL_DF2 = 13.82;

describe("adalet", () => {
  it("kimlikleri değiştirmek aynı seed ile birebir aynı sonucu verir", () => {
    // A'nın kadrosu B'nin kimliğiyle, B'nin kadrosu A'nın kimliğiyle oynar.
    const A2 = relabel(A, B.meta!.id, B.meta!.name);
    const B2 = relabel(B, A.meta!.id, A.meta!.name);
    for (let i = 0; i < 200; i++) {
      const seed = `identity:${i}`;
      const r1 = simulateMatch(A, B, seed, { recordFrames: false });
      const r2 = simulateMatch(A2, B2, seed, { recordFrames: false });
      expect(outcome(r2)).toEqual(outcome(r1));
    }
  });

  it("kimlik değişimi binlerce maçta sonuç dağılımını değiştirmez", () => {
    const n = 2000;
    const original: Wdl = { home: 0, draw: 0, away: 0 };
    const swapped: Wdl = { home: 0, draw: 0, away: 0 };
    const A2 = relabel(A, "zzz-club", "Başka İsim SK");
    const B2 = relabel(B, "aaa-club", "Diğer FK");
    for (let i = 0; i < n; i++) {
      tally(original, simulateMatch(A, B, `dist-a:${i}`, { recordFrames: false }));
      // Farklı seed kümesi: sonuç birebir değil, istatistiksel olarak aynı olmalı.
      tally(swapped, simulateMatch(A2, B2, `dist-b:${i}`, { recordFrames: false }));
    }
    const chi = chiSquare(original, swapped);
    expect(chi).toBeLessThan(CHI2_CRITICAL_DF2);
  });

  it("ev sahibi avantajı kapalıyken aynı güçteki takımlar eşit kazanır", () => {
    const n = 3000;
    let homeWins = 0;
    let awayWins = 0;
    for (let i = 0; i < n; i++) {
      // Taraflar her maçta yer değiştirir; böylece kadro farkı değil taraf etkisi ölçülür.
      const [h, a] = i % 2 === 0 ? [A, B] : [B, A];
      const r = simulateMatch(h, a, `side:${i}`, { recordFrames: false, homeAdvantage: 0 });
      if (r.score.home > r.score.away) homeWins++;
      else if (r.score.home < r.score.away) awayWins++;
    }
    const decided = homeWins + awayWins;
    const z = Math.abs(homeWins - awayWins) / Math.sqrt(decided);
    expect(z).toBeLessThan(3.3);
  });
});

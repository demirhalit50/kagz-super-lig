import { describe, expect, it } from "vitest";
import { simulateMatch } from "./simulate";
import { makeBalancedTeams } from "./test-helpers";
import type { EngineTeam, MatchResult } from "./types";

/**
 * Basın toplantısı morali (GAME_DESIGN › Basın toplantısı): o maçta bütün özelliklere eklenen
 * değer. Motor basın toplantısını tanımaz; sunucu kilitte hesaplayıp girdiye yazar.
 */
const ON = { recordFrames: false, substitutions: true } as const;
const teams = makeBalancedTeams("morale", 12);
const withMorale = (team: EngineTeam, moraleBonus: number): EngineTeam => ({
  ...team,
  moraleBonus,
});
const outcome = (r: MatchResult) => ({ score: r.score, stats: r.stats, events: r.events.length });
const pair = (i: number): [EngineTeam, EngineTeam] => {
  const h = i % 12;
  return [teams[h]!, teams[(h + 1 + (Math.floor(i / 12) % 11)) % 12]!];
};

/** Morali değişen takımın maç başına puanı (ev sahibi / deplasman dönüşümlü). */
function points(bonus: number, n: number): number {
  let total = 0;
  for (let i = 0; i < n; i++) {
    const [home, away] = pair(i);
    const atHome = i % 2 === 0;
    const r = simulateMatch(
      atHome ? withMorale(home, bonus) : home,
      atHome ? away : withMorale(away, bonus),
      `moral:${i}`,
      ON,
    );
    const mine = atHome ? r.score.home : r.score.away;
    const theirs = atHome ? r.score.away : r.score.home;
    total += mine > theirs ? 3 : mine === theirs ? 1 : 0;
  }
  return total / n;
}

describe("basın toplantısı morali", () => {
  it("moral yoksa ya da 0'sa maç birebir aynı", () => {
    for (let i = 0; i < 20; i++) {
      const [home, away] = pair(i);
      const base = simulateMatch(home, away, `moral:${i}`, ON);
      const zero = simulateMatch(withMorale(home, 0), withMorale(away, 0), `moral:${i}`, ON);
      expect(outcome(zero)).toEqual(outcome(base));
    }
  });

  it("moral maçı değiştirir; yüksek moral daha çok puan getirir (ölçüm)", () => {
    const [home, away] = pair(0);
    const base = simulateMatch(home, away, "moral:fark", ON);
    const high = simulateMatch(withMorale(home, 0.25), away, "moral:fark", ON);
    expect(outcome(high)).not.toEqual(outcome(base));

    // Küçük etki (±0,25) gürültüde kaybolur; yön, büyük değerle ölçülür. Sınır ±2'dir.
    const n = 240;
    const up = points(2, n);
    const down = points(-2, n);
    expect(up).toBeGreaterThan(down + 0.3);
    // Kupa ateşi moralle toplanır: +1 moral + 1 ateş, +2 moralle aynı maçı verir.
    const [h, a] = pair(3);
    const sum = simulateMatch({ ...h, moraleBonus: 1, underdogBonus: 1 }, a, "moral:toplam", ON);
    const two = simulateMatch(withMorale(h, 2), a, "moral:toplam", ON);
    expect(outcome(sum)).toEqual(outcome(two));
    // Sınırın üstündeki değer sınırda kalır.
    expect(points(9, 40)).toBe(points(2, 40));
  });
});

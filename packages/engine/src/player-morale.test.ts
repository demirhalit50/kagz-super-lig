import { describe, expect, it } from "vitest";
import { simulateMatch } from "./simulate";
import { moraleLevel } from "./team";
import { makeBalancedTeams } from "./test-helpers";
import { DEFAULT_ENGINE_CONFIG, type EngineTeam, type MatchResult } from "./types";

/**
 * Oyuncu morali (GAME_DESIGN › Oyuncu morali; motor 0.38.0): sunucu son maçlardan −2…+2 seviye
 * hesaplar, kilitte dondurur. Her seviye bütün özelliklere `moraleEffect` ekler (varsayılan 0,25:
 * çok yüksek moral +0,5). Moralsiz (eski) girdiler değişmeden oynar; etki kimliğe bağlı değildir.
 */
const ON = { recordFrames: false, substitutions: true } as const;
const teams = makeBalancedTeams("player-morale", 12);

/** Bütün oyuncuları kişiliksiz ve verilen moralde (yoksa moralsiz) takım. */
const withMorale = (team: EngineTeam, morale?: number): EngineTeam => ({
  ...team,
  players: team.players.map(({ personality: _p, morale: _m, ...p }) => ({
    ...p,
    ...(morale !== undefined ? { morale } : {}),
  })),
});
const A = withMorale(teams[0]!);
const B = withMorale(teams[1]!);
const outcome = (r: MatchResult) => ({
  score: r.score,
  stats: r.stats,
  events: r.events.length,
  condition: r.condition,
});

describe("oyuncu morali", () => {
  it("varsayılan etki seviye başına 0,25; seviye −2…+2 aralığına yuvarlanır", () => {
    expect(DEFAULT_ENGINE_CONFIG.moraleEffect).toBe(0.25);
    expect(moraleLevel({})).toBe(0);
    expect(moraleLevel({ morale: 1 })).toBe(1);
    expect(moraleLevel({ morale: 5 })).toBe(2);
    expect(moraleLevel({ morale: -9 })).toBe(-2);
  });

  it("normal moral (0) ya da moralin yokluğu maçı değiştirmez", () => {
    for (let i = 0; i < 6; i++) {
      const seed = `moral:normal:${i}`;
      expect(outcome(simulateMatch(withMorale(A, 0), B, seed, ON))).toEqual(
        outcome(simulateMatch(A, B, seed, ON)),
      );
    }
  });

  it("her seviye bütün özelliklere moraleEffect ekler: basın toplantısı moraliyle aynı etki", () => {
    for (let i = 0; i < 6; i++) {
      const seed = `moral:esit:${i}`;
      // Yüksek moral (+1 × 0,25) = basın toplantısında yüksek moral (+0,25).
      expect(outcome(simulateMatch(withMorale(A, 1), B, seed, ON))).toEqual(
        outcome(simulateMatch({ ...A, moraleBonus: 0.25 }, B, seed, ON)),
      );
      // Çok düşük moral (−2 × 0,25) = −0,5.
      expect(outcome(simulateMatch(withMorale(A, -2), B, seed, ON))).toEqual(
        outcome(simulateMatch({ ...A, moraleBonus: -0.5 }, B, seed, ON)),
      );
      // Basın toplantısıyla toplanır.
      expect(
        outcome(simulateMatch({ ...withMorale(A, 2), moraleBonus: 0.25 }, B, seed, ON)),
      ).toEqual(outcome(simulateMatch({ ...A, moraleBonus: 0.75 }, B, seed, ON)));
    }
  });

  it("etki ayardan gelir: moraleEffect 0 iken moral etkisizdir", () => {
    const off = { ...ON, moraleEffect: 0 };
    const half = { ...ON, moraleEffect: 0.5 };
    for (let i = 0; i < 4; i++) {
      const seed = `moral:ayar:${i}`;
      expect(outcome(simulateMatch(withMorale(A, 2), B, seed, off))).toEqual(
        outcome(simulateMatch(A, B, seed, off)),
      );
      expect(outcome(simulateMatch(withMorale(A, 1), B, seed, half))).toEqual(
        outcome(simulateMatch({ ...A, moraleBonus: 0.5 }, B, seed, half)),
      );
    }
    expect(outcome(simulateMatch(withMorale(A, 2), B, "moral:ayar:fark", ON))).not.toEqual(
      outcome(simulateMatch(A, B, "moral:ayar:fark", ON)),
    );
  });

  it("yüksek morallü takım aynı rakibe karşı daha çok puan toplar", () => {
    let high = 0;
    let low = 0;
    const points = (r: MatchResult) =>
      r.score.home > r.score.away ? 3 : r.score.home === r.score.away ? 1 : 0;
    for (let i = 0; i < 150; i++) {
      const seed = `moral:fark:${i}`;
      high += points(simulateMatch(withMorale(A, 2), B, seed, { recordFrames: false }));
      low += points(simulateMatch(withMorale(A, -2), B, seed, { recordFrames: false }));
    }
    expect(high).toBeGreaterThan(low);
  });
});

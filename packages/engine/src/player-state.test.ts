import { ConditionSampleSchema, MatchReplaySchema, type TeamInstructions } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { simulateMatch } from "./simulate";
import { makeBalancedTeams } from "./test-helpers";
import type { EnginePlayer, EngineTeam, MatchResult } from "./types";

/**
 * Oyuncu durumu maç düzeyinde: kondisyon çıktısı, maça giriş kondisyonu, günün formu.
 * İstatistiksel karşılaştırmalar aynı seed kümesiyle oynanır; sonuçlar deterministiktir.
 */

const [A, B] = makeBalancedTeams("player-state", 2) as [EngineTeam, EngineTeam];
const N = 150;

const mapPlayers = (team: EngineTeam, f: (p: EnginePlayer) => EnginePlayer): EngineTeam => ({
  ...team,
  players: team.players.map(f),
});
const withInstructions = (team: EngineTeam, over: Partial<TeamInstructions>): EngineTeam => ({
  ...team,
  tactic: { ...team.tactic, instructions: { ...team.tactic.instructions, ...over } },
});

function points(home: EngineTeam, label: string, n = N): number {
  let pts = 0;
  for (let i = 0; i < n; i++) {
    const r = simulateMatch(home, B, `state:${label}:${i}`, { recordFrames: false });
    pts += r.score.home > r.score.away ? 3 : r.score.home === r.score.away ? 1 : 0;
  }
  return pts / n;
}

const finalAverage = (r: MatchResult, side: "home" | "away") => {
  const last = r.condition.at(-1)!;
  return last[side].slice(1).reduce((s, v) => s + v, 0) / 10;
};

describe("oyuncu durumu", () => {
  const result = simulateMatch(A, B, "state-shape", { recordFrames: false });

  it("geçen dakika başına (eklenen süre dahil) 11+11 kondisyon üretir; shared şemasına ve MatchReplay'e uyar", () => {
    // Örnekler geçen dakikayladır: 0'dan maç sonuna (90 + iki devrenin eklenen süresi).
    const end = result.events.at(-1)!.t;
    expect(end).toBeGreaterThan(90 * 60);
    expect(result.condition).toHaveLength(end / 60 + 1);
    result.condition.forEach((s, minute) => {
      expect(s.minute).toBe(minute);
      ConditionSampleSchema.parse(s);
      for (const v of [...s.home, ...s.away]) expect(Number.isInteger(v)).toBe(true);
    });
    expect(() =>
      MatchReplaySchema.parse({
        fixtureId: "f1",
        frameInterval: 0.5,
        frames: [],
        condition: result.condition,
      }),
    ).not.toThrow();
  });

  it("kondisyon maç boyunca azalır; kaleci saha oyuncularından az yorulur", () => {
    for (const side of ["home", "away"] as const) {
      for (let slot = 0; slot < 11; slot++) {
        for (let m = 1; m < result.condition.length; m++) {
          expect(result.condition[m]![side][slot]).toBeLessThanOrEqual(
            result.condition[m - 1]![side][slot]!,
          );
        }
      }
      const last = result.condition.at(-1)![side];
      expect(result.condition[0]![side].every((v) => v === 100)).toBe(true);
      expect(last[0]).toBeGreaterThan(Math.max(...last.slice(1)));
    }
  });

  it("maça giriş kondisyonu girdisi ilk dakikada görünür", () => {
    const tiredA = mapPlayers(A, (p) => ({ ...p, condition: 80 }));
    const r = simulateMatch(tiredA, B, "state-start", { recordFrames: false });
    expect(r.condition[0]!.home.every((v) => v === 80)).toBe(true);
    expect(r.condition[0]!.away.every((v) => v === 100)).toBe(true);
  });

  it("yoğun pres ve yaş kondisyonu daha hızlı bitirir (GAME_DESIGN: yaşla ve presle hızlanır)", () => {
    const seed = "state-drain";
    const press5 = simulateMatch(withInstructions(A, { pressing: 5 }), B, seed, {
      recordFrames: false,
    });
    const press1 = simulateMatch(withInstructions(A, { pressing: 1 }), B, seed, {
      recordFrames: false,
    });
    expect(finalAverage(press5, "home")).toBeLessThan(finalAverage(press1, "home") - 10);
    const old = simulateMatch(
      mapPlayers(A, (p) => ({ ...p, age: 34 })),
      B,
      seed,
      { recordFrames: false },
    );
    const young = simulateMatch(
      mapPlayers(A, (p) => ({ ...p, age: 24 })),
      B,
      seed,
      { recordFrames: false },
    );
    expect(finalAverage(old, "home")).toBeLessThan(finalAverage(young, "home"));
  });

  it("günün formu sonucu etkiler: herkes çok iyi formdaysa daha çok puan", () => {
    const good = points(
      mapPlayers(A, (p) => ({ ...p, form: 2 })),
      "form",
    );
    const bad = points(
      mapPlayers(A, (p) => ({ ...p, form: -2 })),
      "form",
    );
    expect(good).toBeGreaterThan(bad + 0.3);
  });

  it("yorgun başlayan takım daha az puan toplar", () => {
    // Etki ~0,2 puan/maç; 300 maç gürültüyü yeterince azaltır.
    const fresh = points(A, "tired", 300);
    const tired = points(
      mapPlayers(A, (p) => ({ ...p, condition: 45 })),
      "tired",
      300,
    );
    expect(tired).toBeLessThan(fresh - 0.1);
  });
});

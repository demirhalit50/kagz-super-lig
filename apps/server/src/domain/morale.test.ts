import { describe, expect, it } from "vitest";
import { SETTINGS } from "../settings/defaults";
import { moraleEffectOf, moraleLevelOf, nextMorale, type MoraleMatch } from "./morale";

const rules = {
  levels: SETTINGS["morale.levels"].default,
  changes: SETTINGS["morale.changes"].default,
  personality: SETTINGS["morale.personality"].default,
};
const bench: MoraleMatch = {
  result: "draw",
  derby: false,
  started: false,
  rating: null,
  wantsPlayingTime: false,
  contractEnding: false,
};

describe("oyuncu morali (GAME_DESIGN › Oyuncu morali)", () => {
  it("varsayılanlar: etki seviye başına 0,25; yüksek 2, çok yüksek 6, sınır ±10", () => {
    expect(SETTINGS["morale.effect"].default).toBe(0.25);
    expect(rules.levels).toEqual({ high: 2, veryHigh: 6, max: 10 });
    expect(rules.changes.settle).toBe(0.35);
  });

  it("puandan seviye ve etki", () => {
    const cases: [number, number][] = [
      [0, 0],
      [1.99, 0],
      [-1.99, 0],
      [2, 1],
      [5.99, 1],
      [6, 2],
      [10, 2],
      [-2, -1],
      [-6, -2],
    ];
    for (const [points, level] of cases) expect(moraleLevelOf(points, rules.levels)).toBe(level);
    expect(Object.is(moraleLevelOf(-1, rules.levels), -0)).toBe(false);
    expect(moraleEffectOf(2, 0.25)).toBe(0.5);
    expect(moraleEffectOf(-1, 0.25)).toBe(-0.25);
    expect(Object.is(moraleEffectOf(0, 0.25), 0)).toBe(true);
  });

  it("galibiyet, ilk 11 ve iyi maç puanı; değişimler nedenleriyle yazılır", () => {
    const next = nextMorale(
      0,
      "standard",
      { ...bench, result: "win", started: true, rating: 7.8 },
      rules,
    );
    expect(next.points).toBe(3.5);
    expect(next.reasons).toEqual([
      { kind: "win", delta: 2 },
      { kind: "started", delta: 0.5 },
      { kind: "goodRating", delta: 1 },
    ]);
  });

  it("mağlubiyet, kötü puan, süre isteme ve sözleşme düşürür; beraberlik etkisizdir", () => {
    expect(nextMorale(0, "standard", bench, rules)).toEqual({ points: 0, reasons: [] });
    const next = nextMorale(
      0,
      "standard",
      { ...bench, result: "loss", rating: 5.9, wantsPlayingTime: true, contractEnding: true },
      rules,
    );
    expect(next.reasons).toEqual([
      { kind: "loss", delta: -2 },
      { kind: "wantsPlayingTime", delta: -1.5 },
      { kind: "badRating", delta: -1 },
      { kind: "contractEnding", delta: -0.5 },
    ]);
    expect(next.points).toBe(-5);
    // Arada kalan puan etkisiz.
    expect(nextMorale(0, "standard", { ...bench, rating: 6.6 }, rules).reasons).toEqual([]);
  });

  it("derbi sonucu daha güçlü; hırslı mağlubiyette daha çok düşer", () => {
    expect(
      nextMorale(0, "standard", { ...bench, result: "win", derby: true }, rules).reasons,
    ).toEqual([{ kind: "derbyWin", delta: 3 }]);
    expect(
      nextMorale(0, "ambitious", { ...bench, result: "loss", derby: true }, rules).points,
    ).toBe(-4.5);
    // Hırslının galibiyeti normal.
    expect(nextMorale(0, "ambitious", { ...bench, result: "win" }, rules).points).toBe(2);
  });

  it("profesyonel yarı, medya düşkünü iki kat değişir; normale dönüş herkeste aynı", () => {
    const m = { ...bench, result: "win" as const, started: true };
    expect(nextMorale(0, "professional", m, rules).points).toBe(1.25);
    expect(nextMorale(0, "mediaDarling", m, rules).points).toBe(5);
    expect(nextMorale(0, "lazy", m, rules).points).toBe(2.5);
    for (const p of ["standard", "professional", "mediaDarling"] as const) {
      expect(nextMorale(4, p, bench, rules)).toEqual({
        points: 2.6,
        reasons: [{ kind: "settle", delta: -1.4 }],
      });
    }
  });

  it("puan ±10 ile sınırlı; seri bitince moral normale döner (kartopu yok)", () => {
    let points = 0;
    const win = { ...bench, result: "win" as const, started: true, rating: 8 };
    for (let i = 0; i < 20; i++) points = nextMorale(points, "mediaDarling", win, rules).points;
    expect(points).toBe(10);
    // Hep kazanan standart ilk 11 oyuncusu dengeye oturur: (2 + 0,5) / 0,35 ≈ 7,1.
    points = 0;
    const plain = { ...bench, result: "win" as const, started: true };
    for (let i = 0; i < 30; i++) points = nextMorale(points, "standard", plain, rules).points;
    expect(points).toBeCloseTo(7.14, 1);
    // Hep kaybeden yedek "düşük"te kalır, "çok düşük"e inmez.
    points = 0;
    for (let i = 0; i < 30; i++) {
      points = nextMorale(points, "standard", { ...bench, result: "loss" }, rules).points;
    }
    expect(moraleLevelOf(points, rules.levels)).toBe(-1);
    // Seri bitince birkaç beraberlikte normale iner.
    for (let i = 0; i < 4; i++) points = nextMorale(points, "standard", bench, rules).points;
    expect(moraleLevelOf(points, rules.levels)).toBe(0);
  });
});

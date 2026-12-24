import { describe, expect, it } from "vitest";
import { MODEL } from "./model";
import {
  haste,
  highPressWin,
  highRegainChance,
  pressBeatenChance,
  pressureChoice,
  pressureLevel,
  pressureShot,
  standOffChoice,
  standOffEntry,
  type PressureInput,
} from "./pressure";
import { simulateMatch } from "./simulate";
import { makeBalancedTeams } from "./test-helpers";
import type { MatchResult } from "./types";

/**
 * Defans ve pres (motor 0.58.0, Burak isteği; öneri): ceza sahasında baskı artar, yoğun pres topu
 * önde kapar ama geçilirse açık şut verir, karşılayan takım dıştan şut ve orta yer.
 */

const input = (over: Partial<PressureInput> = {}): PressureInput => ({
  box: true,
  pressing: 3,
  reading: 0,
  quality: 1,
  beaten: false,
  s: 1,
  ...over,
});
/** Baskı düzeylerinin payı: [boş, yanında, dibinde]. */
const shares = (over: Partial<PressureInput> = {}) => {
  const n = [0, 0, 0];
  for (let i = 0; i < 1000; i++) n[pressureLevel(input(over), (i + 0.5) / 1000)]! += 1 / 1000;
  return n;
};

describe("baskı düzeyi", () => {
  it("dengede taban oranlar; adam geçildiyse ya da pres kırıldıysa oyuncu boş", () => {
    const base = shares();
    expect(base[2]).toBeCloseTo(MODEL.pressure.box.tight, 2);
    expect(base[0]).toBeCloseTo(MODEL.pressure.box.free, 2);
    for (const open of [shares({ quality: 2 }), shares({ beaten: true })]) {
      expect(open[0]).toBeGreaterThan(1.8 * base[0]!);
      expect(open[2]).toBeLessThan(base[2]! / 1.8);
    }
  });

  it("karşılayan takım ceza sahasında kalabalık, dışarıda şutöre çıkmaz; pres tersi", () => {
    expect(shares({ pressing: 1 })[2]).toBeGreaterThan(shares()[2]!);
    expect(shares({ pressing: 5 })[2]).toBeCloseTo(shares()[2]!, 2);
    const outside = (pressing: number) => shares({ box: false, pressing })[2]!;
    expect(outside(1)).toBeLessThan(outside(3));
    expect(outside(5)).toBeGreaterThan(outside(3));
    // Taktik gücü 0: talimat fark etmez, temel baskı kalır.
    expect(shares({ pressing: 1, s: 0 })).toEqual(shares({ s: 0 }));
  });

  it("dibinde rakip olan sürmez, şutu kötü ve daha çok bloklanır; boş kalan vurur", () => {
    expect(pressureChoice(2, "dribble")).toBeLessThan(0.5);
    expect(pressureChoice(2, "pass")).toBeGreaterThan(1);
    expect(pressureChoice(0, "shot")).toBeGreaterThan(1);
    expect(pressureShot(2).xg).toBeLessThan(pressureShot(1).xg);
    expect(pressureShot(0).xg).toBeGreaterThan(pressureShot(1).xg);
    expect(pressureShot(2).block).toBeGreaterThan(3 * pressureShot(0).block);
  });
});

describe("pres ve karşılama kuralları", () => {
  it("dengede ve altında pres etkisi yok; karşılama etkisi dengede ve üstünde yok", () => {
    for (const p of [1, 2, 3]) {
      expect(highPressWin(p, 1, 1)).toBe(1);
      expect(highRegainChance(p, 1, 1)).toBe(0);
      expect(pressBeatenChance(p, "dribble", 5, 1, 1)).toBe(0);
    }
    for (const p of [3, 4, 5]) expect(standOffEntry(p, 1, 1)).toBe(1);
    // Alçak blok, içeri kısa pasla girmek isteyen takıma en çok kapanır.
    expect(standOffEntry(1, 3, 1)).toBeLessThan(1);
    expect(standOffEntry(1, 1, 1)).toBeLessThan(standOffEntry(1, 3, 1));
    expect(standOffEntry(1, 5, 1)).toBe(standOffEntry(1, 3, 1));
    expect(standOffChoice(3, 3, "shot", 1)).toBe(1);
    expect(standOffChoice(1, 3, "shot", 1)).toBeGreaterThan(1);
    expect(standOffChoice(1, 4, "shot", 1)).toBe(1);
    // Sabırlı rakip dıştan vurmaya zorlanmaz, aceleci daha çok vurur; prese karşı tempo fark etmez.
    expect(standOffChoice(1, 3, "shot", 1, haste(1))).toBe(1);
    expect(standOffChoice(1, 3, "shot", 1, haste(5))).toBeGreaterThan(
      standOffChoice(1, 3, "shot", 1),
    );
    expect(standOffChoice(5, 3, "shot", 1, haste(5))).toBe(standOffChoice(5, 3, "shot", 1));
  });

  it("çalım presi pastan çok kırar; becerikli rakibe ve yorgun prese karşı daha sık", () => {
    const beaten = (by: "pass" | "dribble", skill: number, fresh: number) =>
      pressBeatenChance(5, by, skill, fresh, 1);
    expect(beaten("dribble", 0, 1)).toBeGreaterThan(2 * beaten("pass", 0, 1));
    expect(beaten("pass", 4, 1)).toBeGreaterThan(beaten("pass", 0, 1));
    expect(beaten("pass", 0, 0.3)).toBeGreaterThan(beaten("pass", 0, 1));
  });
});

describe("maçta pres ve karşılama", () => {
  /** Ev sahibi pres yapar ya da karşılar; deplasman dengeli. Rakibin şutları ve kapılan toplar. */
  const play = (pressing: number, matches: number) => {
    const [A, B] = makeBalancedTeams("press", 2);
    const { tactic } = A!;
    const instructions = { ...tactic.instructions, pressing } as typeof tactic.instructions;
    const home = { ...A!, tactic: { ...tactic, instructions } };
    let high = 0;
    let wins = 0;
    let shots = 0;
    let xg = 0;
    let crosses = 0;
    for (let i = 0; i < matches; i++) {
      const r: MatchResult = simulateMatch(home, B!, `press-${i}`, { recordFrames: false });
      shots += r.stats.shots.away;
      xg += r.stats.xg!.away;
      for (const e of r.events) {
        if (e.side === "away" && e.type === "cross") crosses++;
        if (e.side !== "home" || (e.type !== "tackle" && e.type !== "interception")) continue;
        wins++;
        if (e.snapshot!.ball[0] > 525) high++;
      }
    }
    return { high: high / wins, xgPerShot: xg / shots, shots, crosses };
  };

  it("pres topu önde kapar ve az şut verir, ama verdiği şut daha tehlikelidir", () => {
    const press = play(5, 160);
    const stand = play(1, 160);
    expect(press.high).toBeGreaterThan(stand.high + 0.02);
    expect(press.shots).toBeLessThan(stand.shots);
    expect(press.crosses).toBeLessThan(stand.crosses);
    expect(press.xgPerShot).toBeGreaterThan(stand.xgPerShot * 1.06);
  });
});

describe("ekranda savunma (yalnızca konumlar)", () => {
  it("ceza sahasında vuran oyuncuya bir savunmacı çıkar, ikincisi yakından örter", () => {
    const [A, B] = makeBalancedTeams("press-view", 2);
    const first: number[] = [];
    const second: number[] = [];
    for (let i = 0; i < 12; i++) {
      const r = simulateMatch(A!, B!, `press-view-${i}`, {});
      for (const e of r.events) {
        if (e.type !== "shot" || (e.shotKind ?? "foot") !== "foot") continue;
        const f = r.frames.find((q) => q.t >= e.t)!;
        const goal = e.side === "home" ? 1050 : 0;
        if (Math.abs(f.ball[0] - goal) > 165 || Math.abs(f.ball[1] - 340) > 200) continue;
        const d = e.side === "home" ? f.away : f.home;
        const gaps = Array.from({ length: 10 }, (_, k) =>
          Math.hypot(d[2 * k + 2]! - f.ball[0], d[2 * k + 3]! - f.ball[1]),
        ).sort((a, b) => a - b);
        first.push(gaps[0]! / 10);
        second.push(gaps[1]! / 10);
      }
    }
    // Aynı 24 maçta: vuruş anında savunmacısı 1,5 m içinde olan şut 0.57.0'da %14, ikinci
    // savunmacısı 4,5 m içinde olan %15'ti. Sınırlar eski ile yeni ölçümün arasındadır.
    const share = (v: number[], limit: number) => v.filter((x) => x < limit).length / v.length;
    expect(share(first, 1.5)).toBeGreaterThan(0.19);
    expect(share(second, 4.5)).toBeGreaterThan(0.22);
  }, 120_000);
});

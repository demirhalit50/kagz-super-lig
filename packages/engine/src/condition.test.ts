import { MATCH_CONDITION, expectedConditionFactor, type Attributes } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import {
  drainPerMinute,
  effectiveAttributes,
  formLevel,
  matchLevelShift,
  moraleAfterGoal,
  moraleDecay,
  startingCondition,
  tiredness,
} from "./condition";
import { MODEL } from "./model";
import type { EnginePlayer } from "./types";

const attrs = (v = 10, stamina = 10): Attributes => ({
  technical: {
    passing: v,
    shooting: v,
    dribbling: v,
    crossing: v,
    firstTouch: v,
    heading: v,
    tackling: v,
  },
  mental: { vision: v, positioning: v, decisions: v, composure: v, workRate: v },
  physical: { pace: v, stamina, strength: v, agility: v },
  goalkeeping: { reflexes: v, gkPositioning: v, handling: v, rushingOut: v },
});

const player = (over: Partial<EnginePlayer> = {}): EnginePlayer => ({
  id: "p",
  name: "Oyuncu",
  shirtNumber: 8,
  position: "CM",
  age: 25,
  attributes: attrs(),
  ...over,
});

const values = (a: Attributes) => Object.values(a).flatMap((g) => Object.values(g) as number[]);

describe("maç içi kondisyon", () => {
  it("düşük kondisyon özelliği, yaş ve yoğun pres kaybı hızlandırır; kaleci az yorulur", () => {
    const base = drainPerMinute(player(), false, 3);
    expect(drainPerMinute(player({ attributes: attrs(10, 5) }), false, 3)).toBeGreaterThan(base);
    expect(drainPerMinute(player({ attributes: attrs(10, 17) }), false, 3)).toBeLessThan(base);
    expect(drainPerMinute(player({ age: 33 }), false, 3)).toBeGreaterThan(base);
    expect(drainPerMinute(player({ age: 22 }), false, 3)).toBe(base);
    expect(drainPerMinute(player(), false, 5)).toBeGreaterThan(base);
    expect(drainPerMinute(player(), false, 1)).toBeLessThan(base);
    expect(drainPerMinute(player(), true, 5)).toBeLessThan(base);
  });

  it("yorgunluk eşiğin üstünde 0, altında artar, 0 kondisyonda 1", () => {
    const t = MODEL.condition.threshold;
    expect(tiredness(100)).toBe(0);
    expect(tiredness(t)).toBe(0);
    expect(tiredness(t - 15)).toBeGreaterThan(0);
    expect(tiredness(40)).toBeGreaterThan(tiredness(60));
    expect(tiredness(0)).toBe(1);
  });

  it("yorgun oyuncunun özellikleri düşer; fiziksel özellikler daha çok", () => {
    const fresh = effectiveAttributes(attrs(15), 0, 100);
    const tired = effectiveAttributes(attrs(15), 0, 45);
    expect(fresh).toEqual(attrs(15));
    expect(tired.physical.pace).toBeLessThan(15);
    expect(tired.technical.passing).toBeLessThan(15);
    expect(15 - tired.physical.pace).toBeGreaterThan(15 - tired.technical.passing);
  });

  it("shared'daki kopya (web, otomatik doldur) motorun sayılarıyla ve yorgunluk kuralıyla aynı", () => {
    const C = MODEL.condition;
    expect(MATCH_CONDITION).toEqual({
      drainPerMinute: C.drainPerMinute,
      keeperDrainPerMinute: C.keeperDrainPerMinute,
      floor: C.floor,
      threshold: C.threshold,
      physicalLoss: C.physicalLoss,
      otherLoss: C.otherLoss,
    });
    for (const keeper of [false, true]) {
      const drain = (keeper ? C.keeperDrainPerMinute : C.drainPerMinute) * 90;
      for (let entry = 0; entry <= 100; entry += 5) {
        const middle = Math.max(C.floor, entry - drain / 2);
        const engine = 1 - (tiredness(middle) * (C.physicalLoss + C.otherLoss)) / 2;
        expect(expectedConditionFactor(entry, keeper)).toBeCloseTo(engine, 10);
      }
    }
  });

  it("maça giriş kondisyonu: girdi yoksa 100, 0–100 dışına çıkmaz", () => {
    expect(startingCondition(player())).toBe(100);
    expect(startingCondition(player({ condition: 82 }))).toBe(82);
    expect(startingCondition(player({ condition: 140 }))).toBe(100);
  });
});

describe("günün formu (GAME_DESIGN › Oyuncu durumu)", () => {
  it("seviye başına yarım puan; çok iyi +1, çok kötü −1", () => {
    expect(values(effectiveAttributes(attrs(10), 2, 100)).every((v) => v === 11)).toBe(true);
    expect(values(effectiveAttributes(attrs(10), 1, 100)).every((v) => v === 10.5)).toBe(true);
    expect(values(effectiveAttributes(attrs(10), -2, 100)).every((v) => v === 9)).toBe(true);
  });

  it("özellikler 1–20 dışına çıkmaz", () => {
    expect(values(effectiveAttributes(attrs(20, 20), 2, 100)).every((v) => v === 20)).toBe(true);
    expect(values(effectiveAttributes(attrs(1, 1), -2, 0)).every((v) => v >= 1)).toBe(true);
  });

  it("seviye −2…+2 tamsayı; girdi yoksa normal", () => {
    expect(formLevel(player())).toBe(0);
    expect(formLevel(player({ form: 5 }))).toBe(2);
    expect(formLevel(player({ form: -3 }))).toBe(-2);
    expect(formLevel(player({ form: 0.6 }))).toBe(1);
  });
});

describe("ara puanlar (GAME_DESIGN › Oyuncu modeli › Ara puanlar)", () => {
  it("0,2 adımlı özellik olduğu gibi sayılır: yuvarlanmaz, form ve kayma üstüne eklenir", () => {
    expect(values(effectiveAttributes(attrs(14.4, 14.4), 0, 100)).every((v) => v === 14.4)).toBe(
      true,
    );
    const formed = values(effectiveAttributes(attrs(14.4, 14.4), 1, 100));
    expect(formed.every((v) => Math.abs(v - 14.9) < 1e-9)).toBe(true);
    // Ara puanlı kadro tam puanlısından güçlüdür: her özellikte aradaki fark kadar.
    const whole = values(effectiveAttributes(attrs(14, 14), 0, 100));
    const stepped = values(effectiveAttributes(attrs(14.8, 14.8), 0, 100));
    stepped.forEach((v, i) => expect(v - whole[i]!).toBeCloseTo(0.8, 9));
  });

  it("maç seviyesi kayması ara puanları da sayar", () => {
    const lineup = (v: number) =>
      Array.from({ length: 11 }, () => player({ attributes: attrs(v, v) }));
    const whole = matchLevelShift([lineup(14), lineup(14)]);
    const stepped = matchLevelShift([lineup(14.4), lineup(14.4)]);
    expect(stepped.outfield - whole.outfield).toBeCloseTo(0.4, 2);
    expect(stepped.keeper - whole.keeper).toBeCloseTo(0.4, 2);
  });
});

describe("maç içi moral", () => {
  it("gol atınca yükselir, yiyince düşer, sınırlar içinde kalır ve zamanla dengeye döner", () => {
    expect(moraleAfterGoal(0, true)).toBeGreaterThan(0);
    expect(moraleAfterGoal(0, false)).toBeLessThan(0);
    let m = 0;
    for (let i = 0; i < 50; i++) m = moraleAfterGoal(m, true);
    expect(m).toBe(MODEL.morale.max);
    expect(Math.abs(moraleDecay(0.5))).toBeLessThan(0.5);
    expect(moraleDecay(-0.5)).toBeGreaterThan(-0.5);
  });
});

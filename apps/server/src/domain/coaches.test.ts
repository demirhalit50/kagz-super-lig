import { Rng } from "@kagz/engine";
import { COACH_ATTRIBUTES, CoachAttributesSchema, coachProfile } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { SETTINGS } from "../settings/defaults";
import {
  coachAverage,
  coachBaseAverage,
  coachBasePrice,
  coachLevel,
  coachSalary,
  generateCoach,
  generateCoachAtLevel,
  shortlistLevel,
} from "./coaches";

const RULES = SETTINGS["coach.generator"].default;
const SALARY = SETTINGS["coach.salary"].default;

describe("antrenör üretimi", () => {
  it("2 güçlü, 1 zayıf yön belirgindir; özellikler 1–20, yaş aralıkta", () => {
    const rng = new Rng("antrenor-uretimi");
    const strongCounts = new Map<string, number>();
    for (let i = 0; i < 300; i++) {
      const coach = generateCoach(rng, RULES);
      expect(CoachAttributesSchema.safeParse(coach.attributes).success).toBe(true);
      expect(coach.age).toBeGreaterThanOrEqual(RULES.ageMin);
      expect(coach.age).toBeLessThanOrEqual(RULES.ageMax);
      // Seviye ne olursa olsun sıra korunur: iki güçlü yön > üç orta özellik > zayıf yön.
      const values = COACH_ATTRIBUTES.map((k) => coach.attributes[k]).sort((a, b) => b - a);
      expect(values[1]).toBeGreaterThan(values[2]!);
      expect(values[4]).toBeGreaterThan(values[5]!);
      // Güçlü yönler en az orta bir antrenörün ortası kadardır; zayıf yön onun güçlüsüne varmaz.
      expect(values[1]).toBeGreaterThanOrEqual(RULES.strongMin - RULES.levelSpread);
      expect(values[5]).toBeLessThanOrEqual(RULES.weakMax + RULES.levelSpread);
      for (const key of coachProfile(coach.attributes).strengths) {
        strongCounts.set(key, (strongCounts.get(key) ?? 0) + 1);
      }
    }
    // Her özellik güçlü yön olarak çıkabilir (300 antrenörde beklenen 100'er).
    for (const key of COACH_ATTRIBUTES) expect(strongCounts.get(key) ?? 0).toBeGreaterThan(60);
  });

  it("genel seviye antrenörden antrenöre değişir: çoğu orta, birkaçı çok iyi ya da zayıf", () => {
    const rng = new Rng("antrenor-seviyesi");
    const levels = new Map<number, number>();
    for (let i = 0; i < 4900; i++) {
      const level = coachLevel(rng, RULES.levelSpread);
      levels.set(level, (levels.get(level) ?? 0) + 1);
    }
    expect([...levels.keys()].sort((a, b) => a - b)).toEqual([-3, -2, -1, 0, 1, 2, 3]);
    // Orta seviye en sık, uçlar seyrek (iki zarın ortalaması; +3 için beklenen 3/49 ≈ %6).
    expect(levels.get(0)!).toBeGreaterThan(levels.get(2)!);
    expect(levels.get(2)!).toBeGreaterThan(levels.get(3)!);
    expect(levels.get(3)! / 4900).toBeGreaterThan(0.03);
    expect(levels.get(3)! / 4900).toBeLessThan(0.1);

    const coaches = Array.from({ length: 400 }, () => generateCoach(rng, RULES));
    const averages = coaches.map((c) => coachAverage(c.attributes));
    const salaries = coaches.map((c) => coachSalary(c.attributes, SALARY));
    expect(Math.min(...averages)).toBeLessThan(8.5);
    expect(Math.max(...averages)).toBeGreaterThan(14.5);
    // Maaş yeteneği izler: en iyi antrenör en zayıfın en az üç katını alır.
    expect(Math.max(...salaries) / Math.min(...salaries)).toBeGreaterThan(3);
    const sorted = [...salaries].sort((a, b) => a - b);
    console.log(
      `Antrenör maaşları (400 antrenör, bin €): en düşük ${sorted[0]! / 1000}, ` +
        `%10 ${sorted[40]! / 1000}, ortanca ${sorted[200]! / 1000}, ` +
        `%90 ${sorted[360]! / 1000}, en yüksek ${sorted[399]! / 1000}; ` +
        `ortalama özellik ${Math.min(...averages).toFixed(1)}–${Math.max(...averages).toFixed(1)}`,
    );
  });

  it("seviye farkı kapalıyken (0) herkes aynı aralıklardan çıkar", () => {
    const rng = new Rng("duz");
    for (let i = 0; i < 100; i++) {
      const coach = generateCoach(rng, { ...RULES, levelSpread: 0 });
      const values = COACH_ATTRIBUTES.map((k) => coach.attributes[k]).sort((a, b) => b - a);
      expect(values[1]).toBeGreaterThanOrEqual(RULES.strongMin);
      expect(values[5]).toBeLessThanOrEqual(RULES.weakMax);
    }
  });

  it("aynı tohum aynı antrenörü üretir", () => {
    expect(generateCoach(new Rng("t"), RULES)).toEqual(generateCoach(new Rng("t"), RULES));
  });
});

describe("aday listesi seviyesi (doğrudan anlaşma)", () => {
  const SHORTLIST = SETTINGS["coach.shortlist"].default;

  it("ilk 11 gücü lig ortalamasından her 3 MY farkta bir seviye; en fazla ±3, kayma üstüne", () => {
    expect(shortlistLevel(60, 60, SHORTLIST, 0)).toBe(0);
    expect(shortlistLevel(66, 60, SHORTLIST, 0)).toBe(2);
    expect(shortlistLevel(55.5, 60, SHORTLIST, 0)).toBe(-1.5);
    expect(shortlistLevel(90, 60, SHORTLIST, 0)).toBe(3);
    expect(shortlistLevel(30, 60, SHORTLIST, 0)).toBe(-3);
    expect(shortlistLevel(90, 60, SHORTLIST, 2)).toBe(5);
    // Gücü ölçülemeyen kulüp (11'den az oyuncu) ortadadır.
    expect(shortlistLevel(null, 60, SHORTLIST, 0.5)).toBe(0.5);
  });

  it("seviyedeki antrenörün ortalaması seviye kadar kayar; kesirli seviye olasılıkla yuvarlanır", () => {
    const base = coachBaseAverage(RULES);
    expect(base).toBeCloseTo((2 * 16.5 + 3 * 10.5 + 4) / 6, 5);
    const mean = (level: number) => {
      const rng = new Rng(`seviye-${level}`);
      const values = Array.from({ length: 600 }, () =>
        coachAverage(generateCoachAtLevel(rng, RULES, level).attributes),
      );
      return values.reduce((a, b) => a + b, 0) / values.length;
    };
    expect(mean(0)).toBeCloseTo(base, 0);
    expect(mean(2) - mean(0)).toBeGreaterThan(1.7);
    expect(mean(2) - mean(0)).toBeLessThan(2.3);
    const half = mean(0.5) - mean(0);
    expect(half).toBeGreaterThan(0.3);
    expect(half).toBeLessThan(0.7);
    // Seviye ne olursa olsun 2 güçlü, 1 zayıf yön korunur.
    const coach = generateCoachAtLevel(new Rng("yon"), RULES, -3);
    const values = COACH_ATTRIBUTES.map((k) => coach.attributes[k]).sort((a, b) => b - a);
    expect(values[1]).toBeGreaterThan(values[2]!);
    expect(values[4]).toBeGreaterThan(values[5]!);
  });
});

describe("antrenör maaşı ve taban fiyatı", () => {
  const flat = (value: number) =>
    Object.fromEntries(COACH_ATTRIBUTES.map((k) => [k, value])) as Record<
      (typeof COACH_ATTRIBUTES)[number],
      number
    >;

  it("ortalama 10'da taban maaş; ortalama arttıkça üstel artar", () => {
    expect(coachAverage(flat(10))).toBe(10);
    expect(coachSalary(flat(10), SALARY)).toBe(180_000);
    expect(coachSalary(flat(11), SALARY)).toBe(210_000); // 180 000 × 1,15 = 207 000 → 210 000
    expect(coachSalary(flat(14), SALARY)).toBeGreaterThan(coachSalary(flat(12), SALARY));
    expect(coachSalary(flat(1), SALARY)).toBeGreaterThanOrEqual(10_000);
  });

  it("taban fiyat maaşın katıdır", () => {
    expect(coachBasePrice(180_000, 2.5)).toBe(450_000);
    expect(coachBasePrice(210_000, 2.5)).toBe(530_000); // 525 000 → 530 000
  });
});

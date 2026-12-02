import { Rng } from "@kagz/engine";
import { COACH_ATTRIBUTES, CoachAttributesSchema, coachProfile } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { SETTINGS } from "../settings/defaults";
import { coachAverage, coachBasePrice, coachSalary, generateCoach } from "./coaches";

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
      const values = COACH_ATTRIBUTES.map((k) => coach.attributes[k]).sort((a, b) => b - a);
      expect(values[1]).toBeGreaterThanOrEqual(RULES.strongMin);
      expect(values[2]).toBeLessThanOrEqual(RULES.otherMax);
      expect(values[4]).toBeGreaterThanOrEqual(RULES.otherMin);
      expect(values[5]).toBeLessThanOrEqual(RULES.weakMax);
      const profile = coachProfile(coach.attributes);
      expect(coach.attributes[profile.weakness]).toBeLessThanOrEqual(RULES.weakMax);
      for (const key of profile.strengths) {
        expect(coach.attributes[key]).toBeGreaterThanOrEqual(RULES.strongMin);
        strongCounts.set(key, (strongCounts.get(key) ?? 0) + 1);
      }
    }
    // Her özellik güçlü yön olarak çıkabilir (300 antrenörde beklenen 100'er).
    for (const key of COACH_ATTRIBUTES) expect(strongCounts.get(key) ?? 0).toBeGreaterThan(60);
  });

  it("aynı tohum aynı antrenörü üretir", () => {
    expect(generateCoach(new Rng("t"), RULES)).toEqual(generateCoach(new Rng("t"), RULES));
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

import { ATTRIBUTE_GROUPS } from "@kagz/engine";
import { COACH_ATTRIBUTES, type CoachAttributes } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import {
  TRAINED_BY,
  coachFactor,
  coachScale,
  developmentMultipliers,
  recoveryFactor,
} from "./coach-effects";

const RULES = { min: 0.85, max: 1.15, youthUnderAge: 21, noCoach: 1 };
const coach = (over: Partial<CoachAttributes> = {}): CoachAttributes => ({
  ...(Object.fromEntries(COACH_ATTRIBUTES.map((k) => [k, 10])) as CoachAttributes),
  ...over,
});

describe("antrenörün gelişim çarpanı (T)", () => {
  it("ölçek: 1 → 0,85, 20 → 1,15, ortası 1'e yakın", () => {
    expect(coachScale(1, 0.85, 1.15)).toBeCloseTo(0.85, 10);
    expect(coachScale(20, 0.85, 1.15)).toBeCloseTo(1.15, 10);
    expect(coachScale(10.5, 0.85, 1.15)).toBeCloseTo(1, 10);
    expect(coachScale(99, 0.85, 1.15)).toBeCloseTo(1.15, 10);
    expect(coachFactor(20, 0.1)).toBeCloseTo(1.1, 10);
    expect(coachFactor(1, 0.1)).toBeCloseTo(0.9, 10);
  });

  it("her özellik onu çalıştıran antrenmana bağlıdır (GAME_DESIGN tablosu)", () => {
    expect(TRAINED_BY.passing).toBe("attackingTraining");
    expect(TRAINED_BY.shooting).toBe("attackingTraining");
    expect(TRAINED_BY.tackling).toBe("defensiveTraining");
    expect(TRAINED_BY.positioning).toBe("defensiveTraining");
    expect(TRAINED_BY.pace).toBe("fitnessCoaching");
    expect(TRAINED_BY.stamina).toBe("fitnessCoaching");
    for (const key of ATTRIBUTE_GROUPS.goalkeeping)
      expect(TRAINED_BY[key]).toBe("defensiveTraining");
    for (const key of ["vision", "decisions", "composure", "workRate"] as const) {
      expect(TRAINED_BY[key]).toBeUndefined();
    }
  });

  it("antrenörsüz kulüp nötrdür", () => {
    expect(developmentMultipliers(null, 18, RULES)).toBe(1);
    expect(developmentMultipliers(null, 30, { ...RULES, noCoach: 0.95 })).toBe(0.95);
  });

  it("yetişkin oyuncu: yalnızca ilgili antrenman özelliği etkiler", () => {
    const t = developmentMultipliers(
      coach({
        attackingTraining: 20,
        defensiveTraining: 1,
        fitnessCoaching: 10,
        youthDevelopment: 20,
      }),
      25,
      RULES,
    ) as Record<string, number>;
    expect(t.passing).toBeCloseTo(1.15, 10);
    expect(t.heading).toBeCloseTo(1.15, 10);
    expect(t.tackling).toBeCloseTo(0.85, 10);
    expect(t.positioning).toBeCloseTo(0.85, 10);
    expect(t.reflexes).toBeCloseTo(0.85, 10);
    expect(t.pace).toBeCloseTo(coachScale(10, 0.85, 1.15), 10);
    // Antrenmana bağlı olmayan zihinsel özellikler; genç geliştirme yetişkini etkilemez.
    expect(t.vision).toBe(1);
    expect(t.composure).toBe(1);
    expect(Object.keys(t)).toHaveLength(20);
  });

  it("21 yaş altı: ilgili çarpanla genç geliştirmenin ortalaması", () => {
    const attrs = coach({ attackingTraining: 20, fitnessCoaching: 1, youthDevelopment: 20 });
    const young = developmentMultipliers(attrs, 20, RULES) as Record<string, number>;
    expect(young.passing).toBeCloseTo(1.15, 10);
    expect(young.pace).toBeCloseTo((0.85 + 1.15) / 2, 10);
    expect(young.vision).toBeCloseTo((1 + 1.15) / 2, 10);
    // 21 yaşında artık genç sayılmaz.
    const adult = developmentMultipliers(attrs, 21, RULES) as Record<string, number>;
    expect(adult.pace).toBeCloseTo(0.85, 10);
    expect(adult.vision).toBe(1);
    // Kötü genç geliştirici, iyi antrenmanı gençlerde yarıya indirir.
    const poor = developmentMultipliers(
      coach({ attackingTraining: 20, youthDevelopment: 1 }),
      18,
      RULES,
    ) as Record<string, number>;
    expect(poor.passing).toBeCloseTo(1, 10);
  });
});

describe("kondisyonerin toparlanmaya etkisi", () => {
  it("20 → +%10, 1 → −%10, antrenörsüz nötr", () => {
    expect(recoveryFactor(coach({ fitnessCoaching: 20 }), 0.1)).toBeCloseTo(1.1, 10);
    expect(recoveryFactor(coach({ fitnessCoaching: 1 }), 0.1)).toBeCloseTo(0.9, 10);
    expect(recoveryFactor(null, 0.1)).toBe(1);
  });
});

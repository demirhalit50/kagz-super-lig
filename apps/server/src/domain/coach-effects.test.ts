import { ATTRIBUTE_GROUPS } from "@kagz/engine";
import { COACH_ATTRIBUTES, type CoachAttributes } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import {
  TRAINED_BY,
  adaptationMatches,
  coachFactor,
  coachScale,
  developmentMultipliers,
  injuryRiskFactor,
  recoveryFactor,
  familiarity,
  neededWithinWindow,
  unfamiliarity,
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

describe("kondisyonerin sakatlık riskine etkisi", () => {
  it("20 → −%15, 1 → +%15, antrenörsüz nötr", () => {
    expect(injuryRiskFactor(coach({ fitnessCoaching: 20 }), 0.15)).toBeCloseTo(0.85, 10);
    expect(injuryRiskFactor(coach({ fitnessCoaching: 1 }), 0.15)).toBeCloseTo(1.15, 10);
    expect(injuryRiskFactor(null, 0.15)).toBe(1);
  });
});

describe("taktik uyumu", () => {
  const F = { maxLoss: 0.06, window: 10, matchesBest: 1, matchesWorst: 5, matchesNoCoach: 4 };
  const many = (formation: string, n: number) => Array.from({ length: n }, () => formation);

  it("alışma süresi taktik bilgisine göre 1–5 maç; antrenörsüz 4", () => {
    expect(adaptationMatches(coach({ tacticalKnowledge: 20 }), F)).toBe(1);
    expect(adaptationMatches(coach({ tacticalKnowledge: 15 }), F)).toBe(2);
    expect(adaptationMatches(coach({ tacticalKnowledge: 10 }), F)).toBe(3);
    expect(adaptationMatches(coach({ tacticalKnowledge: 5 }), F)).toBe(4);
    expect(adaptationMatches(coach({ tacticalKnowledge: 1 }), F)).toBe(5);
    expect(adaptationMatches(null, F)).toBe(4);
  });

  it("hep aynı formasyonu oynayan takım kayıp yaşamaz; hiç maçı olmayan da", () => {
    expect(unfamiliarity("4-4-2", many("4-4-2", 10), 3, F)).toBe(0);
    expect(unfamiliarity("4-4-2", ["4-4-2"], 5, F)).toBe(0);
    expect(unfamiliarity("4-3-3", [], 5, F)).toBe(0);
  });

  it("yeni formasyona geçen takım azalan kayıp yaşar: 3 maçta %6, %4, %2, sonra sıfır", () => {
    const old = many("4-4-2", 10);
    const after = (played: number) => [...many("4-3-3", played), ...old];
    expect(unfamiliarity("4-3-3", after(0), 3, F)).toBeCloseTo(0.06, 10);
    expect(unfamiliarity("4-3-3", after(1), 3, F)).toBeCloseTo(0.04, 10);
    expect(unfamiliarity("4-3-3", after(2), 3, F)).toBeCloseTo(0.02, 10);
    expect(unfamiliarity("4-3-3", after(3), 3, F)).toBe(0);
    // İyi antrenörle tek maç, kötü antrenörle beş maç sürer.
    expect(unfamiliarity("4-3-3", after(1), 1, F)).toBe(0);
    expect(unfamiliarity("4-3-3", after(4), 5, F)).toBeCloseTo(0.012, 10);
    // Tek maçlık geçmişi olan takım da başka formasyona geçince tam kayıp yaşar.
    expect(unfamiliarity("4-3-3", ["4-4-2"], 3, F)).toBeCloseTo(0.06, 10);
  });

  it("eskiden alıştığı formasyona dönen takım kayıp yaşamaz", () => {
    const history = [...many("4-3-3", 3), ...many("4-4-2", 7)];
    expect(unfamiliarity("4-4-2", history, 5, F)).toBe(0);
    expect(unfamiliarity("4-3-3", history, 3, F)).toBe(0);
    // Pencereden çıkan formasyon unutulur.
    expect(unfamiliarity("4-4-2", many("4-3-3", 10), 3, F)).toBeCloseTo(0.06, 10);
  });

  it("benimseme oranı aynı sayımdan: yüzde, verim kaybı ve kalan maç", () => {
    const old = many("4-4-2", 10);
    const after = (played: number) => [...many("4-3-3", played), ...old];
    expect(familiarity("4-3-3", after(0), 3, F)).toEqual({
      percent: 0,
      loss: 0.06,
      matchesLeft: 3,
    });
    const one = familiarity("4-3-3", after(1), 3, F);
    expect(one).toMatchObject({ percent: 33, matchesLeft: 2 });
    expect(one.loss).toBeCloseTo(unfamiliarity("4-3-3", after(1), 3, F), 12);
    expect(familiarity("4-3-3", after(2), 3, F)).toMatchObject({ percent: 67, matchesLeft: 1 });
    expect(familiarity("4-3-3", after(3), 3, F)).toEqual({ percent: 100, loss: 0, matchesLeft: 0 });
    expect(familiarity("4-4-2", after(1), 3, F)).toEqual({ percent: 100, loss: 0, matchesLeft: 0 });
    // Hiç maçı olmayan takım ve kapalı kayıp: hepsi tam.
    expect(familiarity("4-3-3", [], 3, F)).toEqual({ percent: 100, loss: 0, matchesLeft: 0 });
    expect(familiarity("4-3-3", old, 3, { ...F, maxLoss: 0 })).toMatchObject({ percent: 100 });
    // Gereken maç pencereyle sınırlıdır.
    expect(neededWithinWindow(30, F)).toBe(10);
    expect(neededWithinWindow(0, F)).toBe(1);
  });
});

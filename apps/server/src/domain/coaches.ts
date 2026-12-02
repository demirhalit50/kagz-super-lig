import { generateName, type Rng } from "@kagz/engine";
import { COACH_ATTRIBUTES, type CoachAttributeKey, type CoachAttributes } from "@kagz/shared";

/**
 * Antrenör üretimi ve fiyatı (GAME_DESIGN › Antrenör). Saf fonksiyonlar; sayılar `settings` ›
 * `coach.*` içindedir.
 */
export interface CoachGeneratorRules {
  strongMin: number;
  strongMax: number;
  otherMin: number;
  otherMax: number;
  weakMin: number;
  weakMax: number;
  ageMin: number;
  ageMax: number;
}

export interface GeneratedCoach {
  firstName: string;
  lastName: string;
  age: number;
  attributes: CoachAttributes;
}

const between = (rng: Rng, a: number, b: number) => rng.int(Math.min(a, b), Math.max(a, b));

/**
 * Antrenör üretir: 6 özellikten rastgele ikisi güçlü, biri zayıf yön olur (aralıklar ayrıktır,
 * böylece shared `coachProfile` aynı yönleri bulur); kalan üçü ortadadır.
 */
export function generateCoach(rng: Rng, rules: CoachGeneratorRules): GeneratedCoach {
  const keys: CoachAttributeKey[] = [...COACH_ATTRIBUTES];
  const take = () => keys.splice(rng.int(0, keys.length - 1), 1)[0]!;
  const strong = [take(), take()];
  const weak = take();
  const attributes = Object.fromEntries(
    COACH_ATTRIBUTES.map((key) => [
      key,
      strong.includes(key)
        ? between(rng, rules.strongMin, rules.strongMax)
        : key === weak
          ? between(rng, rules.weakMin, rules.weakMax)
          : between(rng, rules.otherMin, rules.otherMax),
    ]),
  ) as CoachAttributes;
  return { ...generateName(rng), age: between(rng, rules.ageMin, rules.ageMax), attributes };
}

/** Altı özelliğin ortalaması. */
export function coachAverage(attributes: CoachAttributes): number {
  return COACH_ATTRIBUTES.reduce((sum, key) => sum + attributes[key], 0) / COACH_ATTRIBUTES.length;
}

const STEP = 10_000;
const roundTo = (value: number) => Math.max(STEP, Math.round(value / STEP) * STEP);

/** Sezonluk maaş (€): özellik ortalamasıyla üstel artar; 10 bin €'ya yuvarlanır. */
export function coachSalary(
  attributes: CoachAttributes,
  rule: { base: number; growth: number; pivot: number },
): number {
  return roundTo(rule.base * rule.growth ** (coachAverage(attributes) - rule.pivot));
}

/** Havuzdaki taban fiyat (€): maaşın bir katı; 10 bin €'ya yuvarlanır. */
export function coachBasePrice(salary: number, multiple: number): number {
  return roundTo(salary * multiple);
}

import { generateName, type Rng } from "@kagz/engine";
import { ANALYST_ATTRIBUTES, type AnalystAttributeKey, type AnalystAttributes } from "@kagz/shared";
import { coachLevel, type CoachGeneratorRules } from "./coaches";

/**
 * Analist üretimi ve fiyatı (Halit kararı, 2026-12-06; GAME_DESIGN › Analist). Antrenörle aynı yol:
 * genel seviye çoğunlukla ortada; 3 özellikten biri güçlü, biri zayıf yön. Saf fonksiyonlar;
 * sayılar `settings` › `analyst.*` içindedir.
 */
export interface GeneratedAnalyst {
  firstName: string;
  lastName: string;
  age: number;
  attributes: AnalystAttributes;
}

const clamp = (value: number) => Math.min(20, Math.max(1, value));
const between = (rng: Rng, a: number, b: number) => rng.int(Math.min(a, b), Math.max(a, b));

/**
 * Belirli bir genel seviyede analist (aday listesi). Kesirli seviye olasılıkla yuvarlanır; seviye
 * verilmezse `coachLevel` ile çekilir. Aralıklar ayrık olduğu için shared `analystProfile` aynı
 * güçlü ve zayıf yönü bulur.
 */
export function generateAnalystAtLevel(
  rng: Rng,
  rules: CoachGeneratorRules,
  level: number = coachLevel(rng, rules.levelSpread),
): GeneratedAnalyst {
  const whole = Math.floor(level);
  const shift = whole + (rng.next() < level - whole ? 1 : 0);
  const keys: AnalystAttributeKey[] = [...ANALYST_ATTRIBUTES];
  const take = () => keys.splice(rng.int(0, keys.length - 1), 1)[0]!;
  const strong = take();
  const weak = take();
  const draw = (min: number, max: number) => between(rng, clamp(min + shift), clamp(max + shift));
  const attributes = Object.fromEntries(
    ANALYST_ATTRIBUTES.map((key) => [
      key,
      key === strong
        ? draw(rules.strongMin, rules.strongMax)
        : key === weak
          ? draw(rules.weakMin, rules.weakMax)
          : draw(rules.otherMin, rules.otherMax),
    ]),
  ) as AnalystAttributes;
  return { ...generateName(rng), age: between(rng, rules.ageMin, rules.ageMax), attributes };
}

/** Seviyesi 0 olan analistin beklenen özellik ortalaması (aralıkların ortası). */
export function analystBaseAverage(rules: CoachGeneratorRules): number {
  const mid = (a: number, b: number) => (a + b) / 2;
  return (
    (mid(rules.strongMin, rules.strongMax) +
      mid(rules.otherMin, rules.otherMax) +
      mid(rules.weakMin, rules.weakMax)) /
    ANALYST_ATTRIBUTES.length
  );
}

/** Üç özelliğin ortalaması. */
export function analystAverage(attributes: AnalystAttributes): number {
  return (
    ANALYST_ATTRIBUTES.reduce((sum, key) => sum + attributes[key], 0) / ANALYST_ATTRIBUTES.length
  );
}

const STEP = 10_000;
const roundTo = (value: number) => Math.max(STEP, Math.round(value / STEP) * STEP);

/** Sezonluk maaş (€): antrenör formülü, özellik ortalamasıyla üstel; 10 bin €'ya yuvarlanır. */
export function analystSalary(
  attributes: AnalystAttributes,
  rule: { base: number; growth: number; pivot: number },
): number {
  return roundTo(rule.base * rule.growth ** (analystAverage(attributes) - rule.pivot));
}

/** İmza ücreti (€): maaşın bir katı; 10 bin €'ya yuvarlanır. */
export function analystSigningFee(salary: number, multiple: number): number {
  return roundTo(salary * multiple);
}

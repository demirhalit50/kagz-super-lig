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
  /**
   * Genel seviye farkı: her antrenörün bütün aralıkları −levelSpread … +levelSpread arası bir
   * seviye kadar kayar (çoğu ortada, uçlar seyrek). 0 ise herkes aynı seviyededir.
   */
  levelSpread: number;
}

export interface GeneratedCoach {
  firstName: string;
  lastName: string;
  age: number;
  attributes: CoachAttributes;
}

const clamp = (value: number) => Math.min(20, Math.max(1, value));
const between = (rng: Rng, a: number, b: number) => rng.int(Math.min(a, b), Math.max(a, b));

/**
 * Antrenörün genel seviyesi: iki zarın ortalaması gibi çekilir, böylece çoğu antrenör ortadadır;
 * çok iyi (+spread) ve çok zayıf (−spread) antrenör seyrektir.
 */
export function coachLevel(rng: Rng, spread: number): number {
  const s = Math.max(0, Math.round(spread));
  if (s === 0) return 0;
  return Math.round((rng.int(-s, s) + rng.int(-s, s)) / 2);
}

/**
 * Antrenör üretir (GAME_DESIGN › Antrenör):
 * - 6 özellikten rastgele ikisi güçlü, biri zayıf yön olur; kalan üçü ortadadır. Aralıklar
 *   ayrıktır, böylece shared `coachProfile` aynı yönleri bulur.
 * - Genel seviye antrenörden antrenöre değişir: bütün aralıklar seviye kadar kayar (1–20 içinde
 *   kalır). İyi antrenörün zayıf yönü bile vasat antrenörün ortasına yakındır.
 */
export function generateCoach(rng: Rng, rules: CoachGeneratorRules): GeneratedCoach {
  return build(rng, rules, () => coachLevel(rng, rules.levelSpread));
}

/**
 * Belirli bir genel seviyede antrenör (haftalık aday listesi): seviye `generateCoach`'taki rastgele
 * seviyenin yerine geçer. Kesirli seviye olasılıkla yuvarlanır (2,5 → yarı yarıya 2 ya da 3).
 */
export function generateCoachAtLevel(
  rng: Rng,
  rules: CoachGeneratorRules,
  level: number,
): GeneratedCoach {
  return build(rng, rules, () => {
    const whole = Math.floor(level);
    return whole + (rng.next() < level - whole ? 1 : 0);
  });
}

function build(rng: Rng, rules: CoachGeneratorRules, levelOf: () => number): GeneratedCoach {
  const keys: CoachAttributeKey[] = [...COACH_ATTRIBUTES];
  const take = () => keys.splice(rng.int(0, keys.length - 1), 1)[0]!;
  const strong = [take(), take()];
  const weak = take();
  const level = levelOf();
  const draw = (min: number, max: number) => between(rng, clamp(min + level), clamp(max + level));
  const attributes = Object.fromEntries(
    COACH_ATTRIBUTES.map((key) => [
      key,
      strong.includes(key)
        ? draw(rules.strongMin, rules.strongMax)
        : key === weak
          ? draw(rules.weakMin, rules.weakMax)
          : draw(rules.otherMin, rules.otherMax),
    ]),
  ) as CoachAttributes;
  return { ...generateName(rng), age: between(rng, rules.ageMin, rules.ageMax), attributes };
}

/** Seviyesi 0 olan antrenörün beklenen özellik ortalaması (aralıkların ortası). */
export function coachBaseAverage(rules: CoachGeneratorRules): number {
  const mid = (a: number, b: number) => (a + b) / 2;
  const total =
    2 * mid(rules.strongMin, rules.strongMax) +
    3 * mid(rules.otherMin, rules.otherMax) +
    mid(rules.weakMin, rules.weakMax);
  return total / COACH_ATTRIBUTES.length;
}

export interface ShortlistRules {
  strengthPerLevel: number;
  maxLevel: number;
  jitter: number;
  freeAgentTolerance: number;
}

/**
 * Aday listesinin genel seviyesi (GAME_DESIGN › Antrenör › Doğrudan anlaşma): kulübün ilk 11
 * gücünün lig ortalamasından farkı `strengthPerLevel` MY'de bir seviye (en fazla ±`maxLevel`),
 * üstüne scout ağı kayması. Gücü ölçülemeyen kulüp (11'den az oyuncu) ortadadır.
 */
export function shortlistLevel(
  strength: number | null,
  average: number | null,
  rules: Pick<ShortlistRules, "strengthPerLevel" | "maxLevel">,
  shift: number,
): number {
  const relative =
    strength === null || average === null ? 0 : (strength - average) / rules.strengthPerLevel;
  return Math.min(rules.maxLevel, Math.max(-rules.maxLevel, relative)) + shift;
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

/** İmza ücreti (€; eski havuz taban fiyatı): maaşın bir katı; 10 bin €'ya yuvarlanır. */
export function coachBasePrice(salary: number, multiple: number): number {
  return roundTo(salary * multiple);
}

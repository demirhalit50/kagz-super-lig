import { generateName, type Rng } from "@kagz/engine";

/**
 * Genç yetenek avcısı üretimi ve fiyatı (GAME_DESIGN › PAF takım ve altyapı; Hamıbıra kararı,
 * 2026-12-02). Saf fonksiyonlar; sayılar `settings` › `scout.*` içindedir.
 */
export interface GeneratedScout {
  firstName: string;
  lastName: string;
  age: number;
  /** Genç bulma yeteneği (1–20). */
  ability: number;
}

/**
 * Avcı üretir. Yetenek iki zarın ortalaması gibi çekilir: çoğu avcı ortadadır (10 civarı), çok iyi
 * ve çok zayıf avcı seyrektir.
 */
export function generateScout(rng: Rng, rules: { ageMin: number; ageMax: number }): GeneratedScout {
  const ability = Math.round((rng.int(1, 20) + rng.int(1, 20)) / 2);
  return {
    ...generateName(rng),
    age: rng.int(Math.min(rules.ageMin, rules.ageMax), rules.ageMax),
    ability,
  };
}

const STEP = 10_000;
const roundTo = (value: number) => Math.max(STEP, Math.round(value / STEP) * STEP);

/** Sezonluk maaş (€): yetenekle üstel artar; 10 bin €'ya yuvarlanır. */
export function scoutSalary(
  ability: number,
  rule: { base: number; growth: number; pivot: number },
): number {
  return roundTo(rule.base * rule.growth ** (ability - rule.pivot));
}

/** Havuzdaki taban fiyat (€): maaşın bir katı; 10 bin €'ya yuvarlanır. */
export function scoutBasePrice(salary: number, multiple: number): number {
  return roundTo(salary * multiple);
}

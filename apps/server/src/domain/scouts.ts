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

/** Haftalık avcı aday listesinin kuralları (`settings` › `scout.shortlist`). */
export interface ScoutShortlistRules {
  baseAbility: number;
  strengthPerLevel: number;
  maxLevel: number;
  jitter: number;
  freeAgentTolerance: number;
}

/**
 * Aday listesinde bir avcının hedef yeteneği (GAME_DESIGN › Genç yetenek avcısı; antrenör adayıyla
 * aynı yol): `baseAbility` + kulübün ilk 11 gücünün lig ortalamasından farkı (`strengthPerLevel` MY'de
 * 1, en fazla ±`maxLevel`) + scout ağı kayması + ±`jitter` şans payı (iki zarın ortalaması gibi:
 * çoğu ortada). Kesirli olabilir (scout ağı kayması 0,5'lik); yuvarlama `generateScoutAtAbility`'de.
 */
export function scoutTargetAbility(
  rng: Rng,
  strength: number | null,
  average: number | null,
  rules: ScoutShortlistRules,
  shift: number,
): number {
  const relative =
    strength === null || average === null ? 0 : (strength - average) / rules.strengthPerLevel;
  const level = Math.min(rules.maxLevel, Math.max(-rules.maxLevel, relative)) + shift;
  const s = Math.max(0, Math.round(rules.jitter));
  const luck = s === 0 ? 0 : Math.round((rng.int(-s, s) + rng.int(-s, s)) / 2);
  return rules.baseAbility + level + luck;
}

/**
 * Belirli yetenekte avcı (aday listesi). Kesirli yetenek olasılıkla yuvarlanır (12,5 → yarı yarıya
 * 12 ya da 13); sonuç 1–20 içinde kalır.
 */
export function generateScoutAtAbility(
  rng: Rng,
  rules: { ageMin: number; ageMax: number },
  target: number,
): GeneratedScout {
  const whole = Math.floor(target);
  const ability = Math.min(20, Math.max(1, whole + (rng.next() < target - whole ? 1 : 0)));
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

/** İmza ücreti (€; eski havuz taban fiyatı): maaşın bir katı; 10 bin €'ya yuvarlanır. */
export function scoutBasePrice(salary: number, multiple: number): number {
  return roundTo(salary * multiple);
}

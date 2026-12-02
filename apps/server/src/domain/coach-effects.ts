import { ATTRIBUTE_GROUPS } from "@kagz/engine";
import type { AttributeKey, CoachAttributeKey, CoachAttributes } from "@kagz/shared";

/**
 * Antrenörün etkileri (GAME_DESIGN › Antrenör tablosu). Saf fonksiyonlar; sayılar `settings` ›
 * `coach.*` içindedir. Antrenörsüz kulüpte bütün etkiler nötrdür.
 */

/**
 * Hangi oyuncu özelliğini antrenörün hangi özelliği geliştirir:
 * - hücum antrenmanı → teknik özellikler (müdahale hariç);
 * - savunma antrenmanı → müdahale, pozisyon alma ve kalecilik;
 * - kondisyoner → fiziksel özellikler;
 * - kalan zihinsel özellikler (vizyon, karar, soğukkanlılık, çalışkanlık) antrenmana bağlı değildir.
 */
export const TRAINED_BY: Partial<Record<AttributeKey, CoachAttributeKey>> = {
  ...Object.fromEntries(ATTRIBUTE_GROUPS.technical.map((key) => [key, "attackingTraining"])),
  ...Object.fromEntries(ATTRIBUTE_GROUPS.physical.map((key) => [key, "fitnessCoaching"])),
  ...Object.fromEntries(ATTRIBUTE_GROUPS.goalkeeping.map((key) => [key, "defensiveTraining"])),
  tackling: "defensiveTraining",
  positioning: "defensiveTraining",
};

const ALL_KEYS = Object.values(ATTRIBUTE_GROUPS).flat() as AttributeKey[];
const rating = (value: number) => Math.min(20, Math.max(1, value));

/** 1–20 arası antrenör özelliğini [min, max] aralığına doğrusal taşır (1 → min, 20 → max). */
export function coachScale(value: number, min: number, max: number): number {
  return min + ((rating(value) - 1) / 19) * (max - min);
}

/** 1–20 arası antrenör özelliğini ortası 1 olan bir çarpana çevirir (1 → 1 − spread, 20 → 1 + spread). */
export function coachFactor(value: number, spread: number): number {
  return 1 + spread * ((rating(value) - 10.5) / 9.5);
}

export interface CoachDevelopmentRules {
  /** T çarpanının uçları (GAME_DESIGN: 0,85–1,15). */
  min: number;
  max: number;
  /** Bu yaşın altındaki oyuncuda genç geliştirme de sayılır. */
  youthUnderAge: number;
  /** Antrenörsüz kulübün çarpanı (nötr: 1). */
  noCoach: number;
}

/**
 * T: oyuncunun bu haftaki gelişimine antrenörün etkisi, özellik bazında. Her özellik, onu
 * çalıştıran antrenman özelliğinin çarpanını alır; `youthUnderAge` yaşından küçük oyuncuda bu
 * çarpanın genç geliştirme çarpanıyla ortalaması alınır (antrenmana bağlı olmayan özelliklerde
 * 1 ile genç geliştirmenin ortalaması). Antrenör yoksa tek sayı (`noCoach`) döner.
 */
export function developmentMultipliers(
  coach: CoachAttributes | null,
  age: number,
  rules: CoachDevelopmentRules,
): number | Partial<Record<AttributeKey, number>> {
  if (!coach) return rules.noCoach;
  const scale = (key: CoachAttributeKey) => coachScale(coach[key], rules.min, rules.max);
  const youth = age < rules.youthUnderAge ? scale("youthDevelopment") : null;
  return Object.fromEntries(
    ALL_KEYS.map((key) => {
      const trainer = TRAINED_BY[key];
      const own = trainer ? scale(trainer) : 1;
      return [key, youth === null ? own : (own + youth) / 2];
    }),
  );
}

/** Kondisyoner: maçlar arası toparlanma hızı çarpanı (antrenörsüz 1). */
export function recoveryFactor(coach: CoachAttributes | null, spread: number): number {
  return coach ? coachFactor(coach.fitnessCoaching, spread) : 1;
}

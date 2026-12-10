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

/** Kondisyoner: oyuncuların sakatlanma olasılığının çarpanı (iyi kondisyoner düşürür; antrenörsüz 1). */
export function injuryRiskFactor(coach: CoachAttributes | null, spread: number): number {
  return coach ? 2 - coachFactor(coach.fitnessCoaching, spread) : 1;
}

export interface FamiliarityRules {
  /** Hiç oynanmamış formasyonun ilk maçındaki verim kaybı (0–0,5). */
  maxLoss: number;
  /** Kulübün son kaç maçına bakılır. */
  window: number;
  /** Alışmak için gereken maç: taktik bilgisi 20 olan antrenörle. */
  matchesBest: number;
  /** ... taktik bilgisi 1 olan antrenörle. */
  matchesWorst: number;
  /** ... antrenörsüz kulüpte. */
  matchesNoCoach: number;
}

/** Yeni formasyona alışmak için gereken maç sayısı (antrenörün taktik bilgisine göre). */
export function adaptationMatches(coach: CoachAttributes | null, rules: FamiliarityRules): number {
  if (!coach) return Math.max(1, Math.round(rules.matchesNoCoach));
  const matches = coachScale(coach.tacticalKnowledge, rules.matchesWorst, rules.matchesBest);
  return Math.max(1, Math.round(matches));
}

/**
 * Taktik uyumu (GAME_DESIGN › Taktik sistemi): takımın bu maçta oynayacağı formasyona ne kadar
 * yabancı olduğu, verim kaybı olarak (0 … maxLoss).
 *
 * Takım bir formasyonu oynadıkça alışır: son `window` maçının en az `needed` tanesinde oynadığı
 * formasyona tam alışkındır; daha azında oynadıysa eksik her maç için kayıp eşit adımlarla artar
 * (hiç oynamadıysa `maxLoss`). Böylece yeni formasyona geçen takım `needed` maç boyunca azalan bir
 * kayıp yaşar; eskiden alıştığı formasyona dönen takım kayıp yaşamaz.
 *
 * @param history Kulübün önceki maçlarındaki formasyonlar, yeniden eskiye. Pencereyi dolduracak
 *   kadar maçı yoksa eksik kalanlar bilinen en eski formasyonuyla oynanmış sayılır (takımın ana
 *   düzeni); hiç maçı yoksa kayıp yoktur.
 */
export function unfamiliarity(
  current: string,
  history: readonly string[],
  needed: number,
  rules: FamiliarityRules,
): number {
  const { missing, need } = adaptation(current, history, needed, rules);
  return missing === 0 ? 0 : (rules.maxLoss * missing) / need;
}

/** Pencerede alışmak için gereken maç (antrenörün süresi, pencereyle sınırlı). */
export function neededWithinWindow(needed: number, rules: FamiliarityRules): number {
  const window = Math.max(1, Math.round(rules.window));
  return Math.max(1, Math.min(window, Math.round(needed)));
}

/** `unfamiliarity`'nin sayımı: tam alışmak için eksik maç (`missing`) ve gereken (`need`). */
function adaptation(
  current: string,
  history: readonly string[],
  needed: number,
  rules: FamiliarityRules,
): { missing: number; need: number } {
  const need = neededWithinWindow(needed, rules);
  if (history.length === 0 || rules.maxLoss <= 0) return { missing: 0, need };
  const window = Math.max(1, Math.round(rules.window));
  const recent = history.slice(0, window);
  const oldest = history[history.length - 1]!;
  const played =
    recent.filter((f) => f === current).length + (oldest === current ? window - recent.length : 0);
  return { missing: Math.max(0, need - played), need };
}

/**
 * Taktik ekranındaki benimseme oranı: `unfamiliarity` ile aynı sayım, 0–100 arası yüzde olarak
 * (100 tam alışkın), maçtaki verim kaybı ve tam alışmak için bu formasyonla oynanacak maç sayısı.
 */
export function familiarity(
  current: string,
  history: readonly string[],
  needed: number,
  rules: FamiliarityRules,
): { percent: number; loss: number; matchesLeft: number } {
  const { missing, need } = adaptation(current, history, needed, rules);
  return {
    percent: Math.round((100 * (need - missing)) / need),
    loss: missing === 0 ? 0 : (rules.maxLoss * missing) / need,
    matchesLeft: missing,
  };
}

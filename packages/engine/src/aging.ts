import type { AgingProfile, AttributeKey, Attributes, Position } from "@kagz/shared";
import { attr, computeCurrentAbility } from "./ability";
import type { AttributeProgress } from "./development";
import { ATTRIBUTE_GROUPS } from "./generator";
import type { Rng } from "./rng";

/**
 * Yaşlanma ve emeklilik (GAME_DESIGN › Gelişim, yaşlanma ve büyük anlar). Sezon sonunda bir kez
 * uygulanır; özellik bazındadır:
 *
 * | Yaş (normal profil) | Fiziksel                             | Teknik      | Zihinsel    |
 * | ------------------- | ------------------------------------ | ----------- | ----------- |
 * | 29'a kadar          | –                                    | –           | –           |
 * | 30–32               | hız ve kondisyon yavaş düşer         | sabit       | yavaş artar |
 * | 33–35               | hız, kondisyon, çeviklik hızlı düşer | yavaş düşer | sabit       |
 * | 36 ve üstü          | hepsi hızlı düşer                    | düşer       | yavaş düşer |
 *
 * Erken yaşlanan profil tabloyu 2 yaş öne, geç yaşlanan 2 yaş geriye kaydırır; kaleciler 3 yaş geç
 * yaşlanır. Özellikler tam sayıdır: düşüş de gelişim gibi gizli kesirli ilerlemede birikir.
 * Saf fonksiyonlar; sayılar sunucuda `settings` › `aging.*` ve `retirement.*` içindedir.
 */
export interface AgingRules {
  /** Sezon başına özellik puanı: "yavaş düşer", "düşer", "hızlı düşer". */
  slow: number;
  medium: number;
  fast: number;
  /** 30–32 yaşta zihinsel özelliklerin sezonluk artışı ("yavaş artar"). */
  mentalGain: number;
  /** Erken / geç yaşlanan profilin tabloyu kaydırdığı yıl. */
  profileShift: number;
  /** Kalecilerin geç yaşlandığı yıl. */
  keeperDelay: number;
  retirement: {
    /** Emekliliğin başladığı (etkin) yaş ve o yaştaki olasılık. */
    fromAge: number;
    baseChance: number;
    /** Her yıl eklenen olasılık ve üst sınır. */
    stepChance: number;
    maxChance: number;
  };
}

export const DEFAULT_AGING_RULES: AgingRules = {
  slow: 0.5,
  medium: 0.8,
  fast: 1.2,
  mentalGain: 0.3,
  profileShift: 2,
  keeperDelay: 3,
  retirement: { fromAge: 36, baseChance: 0.25, stepChance: 0.2, maxChance: 0.95 },
};

/**
 * Yaşlanma tablosundaki etkin yaş: erken yaşlanan 2 yaş büyük, geç yaşlanan 2 yaş küçük, kaleci 3
 * yaş küçük sayılır.
 */
export function agingAge(
  age: number,
  position: Position,
  profile: AgingProfile,
  rules: AgingRules,
): number {
  const shift =
    profile === "early" ? rules.profileShift : profile === "late" ? -rules.profileShift : 0;
  return age + shift - (position === "GK" ? rules.keeperDelay : 0);
}

/** Tablonun satırı: 0 = 29'a kadar, 1 = 30–32, 2 = 33–35, 3 = 36 ve üstü. */
export function agingBand(effectiveAge: number): 0 | 1 | 2 | 3 {
  if (effectiveAge <= 29) return 0;
  if (effectiveAge <= 32) return 1;
  if (effectiveAge <= 35) return 2;
  return 3;
}

/**
 * Bir sezonun yaşlanması: özellik başına değişim (negatif = düşüş). Kalecilik özellikleri teknik
 * özellikler gibi yaşlanır (yalnızca kalecide; saha oyuncusunda değişmez).
 */
export function seasonAging(
  band: 0 | 1 | 2 | 3,
  position: Position,
  rules: AgingRules,
): Partial<Record<AttributeKey, number>> {
  const out: Partial<Record<AttributeKey, number>> = {};
  if (band === 0) return out;
  const set = (keys: readonly AttributeKey[], delta: number) => {
    if (delta !== 0) for (const key of keys) out[key] = delta;
  };
  const technical: readonly AttributeKey[] =
    position === "GK"
      ? [...ATTRIBUTE_GROUPS.technical, ...ATTRIBUTE_GROUPS.goalkeeping]
      : ATTRIBUTE_GROUPS.technical;
  if (band === 1) {
    set(["pace", "stamina"], -rules.slow);
    set(ATTRIBUTE_GROUPS.mental, rules.mentalGain);
  } else if (band === 2) {
    set(["pace", "stamina", "agility"], -rules.fast);
    set(technical, -rules.slow);
  } else {
    set(ATTRIBUTE_GROUPS.physical, -rules.fast);
    set(technical, -rules.medium);
    set(ATTRIBUTE_GROUPS.mental, -rules.slow);
  }
  return out;
}

export interface AgingPlayer {
  age: number;
  position: Position;
  attributes: Attributes;
  progress: AttributeProgress;
  agingProfile: AgingProfile;
  /** PO (gizli): 30–32 yaşındaki zihinsel artış MY'yi potansiyelin üstüne çıkaramaz. */
  potential: number;
}

export interface AgingResult {
  attributes: Attributes;
  progress: AttributeProgress;
  currentAbility: number;
}

const GROUP_OF = new Map<AttributeKey, keyof Attributes>(
  (Object.entries(ATTRIBUTE_GROUPS) as [keyof Attributes, readonly AttributeKey[]][]).flatMap(
    ([group, keys]) => keys.map((key) => [key, group] as const),
  ),
);

const setAttr = (a: Attributes, key: AttributeKey, value: number): void => {
  (a[GROUP_OF.get(key)!] as Record<string, number>)[key] = value;
};

/**
 * Bir sezonun yaşlanmasını uygular (oyuncunun o sezondaki yaşıyla). Değişim gizli ilerlemeye
 * eklenir; ilerleme 0'ın altına inince özellik bir düşer, 1'i geçince bir artar. Özellikler 1–20
 * arasında kalır.
 */
export function agePlayer(player: AgingPlayer, rules: AgingRules, rng: Rng): AgingResult {
  const attributes = structuredClone(player.attributes);
  const progress: AttributeProgress = { ...player.progress };
  // İlerlemesi henüz olmayan özellik rastgele bir yerden başlar (gelişimle aynı kural).
  for (const key of GROUP_OF.keys()) progress[key] ??= rng.next() * 0.999;
  const band = agingBand(agingAge(player.age, player.position, player.agingProfile, rules));
  const deltas = seasonAging(band, player.position, rules);
  for (const [key, delta] of Object.entries(deltas) as [AttributeKey, number][]) {
    let value = attr(attributes, key);
    let acc = progress[key]! + delta;
    while (acc < 0 && value > 1) {
      value -= 1;
      acc += 1;
    }
    while (acc >= 1 && value < 20) {
      setAttr(attributes, key, value + 1);
      if (computeCurrentAbility(attributes, player.position) > player.potential) {
        setAttr(attributes, key, value);
        break;
      }
      value += 1;
      acc -= 1;
    }
    setAttr(attributes, key, value);
    // Sınırdaki özellik (1 ya da 20) ya da potansiyelde bekleyen artış ilerleme biriktirmez.
    progress[key] = Math.max(0, Math.min(acc, 0.999));
  }
  return {
    attributes,
    progress,
    currentAbility: computeCurrentAbility(attributes, player.position),
  };
}

/**
 * Oyuncunun `effectiveAge` (etkin yaş) yaşında oynayacağı sezonun sonunda emekli olma olasılığı:
 * `fromAge`'e kadar 0, sonra her yıl artar; hiçbir zaman kesin değildir (`maxChance`).
 */
export function retirementChance(effectiveAge: number, rules: AgingRules): number {
  const r = rules.retirement;
  if (effectiveAge < r.fromAge) return 0;
  return Math.min(r.maxChance, r.baseChance + r.stepChance * (effectiveAge - r.fromAge));
}

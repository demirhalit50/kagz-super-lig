import type { AttributeKey, Attributes, Personality, Position, TrainingFocus } from "@kagz/shared";
import { POSITION_WEIGHTS, attr, computeCurrentAbility } from "./ability";
import { ATTRIBUTE_GROUPS } from "./generator";
import type { Rng } from "./rng";

/**
 * Haftalık gelişim (GAME_DESIGN › Gelişim, yaşlanma ve büyük anlar):
 *
 *   ΔMY = B_yaş × GK × A × S × T × (PO − MY) / PO + ε
 *
 * Oyuncu potansiyeline yaklaştıkça yavaşlar ve onu hiçbir zaman geçemez. Kazanılan puan antrenman
 * odağına ve mevkiye göre özelliklere dağıtılır. Özellikler tam sayıdır (1–20); haftalık küçük
 * kazanımlar gizli bir kesirli ilerlemede birikir ve 1'i geçince özellik bir artar.
 *
 * Saf fonksiyon: aynı girdi ve aynı RNG her zaman aynı sonucu verir. Sayılar sunucuda
 * `settings` › `development.*` ve `training.*` içindedir; buradakiler varsayılanlardır.
 */
export interface DevelopmentRules {
  /** B: haftalık MY kazanımı (potansiyele uzaklık oranı 1 iken), yaşa göre. 29 ve üstü 0. */
  ageBase: { young: number; mid: number; late: number };
  /** A: seçilen özellik grubunun ve diğer grupların çarpanı ("Dengeli"de hepsi 1). */
  focusMultiplier: number;
  otherMultiplier: number;
  /** S: son 4 haftada düzenli / az / hiç oynamayan. */
  minutesFactor: Record<PlayingTime, number>;
  /** Kişiliğin gelişim hızına küçük etkisi. */
  personality: Record<Personality, number>;
  /** ε: haftalık rastgele sapmanın en büyük değeri (MY puanı, ±). */
  noise: number;
  /** Mevkinin ana özellikleri dışındaki özelliklerin gelişim payı. */
  secondaryShare: number;
}

export type PlayingTime = "regular" | "partial" | "none";

export const DEFAULT_DEVELOPMENT_RULES: DevelopmentRules = {
  ageBase: { young: 0.85, mid: 0.5, late: 0.25 },
  focusMultiplier: 1.2,
  otherMultiplier: 0.93,
  minutesFactor: { regular: 1, partial: 0.8, none: 0.5 },
  personality: { standard: 1, ambitious: 1.08, professional: 1.04, mediaDarling: 0.97, lazy: 0.9 },
  noise: 0.03,
  secondaryShare: 0.5,
};

/** Özellik başına birikmiş kesirli ilerleme (0–1). Gizlidir: gelişim hızını ele verir. */
export type AttributeProgress = Partial<Record<AttributeKey, number>>;

export interface DevelopmentPlayer {
  age: number;
  position: Position;
  attributes: Attributes;
  progress: AttributeProgress;
  /** PO (gizli). */
  potential: number;
  /** GK (gizli), 0,6–1,4. */
  growthRate: number;
  personality: Personality;
}

export interface DevelopmentContext {
  /** Kulübün haftalık antrenman odağı. */
  focus: TrainingFocus;
  /** Son 4 haftadaki oynama durumu (S). */
  playingTime: PlayingTime;
  /**
   * T: antrenör çarpanı (0,85–1,15). Tek sayı bütün gelişimi çarpar; özellik bazında verilirse
   * (antrenörün hangi antrenmanda iyi olduğuna göre) her özellik kendi çarpanıyla gelişir,
   * verilmeyen özellik 1 sayılır. Antrenörsüz kulüpte verilmez (1).
   */
  coach?: number | Partial<Record<AttributeKey, number>>;
  /**
   * Maç puanı çarpanı (GAME_DESIGN › Günlük gelişim): son maçlarında iyi puan alan daha hızlı,
   * kötü puan alan daha yavaş gelişir. Sunucu hesaplar (`settings` › `development.ratingEffect`);
   * verilmezse 1.
   */
  form?: number;
  /**
   * Bu adımın bir haftalık gelişimin ne kadarı olduğu (günlük gelişimde haftanın bir günü,
   * ör. 0,35). Kazanım ve sapma bununla çarpılır; verilmezse 1 (tam hafta).
   */
  scale?: number;
}

export interface DevelopmentResult {
  attributes: Attributes;
  progress: AttributeProgress;
  currentAbility: number;
  /** Bu haftanın ΔMY değeri (özelliklere dağıtılan, kesirli). */
  gain: number;
}

/** B: 16–20 yaş yüksek, 21–24 orta, 25–28 düşük, 29 ve üstü sıfır. */
export function ageBase(age: number, rules: DevelopmentRules): number {
  if (age <= 20) return rules.ageBase.young;
  if (age <= 24) return rules.ageBase.mid;
  if (age <= 28) return rules.ageBase.late;
  return 0;
}

/**
 * Bu adımın ΔMY değeri. `noise`: −1…+1 arası rastgele sayı (ε = noise × rules.noise). Günlük
 * gelişimde (`ctx.scale`) hem kazanım hem sapma haftanın o payıyla çarpılır. Gelişim eksiye düşmez
 * (gerileme yaşlanmanın işidir); yaş tabanı sıfırsa sapma da uygulanmaz.
 */
export function weeklyGain(
  player: Pick<DevelopmentPlayer, "age" | "potential" | "growthRate" | "personality"> & {
    currentAbility: number;
  },
  ctx: Pick<DevelopmentContext, "playingTime" | "coach" | "form" | "scale">,
  rules: DevelopmentRules,
  noise = 0,
): number {
  const base = ageBase(player.age, rules);
  const scale = Math.max(0, ctx.scale ?? 1);
  if (base === 0 || player.potential <= 0 || scale === 0) return 0;
  const gap = Math.max(0, player.potential - player.currentAbility) / player.potential;
  const gain =
    base *
      player.growthRate *
      rules.personality[player.personality] *
      rules.minutesFactor[ctx.playingTime] *
      (typeof ctx.coach === "number" ? ctx.coach : 1) *
      (ctx.form ?? 1) *
      gap +
    noise * rules.noise;
  return Math.max(0, gain * scale);
}

const GROUP_OF = new Map<AttributeKey, keyof Attributes>(
  (Object.entries(ATTRIBUTE_GROUPS) as [keyof Attributes, readonly AttributeKey[]][]).flatMap(
    ([group, keys]) => keys.map((key) => [key, group] as const),
  ),
);

/** Özelliğin bu mevkide gelişimden aldığı pay: ana özellik 1, yan özellik `secondaryShare`. */
function share(position: Position, key: AttributeKey, rules: DevelopmentRules): number {
  if (POSITION_WEIGHTS[position][key]) return 1;
  const group = GROUP_OF.get(key);
  // Saha oyuncusu kalecilik çalışmaz; kaleci de kalecilik dışı yan özelliklerde yavaş gelişir.
  if (group === "goalkeeping") return position === "GK" ? rules.secondaryShare : 0;
  return rules.secondaryShare;
}

const setAttr = (a: Attributes, key: AttributeKey, value: number): void => {
  const group = GROUP_OF.get(key)!;
  (a[group] as Record<string, number>)[key] = value;
};

/**
 * Bir haftalık gelişimi uygular. ΔMY, mevkiye göre ağırlıklı ortalamayı (MY'nin kaynağı) aynı
 * oranda yükseltecek şekilde özelliklere dağıtılır; antrenman odağı (A) seçilen grubu hızlandırır,
 * diğerlerini biraz yavaşlatır. Bir özelliğin artması MY'yi potansiyelin üstüne çıkaracaksa o
 * artış bekletilir: MY hiçbir zaman PO'yu geçmez.
 */
export function developPlayer(
  player: DevelopmentPlayer,
  ctx: DevelopmentContext,
  rules: DevelopmentRules,
  rng: Rng,
): DevelopmentResult {
  const before = computeCurrentAbility(player.attributes, player.position);
  const gain = weeklyGain({ ...player, currentAbility: before }, ctx, rules, rng.range(-1, 1));
  const attributes = structuredClone(player.attributes);
  const progress: AttributeProgress = { ...player.progress };
  // İlk hesapta her özelliğin ilerlemesi rastgele bir yerden başlar: yoksa bütün özellikler aynı
  // hafta artar ve MY basamak basamak sıçrar.
  for (const key of GROUP_OF.keys()) progress[key] ??= rng.next() * 0.999;
  if (gain <= 0) return { attributes, progress, currentAbility: before, gain: 0 };

  // MY 1–100, özellikler 1–20: 1 MY puanı ağırlıklı ortalamada 19/99 özellik puanıdır.
  const perAttribute = (gain * 19) / 99;
  // Özellik bazındaki antrenör çarpanı (tek sayı verildiyse `weeklyGain` içinde uygulandı).
  const byKey = typeof ctx.coach === "object" ? ctx.coach : null;
  const coachOf = (key: AttributeKey) => (byKey ? (byKey[key] ?? 1) : 1);
  for (const [key, group] of GROUP_OF) {
    const focus =
      ctx.focus === "balanced"
        ? 1
        : ctx.focus === group
          ? rules.focusMultiplier
          : rules.otherMultiplier;
    const step = perAttribute * focus * share(player.position, key, rules) * coachOf(key);
    if (step <= 0) continue;
    let value = attr(attributes, key);
    let acc = (progress[key] ?? 0) + step;
    while (acc >= 1 && value < 20) {
      setAttr(attributes, key, value + 1);
      if (computeCurrentAbility(attributes, player.position) > player.potential) {
        // Potansiyel sınırı: artış bekletilir.
        setAttr(attributes, key, value);
        break;
      }
      value += 1;
      acc -= 1;
    }
    // Tavandaki (20) ya da potansiyelde bekleyen özellik ilerleme biriktirmez.
    progress[key] = value >= 20 ? 0 : Math.min(acc, 0.999);
  }
  return {
    attributes,
    progress,
    currentAbility: computeCurrentAbility(attributes, player.position),
    gain,
  };
}

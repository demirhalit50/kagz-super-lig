import { createHash } from "node:crypto";
import type { PotentialRange } from "@kagz/shared";

/**
 * Potansiyelin istemciye gösterilen ARALIĞI (GAME_DESIGN › Görünürlük, Teknik direktör):
 *
 * - Aralık gerçek değeri her zaman içerir ama ortalanmaz.
 * - Genişlik, bakan kulübün hocasının "oyuncu tanıma" özelliğine bağlıdır: en iyi hoca ±4, en
 *   kötü hoca (ve hocasız kulüp) ±12.
 *
 * **Sızıntıya karşı kurgu:**
 * - Kaydırma, oyuncunun yalnızca sunucuda duran gizli tohumundan (`players.range_seed`) türer.
 *   Oyuncu id'si gibi herkesin bildiği bir değerden türeseydi, kodu bilen biri aralıktan gerçek
 *   değeri geri hesaplayabilirdi.
 * - Aynı oyuncu, aynı genişlikte herkese aynı aralığı gösterir ve her istekte aynıdır: istekleri
 *   tekrarlayarak ya da kulüpler arasında karşılaştırarak ortalama alınamaz.
 * - Aralıklar **iç içedir**: dar aralık (iyi hoca) her zaman geniş aralığın (kötü hoca) içindedir
 *   ve genişledikçe her adım, öncekilerden bağımsız bir gizli bitle sola ya da sağa eklenir. Bu
 *   yüzden farklı genişlikteki aralıkları yan yana koymak, en dar olanın söylediğinden fazlasını
 *   söylemez (ligdeki ortak bilgi = en iyi hocanın gördüğü).
 * - Potansiyel sıçradığında (büyük an) `epoch` değişir ve kaydırma yeniden çekilir: aralığın ne
 *   kadar kaydığı, artışın miktarını vermez.
 */
export interface RangeRules {
  /** En iyi hocanın (oyuncu tanıma 20) yarı genişliği. */
  best: number;
  /** En kötü hocanın (oyuncu tanıma 1) ve hocasız kulübün yarı genişliği. */
  worst: number;
}

/** Bakanın gördüğü aralık: yarı genişlik ve kurgunun tabanı (en dar yarı genişlik). */
export interface PotentialView {
  halfWidth: number;
  base: number;
}

const COACH_RATING_MIN = 1;
const COACH_RATING_MAX = 20;

/**
 * Hocanın oyuncu tanıması (1–20) → aralığın yarı genişliği: 20'de `best`, 1'de `worst`, arası
 * doğrusal (tam sayıya yuvarlanır). Hoca yoksa (`null`) en geniş.
 */
export function rangeHalfWidth(judging: number | null, rules: RangeRules): number {
  const best = Math.max(1, Math.round(Math.min(rules.best, rules.worst)));
  const worst = Math.max(best, Math.round(Math.max(rules.best, rules.worst)));
  if (judging === null) return worst;
  const rating = Math.min(COACH_RATING_MAX, Math.max(COACH_RATING_MIN, judging));
  const t = (rating - COACH_RATING_MIN) / (COACH_RATING_MAX - COACH_RATING_MIN);
  return Math.round(worst - t * (worst - best));
}

/** `rangeHalfWidth` ile birlikte kurgunun tabanı. */
export function potentialView(judging: number | null, rules: RangeRules): PotentialView {
  return { halfWidth: rangeHalfWidth(judging, rules), base: rangeHalfWidth(20, rules) };
}

export interface RangeInput {
  potential: number;
  currentAbility: number;
  /** Oyuncunun gizli tohumu (yalnızca sunucuda). */
  seed: string;
  /** Potansiyelin sıçrama sayısı (büyük anlar); değişince kaydırma yeniden çekilir. */
  epoch: number;
}

/** Tohumdan sonra gelen ilk 4 bayt taban kaydırması, kalan 28 bayt genişleme bitleridir. */
const STEP_BYTES = 28;

export function potentialRange(input: RangeInput, view: PotentialView): PotentialRange {
  const base = Math.max(1, Math.round(view.base));
  const half = Math.max(base, Math.round(view.halfWidth));
  const digest = createHash("sha256")
    .update(`kagz-potential-range:v1\n${input.seed}\n${input.epoch}`)
    .digest();

  // Taban (en dar) aralıkta gerçek değer 0 … 2·taban arasında rastgele bir yerdedir.
  let below = digest.readUInt32BE(0) % (2 * base + 1);
  // Her genişleme adımı 2 puanı, bağımsız bir bitle tümüyle sola ya da sağa ekler.
  for (let step = 0; step < half - base; step++) {
    const bit = (digest[4 + ((step >> 3) % STEP_BYTES)]! >> (step & 7)) & 1;
    if (bit === 1) below += 2;
  }

  let min = input.potential - below;
  let max = min + 2 * half;
  // Sınırlar: potansiyel MY'nin altında olamaz, 100'ü aşamaz. Aralık kırpılmaz, kaydırılır.
  if (min < input.currentAbility) {
    max += input.currentAbility - min;
    min = input.currentAbility;
  }
  if (max > 100) {
    min = Math.max(input.currentAbility, min - (max - 100));
    max = 100;
  }
  min = Math.max(1, Math.min(min, input.potential));
  max = Math.min(100, Math.max(max, input.potential));
  return { min, max };
}

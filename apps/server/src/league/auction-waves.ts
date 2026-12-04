import type { Rng } from "@kagz/engine";
import type { Db } from "../db/client";
import { getSetting } from "../settings/service";

const HOUR_MS = 3_600_000;

/**
 * Dalgalı transfer dönemi (GAME_DESIGN › Transfer › Dalgalı havuz; Halit kararı, 2026-12-04):
 * dönem `auction.windowHours` (72) sürer, `auction.waveHours`'te (12) bir yeni dalga açılır ve her
 * dalganın açık artırması o kadar sürer. 72 / 12 → 6 dalga; son dalga 60. saatte açılır, dönemin
 * bitişinde biter.
 */
export interface WaveRules {
  windowMs: number;
  waveMs: number;
}

export async function waveRules(db: Db): Promise<WaveRules> {
  return {
    windowMs: (await getSetting(db, "auction.windowHours")) * HOUR_MS,
    waveMs: (await getSetting(db, "auction.waveHours")) * HOUR_MS,
  };
}

/** Dönemdeki dalga sayısı (en az 1). */
export function waveCount(rules: WaveRules): number {
  return Math.max(1, Math.floor(rules.windowMs / rules.waveMs));
}

/** `wave`. dalganın (1'den) açılışı. */
export function waveOpensAt(startsAt: Date, wave: number, rules: WaveRules): Date {
  return new Date(startsAt.getTime() + (wave - 1) * rules.waveMs);
}

/** Dalgada çıkan oyuncunun açık artırma bitişi (son dakika uzatmaları hariç). */
export function waveEndsAt(opensAt: Date, rules: WaveRules): Date {
  return new Date(opensAt.getTime() + rules.waveMs);
}

/**
 * Kulübün şu an havuza koyduğu oyuncunun gireceği dalga: konduktan sonra açılan ilk dalga. Dönem
 * açılmadıysa ilk dalga; son dalga açıldıysa null (bu dönem için oyuncu konmaz).
 */
export function nextWave(startsAt: Date, now: Date, rules: WaveRules): number | null {
  const elapsed = now.getTime() - startsAt.getTime();
  if (elapsed < 0) return 1;
  const wave = Math.floor(elapsed / rules.waveMs) + 2;
  return wave <= waveCount(rules) ? wave : null;
}

/**
 * Ligin havuza çıkardığı oyuncuları dalgalara eşit böler: güce göre sıralanır, her `count`'luk
 * grupta dalga numaraları karıştırılarak dağıtılır. Böylece her dalgada aynı sayıda (en çok bir
 * fark) ve benzer güçte oyuncu olur, hangisinin hangi dalgada çıkacağı ise tahmin edilemez.
 * Dönüş: girdiyle aynı sırada dalga numaraları (1'den).
 */
export function assignWaves(abilities: readonly number[], count: number, rng: Rng): number[] {
  const order = abilities.map((ability, index) => ({ ability, index }));
  order.sort((a, b) => b.ability - a.ability || a.index - b.index);
  const waves = new Array<number>(abilities.length).fill(1);
  for (let start = 0; start < order.length; start += count) {
    const slots = Array.from({ length: count }, (_, i) => i + 1);
    for (let i = slots.length - 1; i > 0; i--) {
      const j = rng.int(0, i);
      [slots[i], slots[j]] = [slots[j]!, slots[i]!];
    }
    order.slice(start, start + count).forEach((entry, i) => (waves[entry.index] = slots[i]!));
  }
  return waves;
}

import type { Rng } from "@kagz/engine";
import { POSITIONS, type Auction, type AuctionWaves, type Position } from "@kagz/shared";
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

/**
 * Ligin oyuncularını mevki mevki dalgalara böler (Halit kararı, 2026-12-04: her dalgada her mevkiden
 * en az `auction.poolPerPosition` oyuncu): her mevkinin oyuncuları kendi içinde `assignWaves` ile
 * dağıtılır. Mevki başına dalga sayısının katı kadar oyuncu varsa her dalgada her mevkiden aynı
 * sayıda oyuncu olur; fazlası (serbest oyuncular) dalgalara birer birer eklenir.
 */
export function assignWavesByPosition(
  entries: readonly { ability: number; position: Position }[],
  count: number,
  rng: Rng,
): number[] {
  const waves = new Array<number>(entries.length).fill(1);
  for (const position of POSITIONS) {
    const indexes = entries.flatMap((e, i) => (e.position === position ? [i] : []));
    if (indexes.length === 0) continue;
    const assigned = assignWaves(
      indexes.map((i) => entries[i]!.ability),
      count,
      rng,
    );
    indexes.forEach((i, k) => (waves[i] = assigned[k]!));
  }
  return waves;
}

/**
 * Bir dalgada ligin çıkaracağı oyuncuların mevkileri: her mevkiden `perPosition` (GAME_DESIGN ›
 * Dalgalı havuz). `waves` dalga için hepsi art arda.
 */
export function poolPositions(perPosition: number, waves: number): Position[] {
  return Array.from({ length: waves }, () =>
    POSITIONS.flatMap((p) => Array<Position>(perPosition).fill(p)),
  ).flat();
}

/** Oyuncunun dalgası, açılışından (1'den). */
export function waveOf(startsAt: Date, opensAt: Date, rules: WaveRules): number {
  return Math.max(1, Math.round((opensAt.getTime() - startsAt.getTime()) / rules.waveMs) + 1);
}

/**
 * En son açılan dalga (dönem açılmadıysa 0). Erken kapatılan dönemde kapanıştan sonra dalga açılmaz.
 */
export function openedWaves(
  window: { status: string; startsAt: Date; closedEarlyAt: Date | null },
  rules: WaveRules,
  now: Date,
): number {
  if (window.status === "scheduled") return 0;
  const at = Math.min(now.getTime(), window.closedEarlyAt?.getTime() ?? Infinity);
  const elapsed = at - window.startsAt.getTime();
  if (elapsed < 0) return 0;
  return Math.min(waveCount(rules), Math.floor(elapsed / rules.waveMs) + 1);
}

/** Yanıttaki dalga durumu (shared `AuctionWavesSchema`). */
export function wavesView(
  window: { status: Auction["status"] | "cancelled"; startsAt: Date; closedEarlyAt: Date | null },
  rules: WaveRules,
  now: Date,
): AuctionWaves {
  const total = waveCount(rules);
  const current = openedWaves(window, rules, now);
  const iso = (d: Date) => d.toISOString();
  let nextOpensAt: string | null = null;
  if (window.status === "scheduled") nextOpensAt = iso(window.startsAt);
  else if (window.status === "open" && !window.closedEarlyAt && current < total) {
    nextOpensAt = iso(waveOpensAt(window.startsAt, current + 1, rules));
  }
  const opensAt = waveOpensAt(window.startsAt, current, rules);
  return {
    total,
    current:
      current === 0
        ? null
        : { number: current, opensAt: iso(opensAt), endsAt: iso(waveEndsAt(opensAt, rules)) },
    nextOpensAt,
  };
}

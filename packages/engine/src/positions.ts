import type { PositionFrame, Side } from "@kagz/shared";
import { hashUnit } from "./rng";
import type { TeamState } from "./team";

/**
 * Konum örnekleme: yalnızca görsel; skoru ve olayları ETKİLEMEZ.
 * Faz 0'daki örnekleyici olduğu gibi taşındı. Gerçekçi oyuncu hareketi ayrı bir Faz 1 görevi.
 */

/** Saha ölçüleri (desimetre). `@kagz/shared` PITCH_LENGTH/PITCH_WIDTH ile aynı olmalı (test eder). */
export const PITCH_L = 1050;
export const PITCH_W = 680;

/** Topun bir andaki konumu ve sahibi. Örnekleyici bu noktalar arasında ara değer üretir. */
export interface Keyframe {
  t: number;
  /** Mutlak top konumu (desimetre). */
  x: number;
  y: number;
  side: Side;
  holder: number;
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** Takıma göreli (0–1) koordinatı mutlak desimetreye çevirir. */
export function toAbs(side: Side, fx: number, fy: number): [number, number] {
  return side === "home"
    ? [Math.round(fx * PITCH_L), Math.round(fy * PITCH_W)]
    : [Math.round((1 - fx) * PITCH_L), Math.round((1 - fy) * PITCH_W)];
}

/** Korner noktası: takımın hücum ettiği kalenin sol (koridor 0) ya da sağ köşesi. */
export function cornerPoint(side: Side, lane: 0 | 2): [number, number] {
  return toAbs(side, 0.995, lane === 0 ? 0.01 : 0.99);
}

/** Yumuşak, durumsuz gürültü: aynı (seed, oyuncu, t) her zaman aynı değeri verir. */
function smoothNoise(seedHash: number, a: number, b: number, t: number): number {
  const period = 3;
  const k = Math.floor(t / period);
  const f = t / period - k;
  const s = f * f * (3 - 2 * f);
  const v0 = hashUnit(seedHash, a, b, k);
  const v1 = hashUnit(seedHash, a, b, k + 1);
  return v0 + (v1 - v0) * s;
}

export function createPositionSampler(
  keyframes: Keyframe[],
  teams: Record<Side, TeamState>,
  seedHash: number,
): (t: number) => PositionFrame {
  const findIndex = (t: number) => {
    let lo = 0;
    let hi = keyframes.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (keyframes[mid]!.t <= t) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };

  return (t: number): PositionFrame => {
    const i = findIndex(t);
    const k0 = keyframes[i]!;
    const k1 = keyframes[Math.min(i + 1, keyframes.length - 1)]!;
    const span = k1.t - k0.t;
    const f = span > 0 ? clamp((t - k0.t) / span, 0, 1) : 0;
    const bx = k0.x + (k1.x - k0.x) * f;
    const by = k0.y + (k1.y - k0.y) * f;
    const possession = k0.side;
    const carrier =
      f < 0.5 ? { side: k0.side, slot: k0.holder } : { side: k1.side, slot: k1.holder };

    const out: Record<Side, number[]> = { home: [], away: [] };
    for (const side of ["home", "away"] as const) {
      const team = teams[side];
      const inPos = side === possession;
      // Topun takıma göreli konumu.
      const rbx = side === "home" ? bx / PITCH_L : 1 - bx / PITCH_L;
      const rby = side === "home" ? by / PITCH_W : 1 - by / PITCH_W;
      const sideNum = side === "home" ? 1 : 2;
      let nearest = -1;
      let nearestD = Infinity;
      const rel: [number, number][] = team.slots.map((s, slot) => {
        // Kırmızı kart gören oyuncu atıldığı andan sonra orta çizgi hizasında kenarda durur.
        if (t >= team.sentOffAt[slot]!) return [0.5, 0.02];
        let x: number;
        let y: number;
        if (slot === 0) {
          x = 0.03 + 0.06 * rbx;
          y = 0.5 + (rby - 0.5) * 0.25;
        } else {
          x =
            s.x * 0.95 +
            (rbx - 0.5) * 0.42 +
            (inPos ? 0.07 : -0.03) +
            (team.ins.defensiveLine - 3) * 0.02 +
            0.03;
          y =
            0.5 +
            (s.y - 0.5) * (inPos ? 1 + (team.ins.width - 3) * 0.07 : 0.82) +
            (rby - 0.5) * 0.22;
          x += 0.012 * smoothNoise(seedHash, sideNum * 16 + slot, 1, t);
          y += 0.015 * smoothNoise(seedHash, sideNum * 16 + slot, 2, t);
          if (!inPos) {
            const d = (x - rbx) ** 2 + (y - rby) ** 2;
            if (d < nearestD) {
              nearestD = d;
              nearest = slot;
            }
          }
        }
        return [clamp(x, 0.01, 0.99), clamp(y, 0.02, 0.98)];
      });
      // Topa en yakın savunmacı baskı yapar.
      if (nearest >= 0) {
        const p = rel[nearest]!;
        rel[nearest] = [p[0] + (rbx - p[0]) * 0.5, p[1] + (rby - p[1]) * 0.5];
      }
      // Topu taşıyan oyuncu topun yanında.
      if (carrier.side === side) {
        const p = rel[carrier.slot]!;
        rel[carrier.slot] = [p[0] + (rbx - p[0]) * 0.85, p[1] + (rby - p[1]) * 0.85];
      }
      for (const [x, y] of rel) out[side].push(...toAbs(side, x, y));
    }
    return {
      t: Math.round(t * 10) / 10,
      ball: [Math.round(bx), Math.round(by)],
      home: out.home,
      away: out.away,
    };
  };
}

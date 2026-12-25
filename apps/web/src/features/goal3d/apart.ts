import * as THREE from "three";
import type { FoulScene } from "./staging";

/**
 * Yerde yatan oyuncunun yeri açık kalır (Burak, 2026-12-25): kayıtta top ve faulü yapan çoğu kez
 * onun üstünde duruyordu; ekranda top gövdeye giriyor, rakip üstüne basıyordu.
 */
const DOWN = 0.7;
const UP = 1.2;
/** Düşenin yerde kaldığı süre (staging.ts › DOWN) ve doğrulma payı. */
const STAY = 5.6;
/** Yatanın kalçasının çevresinde boş kalan yarıçap (m). */
export const ROOM = { ball: 1.25, fouler: 1.4 } as const;

/** O an yerde yatan (ya da kalkmakta olan) oyuncunun faulü ve payı, yoksa boş. */
export function lyingFoul(fouls: readonly FoulScene[], t: number) {
  const foul = fouls.find((f) => t > f.t + 0.3 && t < f.t + STAY + UP);
  if (!foul) return undefined;
  const weight =
    THREE.MathUtils.smoothstep(t, foul.t + 0.3, foul.t + 0.3 + DOWN) *
    (1 - THREE.MathUtils.smoothstep(t, foul.t + STAY, foul.t + STAY + UP));
  return { foul, weight };
}

/** `x, z`'yi yatanın çevresindeki boşluğun dışına iter; dışarıdaysa dokunmaz. */
export function apart(
  x: number,
  z: number,
  lying: { x: number; z: number },
  room: number,
  weight: number,
): [number, number] {
  const dx = x - lying.x;
  const dz = z - lying.z;
  const gap = Math.hypot(dx, dz);
  if (gap >= room) return [x, z];
  // Tam üstündeyse kameraya doğru.
  const [ux, uz] = gap > 0.05 ? [dx / gap, dz / gap] : [0, 1];
  const push = (room - gap) * weight;
  return [x + ux * push, z + uz * push];
}

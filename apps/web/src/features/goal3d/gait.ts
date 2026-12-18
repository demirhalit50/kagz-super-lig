import * as THREE from "three";
import { interpolateFrame } from "../match/replay";
import type { Movement } from "./spacing";
import type { Side } from "@kagz/shared";

// Kadro sırasından bağımsız, oyuncuya ait sabit adım ve kol ritmi.
export function runningStyle(id: string) {
  let seed = 2166136261;
  for (let i = 0; i < id.length; i++) seed = Math.imul(seed ^ id.charCodeAt(i), 16777619);
  const sample = () => {
    seed = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b);
    return seed / 2147483648;
  };
  const tempo = sample();
  return {
    cadence: 1 + tempo * 0.085,
    arm: sample() * 0.145 - tempo * 0.035,
    knee: 0.095 + sample() * 0.085,
    lean: sample() * 0.075,
    shoulder: 1 + sample() * 0.44,
    width: 0.07 + sample() * 0.065,
  };
}

// Yönlü açı 180° saha dönüşünde değişmez. Duruşta ve konum sıçramasında
// sonraki hareketi tahmin etme. Mesafeler 200 ms içinde desimetre cinsinden.
export function cutLoad(ax: number, az: number, bx: number, bz: number) {
  const a = Math.hypot(ax, az),
    b = Math.hypot(bx, bz);
  if (Math.max(a, b) > 26 || Math.min(a, b) < 1.5) return 0;
  const turn = Math.atan2(az * bx - ax * bz, ax * bx + az * bz);
  return (
    THREE.MathUtils.clamp(turn / 1.18, -1, 1) * THREE.MathUtils.smoothstep(Math.min(a, b), 1.5, 6)
  );
}

export function upcomingCut(m: Movement | undefined, t: number) {
  if (!m || !m.frames.length) return;
  const sample = (at: number) => interpolateFrame(m.frames, at, m.interval)!;
  const a = sample(t - 0.14),
    b = sample(t + 0.06),
    c = sample(t + 0.26);
  return (side: Side, i: number) => {
    const x = i * 2,
      z = x + 1;
    return cutLoad(
      b[side][x]! - a[side][x]!,
      b[side][z]! - a[side][z]!,
      c[side][x]! - b[side][x]!,
      c[side][z]! - b[side][z]!,
    );
  };
}

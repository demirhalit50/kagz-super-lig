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

// İki eşit aralıktaki hız farkı. 200 ms'de 2 dm fark, 5 m/s² yavaşlamadır.
export function brakeLoad(before: number, after: number) {
  if (before > 26 || after > 26) return 0;
  return (
    THREE.MathUtils.smoothstep(before, 4, 9) * THREE.MathUtils.smoothstep(before - after, 1.4, 6.2)
  );
}

export function upcomingStep(m: Movement | undefined, t: number) {
  if (!m || !m.frames.length) return;
  const sample = (at: number) => interpolateFrame(m.frames, at, m.interval)!;
  const a = sample(t - 0.14),
    b = sample(t + 0.06),
    c = sample(t + 0.26);
  return (side: Side, i: number) => {
    const x = i * 2,
      z = x + 1;
    const ax = b[side][x]! - a[side][x]!,
      az = b[side][z]! - a[side][z]!;
    const bx = c[side][x]! - b[side][x]!,
      bz = c[side][z]! - b[side][z]!;
    return {
      cut: cutLoad(ax, az, bx, bz),
      brake: brakeLoad(Math.hypot(ax, az), Math.hypot(bx, bz)),
    };
  };
}

// Krampon bacak salınımının tepesinden hemen önce topa yetişir.
// İki temas arasında top oyuncudan hızlı çıkar, çimde yavaşlar.
// Kat edilen yolun doğrusal kısmı zaten oyuncu konumunda bulunuyor.
export function dribbleStep(
  stride: number,
  speed: number,
  foot: number,
  pressure: number,
  brake: number,
  cut: number,
) {
  const sprint = THREE.MathUtils.smoothstep(speed, 2, 7);
  const moving = THREE.MathUtils.smoothstep(speed, 0.12, 0.85);
  const step = 2 * stride + 0.135 + 0.235 * sprint ** 2;
  const phase = step % 1;
  const leg = Math.round(step);
  const side = THREE.MathUtils.lerp(foot, Math.cos(Math.PI * step), moving);
  const free = (1 - 0.65 * pressure) * (1 - 0.72 * brake) * (1 - 0.5 * Math.abs(cut));
  const preferred = (Math.floor(step) % 2 === 0 ? 1 : -1) === foot;
  const push = (0.105 + (preferred ? 0.32 : 0.18) * sprint) * free;
  const roll = 4 * phase * (1 - phase);
  const touch = 1 - THREE.MathUtils.smoothstep(Math.abs(step - leg), 0.018, 0.17);
  return {
    side,
    reach: 0.54 + 0.14 * sprint + push * roll - 0.17 * brake - 0.09 * pressure,
    touch,
  };
}

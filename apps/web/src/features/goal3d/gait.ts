import * as THREE from "three";

import { playFrame } from "./play-track";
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
  const sample = (at: number) => playFrame(m.frames, at, m.interval)!;
  const a = sample(t - 0.14),
    b = sample(t + 0.06),
    c = sample(t + 0.26);
  // 2 Hz kayıtta iki kısa ölçüm de aynı yayın üzerinde kalabiliyor.
  // Daha geniş pencere fren ve ilk adım hazırlığını bir basış önce başlatır.
  const before = sample(t - 0.34),
    after = sample(t + 0.46);
  const smooth = THREE.MathUtils.smoothstep;
  return (side: Side, i: number) => {
    const x = i * 2,
      z = x + 1;
    const ax = b[side][x]! - a[side][x]!,
      az = b[side][z]! - a[side][z]!;
    const bx = c[side][x]! - b[side][x]!,
      bz = c[side][z]! - b[side][z]!;
    const ux = (b[side][x]! - before[side][x]!) / 2,
      uz = (b[side][z]! - before[side][z]!) / 2;
    const vx = (after[side][x]! - b[side][x]!) / 2,
      vz = (after[side][z]! - b[side][z]!) / 2;
    const u = Math.hypot(ux, uz),
      v = Math.hypot(vx, vz);
    const from = Math.hypot(ax, az),
      to = Math.hypot(bx, bz);
    if (!(Math.max(u, v, from, to) <= 26)) return { cut: 0, brake: 0, start: 0 };
    const sharp = cutLoad(ax, az, bx, bz);
    const arc = Math.atan2(uz * vx - ux * vz, ux * vx + uz * vz);
    const bend = THREE.MathUtils.clamp(arc / 1.14, -1, 1) * smooth(Math.min(u, v), 1.1, 4.9);
    const cut = Math.abs(sharp) > Math.abs(bend) ? sharp : bend;
    const plant = smooth(Math.abs(arc), 0.65, 2.3) * smooth(u, 2.8, 8) * smooth(v, 1.5, 4);
    return {
      cut,
      brake: Math.max(
        brakeLoad(from, to),
        smooth(u, 2.8, 7) * smooth(u - v, 0.85, 5.2),
        plant * 0.94,
      ),
      start: smooth(v, 2.7, 7) * smooth(v - u, 0.9, 5.8) * (1 - plant),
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
  // Açık alanda uzun dokunuşu kısa bir kontrol adımı izler.
  // Yavaşken de top her adımda ayaktan biraz ayrılır: yapışık gitmez.
  const jog = THREE.MathUtils.smoothstep(speed, 0.8, 3.6);
  const push = (0.12 + (preferred ? 0.2 : 0.1) * jog + (preferred ? 0.52 : 0.2) * sprint) * free;
  const roll = 4 * phase * (1 - phase) * (1.16 - 0.32 * phase);
  const touch = 1 - THREE.MathUtils.smoothstep(Math.abs(step - leg), 0.028, 0.205);
  return {
    side,
    reach: 0.54 + 0.14 * sprint + push * roll - 0.17 * brake - 0.09 * pressure,
    touch,
  };
}

// Sol ayağın destek ortasını ortak faza getir. Paket modelin adımı ile
// sekiz yönlü kliplerdeki krampon yüksekliklerinden ölçülen döngü farkları.
const phaseShift: Record<string, number> = {
  jogF: 0.27,
  jogFL: 0.78,
  jogL: 0.49,
  jogBL: 0.44,
  jogB: 0.5,
  jogBR: 0.04,
  jogR: 0.94,
  jogFR: 0.86,
};

export function locomotionPhase(clip: string, stride: number) {
  return (stride + (phaseShift[clip] ?? 0)) % 1;
}

// Açık alanda bir uzun dokunuş + bir topsuz adım. Yüksek hızda bile
// yön değiştiren veya baskı gören oyuncu tekrar çift ayak kontrolüne döner.
export function carryCycle(
  stride: number,
  speed: number,
  foot: number,
  pressure: number,
  brake: number,
  cut: number,
  freedom = 0,
) {
  const sprint = THREE.MathUtils.smoothstep(speed, 4.1, 6.6);
  const free = freedom * sprint * (1 - pressure) ** 2 * (1 - brake) * (1 - Math.abs(cut));
  // Krampon öne döndükten sonra, yere basmadan hemen önce buluş.
  const short = dribbleStep(stride, speed, foot, pressure, brake, cut);
  const u = (stride + (foot > 0 ? 0.035 : 0.535)) % 1;
  const hit = 1 - THREE.MathUtils.smoothstep(Math.min(u, 1 - u), 0.018, 0.123);
  const roll = 4 * u * (1 - u) * (1.22 - 0.44 * u);
  return {
    reach: THREE.MathUtils.lerp(short.reach, 0.56 + 0.93 * roll, free),
    side: THREE.MathUtils.lerp(short.side, foot * (1 - 0.63 * roll), free),
    touch: THREE.MathUtils.lerp(short.touch, hit, free),
  };
}

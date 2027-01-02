import { PITCH_LENGTH, PITCH_WIDTH, type PositionFrame, type Side } from "@kagz/shared";
import { mirrorFrame } from "../match/replay";
import type { AirStep } from "./aerial";
import type { Hold } from "./staging";
import { cornerActs, cornerBall, type CornerScene } from "./corner-scene";
import { claimActs, claimBall, type Claim } from "./claim";
import { throwActs, throwBall, type ThrowScene } from "./throw-in";

/**
 * Korner ve taç sahnelerinin (corner-scene.ts, throw-in.ts) çizime verdiği iki şey: oyuncunun o
 * anki duruşu ve topun yeri. Yerler desimetre kayıttan, çıktı metre dünyadan (y yukarı); devre
 * değişiminde saha 180° döner. Yalnızca görüntüdür, kayıt ve olay değişmez.
 */
export type SetActKind =
  "throw" | "place" | "call" | "mark" | "chest" | "claim" | "punch" | "leap" | "wait";

export interface SetAct {
  kind: SetActKind;
  weight: number;
  /** Bakış yönü (dünya, radyan) ve ne kadar kesin olduğu. */
  yaw: number;
  turn: number;
  /** Ellerin ya da alnın gittiği yer (dünya, m): top, topun konduğu yer, tutulan rakip. */
  x: number;
  y: number;
  z: number;
  /** Harekete göre: taçta gövdenin yaylanması (− geri, + ileri), sıçramada temasa göre saat. */
  phase: number;
  /** Taçta ayakların açıklığı (uzun taçta öndeki ayak), adam tutmada uzanan el (+1 sol). */
  side: number;
  /** Eğilme (topu yerden alma ya da yere koyma), 0–1. */
  stoop: number;
  defending?: boolean;
  /** Geri geri açılırken adımlar koşu yönüne değil gövdeye göre atılır. */
  back?: boolean;
}

export interface SetBall {
  x: number;
  z: number;
  /** Topun yerden açıklığı (m; yerde 0). */
  height: number;
  /** Var olan yola geçiş payı: 1 tamamen bu yol. */
  weight: number;
  /** Yükseklik ayrı söner: göğüsten inen top kayıttaki yatay yolunda düşer. */
  lift: number;
}

export interface SetPlays {
  corners: CornerScene[];
  throws: ThrowScene[];
  claims?: Claim[];
}

export const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
export const smooth = (a: number, b: number, v: number) => {
  const u = clamp((v - a) / (b - a));
  return u * u * (3 - 2 * u);
};
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;
export const GRAVITY = 9.81;
export const spotOf = (f: PositionFrame, side: Side, slot: number): [number, number] => [
  f[side][2 * slot]!,
  f[side][2 * slot + 1]!,
];
/** Faulde yatan ya da başka sahnede tutulan oyuncu bırakıldıkça duran top sahnesine geçer (0–1). */
export const freeOf = (holds: readonly Hold[], side: Side, slot: number, t: number) => {
  let k = 1;
  for (const h of holds)
    if (h.side === side && h.slot === slot && t < h.end) k = Math.min(k, smooth(h.until, h.end, t));
  return k;
};
/** Desimetre kayıttan dünyaya; devre değiştiyse saha döner. */
export const world = (x: number, y: number, swapped: boolean): [number, number] => {
  const s = swapped ? -0.1 : 0.1;
  return [(x - PITCH_LENGTH / 2) * s, (y - PITCH_WIDTH / 2) * s];
};
export const actKey = (side: Side, slot: number) => (side === "home" ? 0 : 11) + slot;

/** Çizilen kare devre değişiminde aynalanmıştır; sahneler kayıttaki yönde kuruludur. */
const recorded = (f: PositionFrame, swapped: boolean) => (swapped ? mirrorFrame(f) : f);

/** O an duran top sahnesinde olan oyuncuların duruşu (anahtar: ev 0–10, deplasman 11–21). */
export function setActs(
  { corners, throws, claims }: SetPlays,
  f: PositionFrame,
  t: number,
  swapped: boolean,
): Map<number, SetAct> | undefined {
  const c = corners.find((s) => t > s.from && t < s.land + 1.6);
  if (c) return cornerActs(c, recorded(f, swapped), t, swapped);
  // Taçtan hemen sonra gelen ortada kalecinin yumruğu, biten taç sahnesinden önce gelir.
  const claim = claims?.length ? claimActs(claims, recorded(f, swapped), t, swapped) : undefined;
  if (claim) return claim;
  const s = throws.find((s) => t > s.start && t < s.end + 0.2);
  return s ? throwActs(s, recorded(f, swapped), t, swapped) : undefined;
}

/** Topun duran top sahnesindeki yeri; sahne yoksa `undefined`. `met`: kafayla buluştuğu an. */
export function setBall(
  { corners, throws, claims }: SetPlays,
  f: PositionFrame,
  t: number,
  swapped: boolean,
  met?: number,
): SetBall | undefined {
  const c = corners.find((s) => t > s.from && t < s.land + 1.6);
  if (c) return cornerBall(c, recorded(f, swapped), t, swapped, met);
  const s = throws.find((s) => t > s.dead - 0.7 && t < s.land + 0.7);
  if (s) return throwBall(s, recorded(f, swapped), t, swapped, met);
  return claims?.length ? claimBall(claims, recorded(f, swapped), t, swapped) : undefined;
}

/** Topun yerçekimiyle çizdiği yay: iki uç yüksekliği ve uçuş süresinden. */
export const arc = (from: number, to: number, seconds: number, u: number) =>
  from + (to - from) * u + (GRAVITY / 2) * Math.min(2.1, seconds) ** 2 * u * (1 - u);

/** Kafaya çıkan oyuncu, açık oyundaki hava topunun pozuyla sıçrar (aerial-pose.ts). */
export const leapStep = (p: SetAct): AirStep => ({
  shoulder: 0,
  cx: p.x,
  cz: p.z,
  x: p.x,
  z: p.z,
  height: p.y,
  yaw: p.yaw,
  kind: "header",
  defending: !!p.defending,
  phase: p.phase,
  foot: p.side,
  jump: p.defending ? 0.33 : 0.38,
  weight: p.weight,
});

import type { Side } from "@kagz/shared";

/**
 * Topun izi ve saha koordinatları (yalnızca görsel; skoru ve olayları ETKİLEMEZ). Oyuncu ve top
 * hareketi `movement.ts`'de bu izden hesaplanır.
 */

/** Saha ölçüleri (desimetre). `@kagz/shared` PITCH_LENGTH/PITCH_WIDTH ile aynı olmalı (test eder). */
export const PITCH_L = 1050;
export const PITCH_W = 680;

/** Oyunun durumu: duran toplarda oyuncular özel dizilişe geçer (`movement.ts`). */
export type BallPhase =
  | "open"
  | "kickoff"
  | "goal"
  | "corner"
  | "penalty"
  | "freeKick"
  | "goalKick"
  | "out"
  | "throwIn"
  | "longThrow";

/**
 * Topun izi: top `t` anında bu noktada, `side` takımının `holder` yuvasında (−1: kimsede değil,
 * ör. ağlarda). Yalnızca görsel; sonucu etkilemez.
 */
export interface Keyframe {
  t: number;
  /** Mutlak top konumu (desimetre). */
  x: number;
  y: number;
  side: Side;
  holder: number;
  /**
   * `speed` varsa top buraya bir vuruşla geldi (pas, orta, şut; m/s); yoksa taşındı. `kickAt`
   * vuruş anı; verilmezse varış anından (`t`) uçuş süresi kadar geriye.
   */
  speed?: number;
  kickAt?: number;
  /** Duran top: top bu noktaya konur (santra, korner, penaltı, serbest vuruş, kale vuruşu, taç). */
  place?: boolean;
  phase: BallPhase;
}

/**
 * Kavganın süresi ve karışanlar (yalnızca görsel; GAME_DESIGN › Derbiler › Kavga). `players`
 * 0–10 ev sahibi, 11–21 deplasman yuvası: başlatan, karşısındaki ve kart görenler. Oyuncular
 * `t0`–`t1` arasında topun o anki yerine (faulün yeri) koşup itişir.
 */
export interface BrawlSpot {
  t0: number;
  t1: number;
  players: readonly number[];
}

/** Takıma göreli (0–1) koordinatı mutlak desimetreye çevirir. */
export function toAbs(side: Side, fx: number, fy: number): [number, number] {
  return side === "home"
    ? [Math.round(fx * PITCH_L), Math.round(fy * PITCH_W)]
    : [Math.round((1 - fx) * PITCH_L), Math.round((1 - fy) * PITCH_W)];
}

/** Topun vuruş hızları (m/s; yalnızca görsel). */
export const BALL_SPEED = { pass: 16, longBall: 22, cross: 20, shot: 28, throwIn: 12 } as const;

/**
 * Taç noktası: takıma göreli boy `fx` (0–1), sol (koridor 0) ya da sağ (koridor 2) yan çizgide.
 * `out` ise top çizginin üstünde (çıktığı an), değilse atan oyuncunun ayağının dibinde.
 */
export function touchlinePoint(side: Side, fx: number, lane: 0 | 2, out = false): [number, number] {
  const fy = out ? 0 : 0.004;
  return toAbs(side, fx, lane === 0 ? fy : 1 - fy);
}

/** Korner noktası: takımın hücum ettiği kalenin sol (koridor 0) ya da sağ köşesi. */
export function cornerPoint(side: Side, lane: 0 | 2): [number, number] {
  return toAbs(side, 0.995, lane === 0 ? 0.01 : 0.99);
}

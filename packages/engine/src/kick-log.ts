import type { Side } from "@kagz/shared";

/**
 * Pas çıkış kaydı (yalnızca ölçüm ve test; `decision-log.ts` deseni): arkadaşa giden her pas, uzun
 * top ve ortanın ayaktan çıktığı anda alıcının ofsayt çizgisine göre yeri. Kayıt yalnızca
 * `recordKicks` içinde açıktır ve maçı değiştirmez.
 */
export interface KickRecord {
  t: number;
  side: Side;
  /** Alıcının yuvası. */
  receiver: number;
  /** Alıcı, ofsayt çizgisinin bu kadar ilerisinde (m; eksi: gerisinde). */
  over: number;
  /** Bayrak kalkacak pas (koşucu çizginin ilerisinde olmalı). */
  offside: boolean;
}

let sink: KickRecord[] | null = null;

/** `fn` çalışırken çıkan pasları kaydeder (iç içe çağrılamaz). */
export function recordKicks<T>(fn: () => T): { result: T; kicks: KickRecord[] } {
  if (sink) throw new Error("recordKicks iç içe çağrılamaz");
  const kicks: KickRecord[] = [];
  sink = kicks;
  try {
    return { result: fn(), kicks };
  } finally {
    sink = null;
  }
}

/** Pas çıktı (`movement.ts`): kayıt kapalıyken hiçbir şey yapmaz. */
export function noteKick(record: () => KickRecord): void {
  sink?.push(record());
}

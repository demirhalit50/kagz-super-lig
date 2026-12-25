import { BASE_PLAYBACK_RATE } from "@kagz/shared";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

/**
 * Maç sonu sahnesi (Burak, 2026-12-22): saat son düdükte durur, 3D sahne kısa bir süre daha oynar
 * (goal3d/finale.ts). Canlı maçta sayfa rapora geçmeden önce bu sahnenin bitmesini bekler; 2D
 * izleyende sahne olmadığı için beklenmez.
 */
let playing = false;
const listeners = new Set<() => void>();
function setPlaying(value: boolean) {
  if (playing === value) return;
  playing = value;
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Maç sonu sahnesi şu an oynuyor mu (3D maç ekranı açıkken). */
export const useFinalePlaying = () => useSyncExternalStore(subscribe, () => playing);

/** Rapora hemen geçmek isteyen sahneyi atlar. */
export const skipFinale = () => setPlaying(false);

/**
 * Son düdükten sonra geçen maç saniyesi: `end`e gelince gerçek zamanla ilerler, `length`te durur.
 * Saat geri sarılırsa sıfırlanır. `end` null: maç bitmedi ya da kayıt eksik.
 */
export function useFinaleClock(t: number, end: number | null, length: number): number {
  const [extra, setExtra] = useState(0);
  const over = end !== null && t >= end;
  const value = useRef(0);
  useEffect(() => {
    if (!over) {
      value.current = 0;
      setExtra(0);
      return;
    }
    setPlaying(true);
    let raf = 0;
    let last: number | null = null;
    const tick = (now: number) => {
      // Sekme arkadayken biriken süre bir anda geçmesin.
      const dt = last === null ? 0 : Math.min(0.1, (now - last) / 1000);
      last = now;
      value.current = Math.min(length, value.current + dt * BASE_PLAYBACK_RATE);
      setExtra(value.current);
      if (value.current < length) raf = requestAnimationFrame(tick);
      else setPlaying(false);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      setPlaying(false);
    };
  }, [over, length]);
  return over ? extra : 0;
}

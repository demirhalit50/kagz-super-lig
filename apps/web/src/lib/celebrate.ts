import { useEffect, useSyncExternalStore } from "react";

/**
 * Kutlama (arayüz incelemesi, madde 11): transferi kazanınca, ödül ya da kupa gelince, oyuncu
 * gelişince ekranda kısa bir konfeti ve tek satırlık bir kart belirir. Her olay bu cihazda bir
 * kez kutlanır (`onceKey` tarayıcıda saklanır); "hareketi azalt" açıkken konfeti yoktur.
 */
export interface Celebration {
  id: number;
  title: string;
  subtitle?: string;
  /** `big`: şampiyonluk, ödül, transfer. `small`: günlük gelişim gibi küçük sevinçler. */
  size: "big" | "small";
}

const SEEN_KEY = "kagz.celebrated";
/** Saklanan anahtar sayısı; eskiler düşer. */
const SEEN_LIMIT = 300;
/** Kartın ekranda kalma süresi (ms). */
export const CELEBRATION_MS = { big: 3600, small: 2600 } as const;

let current: Celebration | null = null;
let nextId = 1;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function emit(next: Celebration | null) {
  current = next;
  for (const l of listeners) l();
}

function readSeen(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]") as unknown;
    return Array.isArray(raw) ? raw.filter((k): k is string => typeof k === "string") : [];
  } catch {
    return [];
  }
}

/**
 * Anahtarı bu cihazda görülmüş sayar; daha önce görüldüyse `false` döner. Birkaç olayı tek
 * kutlamada toplamak için (ör. aynı anda kazanılan iki transfer) doğrudan da kullanılır.
 */
export function claimOnce(key: string): boolean {
  const seen = readSeen();
  if (seen.includes(key)) return false;
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...seen, key].slice(-SEEN_LIMIT)));
  } catch {
    // Depolama kapalıysa bu oturumda yine de bir kez gösterilir.
  }
  return true;
}

/**
 * Kutlamayı başlatır. `onceKey` verilirse aynı olay bu cihazda yalnızca ilk kez kutlanır.
 * Gösterildiyse `true` döner.
 */
export function celebrate(
  what: { title: string; subtitle?: string; size?: Celebration["size"] },
  onceKey?: string,
): boolean {
  if (onceKey && !claimOnce(onceKey)) return false;
  const size = what.size ?? "big";
  if (timer) clearTimeout(timer);
  emit({ id: nextId++, title: what.title, subtitle: what.subtitle, size });
  timer = setTimeout(dismissCelebration, CELEBRATION_MS[size]);
  return true;
}

export function dismissCelebration() {
  if (timer) clearTimeout(timer);
  timer = undefined;
  if (current) emit(null);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const snapshot = () => current;

export const useCelebration = () => useSyncExternalStore(subscribe, snapshot, snapshot);

/**
 * Sayfa verisi gelince bir kez kutlar: `what` boş (`null`) değilse ve `onceKey` daha önce
 * kutlanmadıysa. Aynı sayfaya yeniden girince tekrar etmez.
 */
export function useCelebrateOnce(
  onceKey: string | null,
  what: { title: string; subtitle?: string; size?: Celebration["size"] } | null,
) {
  const title = what?.title;
  const subtitle = what?.subtitle;
  const size = what?.size;
  useEffect(() => {
    if (!onceKey || !title) return;
    celebrate({ title, subtitle, size }, onceKey);
  }, [onceKey, title, subtitle, size]);
}

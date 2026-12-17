import { useSyncExternalStore } from "react";

/**
 * Ortak bildirim şeridi (arayüz incelemesi, madde 10): bir işlem bitince ekranın üstünde kısa bir
 * satır belirir ("Teklifin verildi"). Sayfalar `toast("…")` çağırır; değişiklik yapan sunucu
 * işlemleri (`useMutation`) `meta.success` ile mesajını verir, şeridi `main.tsx` gösterir.
 */
export type ToastTone = "success" | "error" | "info";

export interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

/** Aynı anda en çok bu kadar satır görünür; eskisi düşer. */
const MAX_VISIBLE = 3;
/** Satırın ekranda kalma süresi (ms); hata biraz daha uzun kalır. */
export const TOAST_MS: Record<ToastTone, number> = { success: 3200, info: 3200, error: 5200 };

let items: readonly ToastItem[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const timers = new Map<number, ReturnType<typeof setTimeout>>();

function emit(next: readonly ToastItem[]) {
  items = next;
  for (const l of listeners) l();
}

export function toast(message: string, tone: ToastTone = "success"): number {
  const id = nextId++;
  // Aynı mesaj üst üste gelirse (çift tıklama, iki uç) tek satır kalır.
  const rest = items.filter((t) => t.message !== message || t.tone !== tone);
  for (const t of items) if (!rest.includes(t)) clearTimer(t.id);
  const kept = rest.slice(-(MAX_VISIBLE - 1));
  for (const t of rest) if (!kept.includes(t)) clearTimer(t.id);
  emit([...kept, { id, message, tone }]);
  timers.set(
    id,
    setTimeout(() => dismissToast(id), TOAST_MS[tone]),
  );
  return id;
}

function clearTimer(id: number) {
  const timer = timers.get(id);
  if (timer !== undefined) clearTimeout(timer);
  timers.delete(id);
}

export function dismissToast(id: number) {
  clearTimer(id);
  if (items.some((t) => t.id === id)) emit(items.filter((t) => t.id !== id));
}

/** Testler için: bütün satırları ve sayaçları temizler. */
export function resetToasts() {
  for (const id of [...timers.keys()]) clearTimer(id);
  emit([]);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const snapshot = () => items;

export const useToasts = () => useSyncExternalStore(subscribe, snapshot, snapshot);

/**
 * `useMutation({ meta: { success } })`: işlem başarıyla bitince şeritte çıkacak mesaj. Fonksiyon
 * verilirse yanıta ve gönderilen değere göre seçilir; `null` dönerse mesaj çıkmaz.
 */
export type SuccessMessage = string | ((data: unknown, variables: unknown) => string | null);

export function successMessage(
  meta: Record<string, unknown> | undefined,
  data: unknown,
  variables: unknown,
): string | null {
  const m = meta?.success as SuccessMessage | undefined;
  if (!m) return null;
  return typeof m === "function" ? m(data, variables) : m;
}

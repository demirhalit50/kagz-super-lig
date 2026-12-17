/**
 * "Hareketi azalt" açık mı? Ölçülemeyen ortamda (ör. testlerdeki jsdom) hareket yok sayılır;
 * böylece sayılar ve listeler son hâlini hemen gösterir.
 */
export function prefersCalm(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return true;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

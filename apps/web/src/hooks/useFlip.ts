import { useLayoutEffect, useRef } from "react";
import { prefersCalm } from "@/lib/motion";

/**
 * Sırası değişen listede satırlar yeni yerine kayarak gider (FLIP; arayüz incelemesi, madde 12):
 * canlı puan durumunda takımın kaç sıra çıktığı, açık artırmada geçilen teklifin öne gelişi
 * gözle izlenir. `keys`, kabın doğrudan çocuklarıyla aynı sıradadır. "Hareketi azalt" açıkken ve
 * ilk görünüşte hareket yoktur.
 */
export function useFlip<T extends HTMLElement>(keys: readonly string[]) {
  const ref = useRef<T>(null);
  const tops = useRef(new Map<string, number>());
  const order = keys.join("\u0000");

  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const base = root.getBoundingClientRect().top;
    const next = new Map<string, number>();
    const calm = prefersCalm();
    const list = order ? order.split("\u0000") : [];
    list.forEach((key, i) => {
      const el = root.children[i] as HTMLElement | undefined;
      if (!el) return;
      const top = el.getBoundingClientRect().top - base;
      next.set(key, top);
      const before = tops.current.get(key);
      if (calm || before === undefined || Math.abs(before - top) < 1) return;
      el.animate?.([{ transform: `translateY(${before - top}px)` }, { transform: "none" }], {
        duration: 380,
        easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
      });
    });
    tops.current = next;
  }, [order]);

  return ref;
}

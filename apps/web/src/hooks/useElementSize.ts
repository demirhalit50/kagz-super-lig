import { useEffect, useState, type RefObject } from "react";

export interface ElementSize {
  width: number;
  height: number;
}

/**
 * Öğenin iç boyutu (px); boyut değiştikçe güncellenir. Ölçülemiyorsa (ör. `ResizeObserver` yoksa
 * ya da öğe henüz çizilmediyse) null: çağıran, CSS'teki varsayılan düzende kalır.
 */
export function useElementSize(ref: RefObject<Element | null>): ElementSize | null {
  const [size, setSize] = useState<ElementSize | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[entries.length - 1]?.contentRect;
      if (!rect) return;
      const next = { width: Math.round(rect.width), height: Math.round(rect.height) };
      setSize((cur) =>
        cur && cur.width === next.width && cur.height === next.height ? cur : next,
      );
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

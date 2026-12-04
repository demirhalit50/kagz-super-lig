import { useState } from "react";

/**
 * Değer kaç kez değişti (ilk görünüşte 0). Bir öğeye `key` olarak verilince öğe yeniden kurulur
 * ve CSS animasyonu (ör. `.value-pop`) her değişimde baştan oynar; ilk görünüşte oynamaz.
 */
export function useChangeCount(value: unknown): number {
  const [state, setState] = useState({ value, count: 0 });
  if (!Object.is(state.value, value)) {
    const next = { value, count: state.count + 1 };
    setState(next);
    return next.count;
  }
  return state.count;
}

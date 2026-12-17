import { renderHook } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  celebrate,
  CELEBRATION_MS,
  claimOnce,
  dismissCelebration,
  useCelebrateOnce,
  useCelebration,
} from "./celebrate";

describe("kutlama deposu", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    act(() => dismissCelebration());
    vi.useRealTimers();
  });

  it("kutlama görünür ve süresi dolunca kalkar", () => {
    const { result } = renderHook(() => useCelebration());
    act(() => void celebrate({ title: "Şampiyonluk!", subtitle: "3. sezon" }));
    expect(result.current).toMatchObject({ title: "Şampiyonluk!", size: "big" });
    act(() => vi.advanceTimersByTime(CELEBRATION_MS.big));
    expect(result.current).toBeNull();
  });

  it("aynı anahtar bu cihazda yalnızca bir kez kutlanır", () => {
    const { result } = renderHook(() => useCelebration());
    let shown = false;
    act(() => {
      shown = celebrate({ title: "Transfer tamam!" }, "auction:lot-1");
    });
    expect(shown).toBe(true);
    act(() => dismissCelebration());
    act(() => {
      shown = celebrate({ title: "Transfer tamam!" }, "auction:lot-1");
    });
    expect(shown).toBe(false);
    expect(result.current).toBeNull();
    // Başka olay yine kutlanır.
    expect(claimOnce("auction:lot-2")).toBe(true);
    expect(claimOnce("auction:lot-2")).toBe(false);
  });

  it("sayfa kancası veri gelince bir kez kutlar, yeniden girişte tekrar etmez", () => {
    const store = renderHook(() => useCelebration());
    const what = { title: "Ödül sizin!", subtitle: "Kürdon'dor: Ali Veli" };
    const first = renderHook(({ k }) => useCelebrateOnce(k, k ? what : null), {
      initialProps: { k: null as string | null },
    });
    expect(store.result.current).toBeNull();
    first.rerender({ k: "awards:3" });
    expect(store.result.current).toMatchObject({ title: "Ödül sizin!" });
    act(() => dismissCelebration());
    first.unmount();
    renderHook(() => useCelebrateOnce("awards:3", what));
    expect(store.result.current).toBeNull();
  });
});

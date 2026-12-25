import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { skipFinale, useFinaleClock, useFinalePlaying } from "./finale";

describe("maç sonu saati", () => {
  let now = 0;
  let frame: FrameRequestCallback | null = null;
  beforeEach(() => {
    now = 0;
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      frame = cb;
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {
      frame = null;
    });
  });
  afterEach(() => vi.unstubAllGlobals());
  const run = (seconds: number) =>
    act(() => {
      for (let i = 0; i < seconds * 20; i++) {
        const cb = frame;
        frame = null;
        now += 50;
        cb?.(now);
      }
    });

  it("son düdükten sonra ilerler, süre dolunca durur, geri sarılınca sıfırlanır", () => {
    const playing = renderHook(() => useFinalePlaying());
    const clock = renderHook(({ t }) => useFinaleClock(t, 5400, 30), {
      initialProps: { t: 5399 },
    });
    expect(clock.result.current).toBe(0);
    expect(playing.result.current).toBe(false);
    clock.rerender({ t: 5400 });
    expect(playing.result.current).toBe(true);
    run(2);
    expect(clock.result.current).toBeGreaterThan(4);
    expect(clock.result.current).toBeLessThan(8);
    run(12);
    expect(clock.result.current).toBe(30);
    expect(playing.result.current).toBe(false);
    clock.rerender({ t: 100 });
    expect(clock.result.current).toBe(0);
  });

  it("izleyen rapora hemen geçebilir; ekran kapanınca bekleme biter", () => {
    const playing = renderHook(() => useFinalePlaying());
    const clock = renderHook(() => useFinaleClock(10, 10, 30));
    expect(playing.result.current).toBe(true);
    act(() => skipFinale());
    expect(playing.result.current).toBe(false);
    clock.unmount();
    expect(playing.result.current).toBe(false);
  });

  it("maç bitmediyse çalışmaz", () => {
    const clock = renderHook(() => useFinaleClock(50, null, 30));
    run(1);
    expect(clock.result.current).toBe(0);
  });
});

import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AnimatedNumber } from "./animated-number";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const money = (n: number) => `€${n}`;

describe("sayarak değişen sayı", () => {
  it("hareket kapalıyken (ya da ölçülemiyorken) yeni değer hemen yazılır", () => {
    const view = render(<AnimatedNumber value={100} format={money} />);
    expect(view.container).toHaveTextContent("€100");
    view.rerender(<AnimatedNumber value={40} format={money} />);
    expect(view.container).toHaveTextContent("€40");
  });

  it("hareket serbestken eski değerden yenisine sayar; ekran okuyucu son değeri duyar", () => {
    vi.useFakeTimers();
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb));
    vi.stubGlobal("cancelAnimationFrame", () => {});
    const step = (to: number) =>
      act(() => {
        now = to;
        frames.shift()?.(to);
      });

    const view = render(<AnimatedNumber value={100} format={money} durationMs={1000} />);
    view.rerender(<AnimatedNumber value={0} format={money} durationMs={1000} />);
    expect(view.container).toHaveTextContent("€100");
    step(500);
    const mid = Number(view.container.querySelector("[aria-hidden]")!.textContent!.slice(1));
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(100);
    // Sayarken ekran okuyucuya yalnızca son değer verilir.
    expect(screen.getByText("€0")).toHaveClass("sr-only");
    step(1000);
    expect(view.container).toHaveTextContent("€0");
    expect(view.container.querySelector("[aria-hidden]")).toBeNull();
  });
});

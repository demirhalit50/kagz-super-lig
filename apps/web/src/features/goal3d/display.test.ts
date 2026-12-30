import { expect, it, vi } from "vitest";
import { openMatchGL, watchMatchSize } from "./display";

it("MSAA açılamazsa aynı tuvalde yumuşatmasız WebGL 2 dener", () => {
  const getContext = vi
    .fn()
    .mockReturnValueOnce(null)
    .mockReturnValue({ isContextLost: () => false });
  expect(openMatchGL({ getContext } as unknown as HTMLCanvasElement, true)).toBe(true);
  expect(getContext.mock.calls).toEqual([
    ["webgl2", { antialias: true }],
    ["webgl2", { antialias: false }],
  ]);
});
it("kaybolmuş bağlamı kullanmaz ve WebGL 1 oturumu açmaz", () => {
  const getContext = vi.fn().mockReturnValue({ isContextLost: () => true });
  expect(openMatchGL({ getContext } as unknown as HTMLCanvasElement, false)).toBe(false);
  expect(getContext.mock.calls).toEqual([["webgl2", { antialias: false }]]);
});

it("ResizeObserver yoksa pencereyi izler, kapandığında dinleyiciyi temizler", () => {
  vi.stubGlobal("ResizeObserver", undefined);
  try {
    const resize = vi.fn();
    const unwatch = watchMatchSize(document.createElement("div"), resize);
    window.dispatchEvent(new Event("resize"));
    unwatch();
    window.dispatchEvent(new Event("resize"));
    expect(resize).toHaveBeenCalledOnce();
  } finally {
    vi.unstubAllGlobals();
  }
});

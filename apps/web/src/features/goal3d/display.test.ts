import { expect, it, vi } from "vitest";
import { replayContext, openMatchGL, watchMatchSize } from "./display";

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

it("sürücünün devre dışı yanıtını ayırır ve olayı dinlemeyi bırakır", () => {
  const canvas = document.createElement("canvas");
  const stop = vi.spyOn(canvas, "removeEventListener");
  vi.spyOn(canvas, "getContext").mockImplementation(() => {
    canvas.dispatchEvent(
      Object.assign(new Event("webglcontextcreationerror"), {
        statusMessage: "GL_RENDERER = Disabled, Sandboxed = yes",
      }),
    );
    return null;
  });
  expect(replayContext(canvas, true, false)).toBe("disabled");
  expect(stop).toHaveBeenCalledWith("webglcontextcreationerror", expect.any(Function));
});

it("yeniden açılışta düşük güçte WebGL 2 ister ve kayıp bağlamı reddeder", () => {
  const canvas = document.createElement("canvas");
  const ctx = vi
    .spyOn(canvas, "getContext")
    .mockReturnValueOnce({ isContextLost: () => true } as unknown as ReturnType<
      HTMLCanvasElement["getContext"]
    >)
    .mockReturnValue({ isContextLost: () => false } as unknown as ReturnType<
      HTMLCanvasElement["getContext"]
    >);
  expect(replayContext(canvas, true, true)).toBe("unavailable");
  expect(replayContext(canvas, true, true)).toBeNull();
  expect(ctx).toHaveBeenCalledWith("webgl2", {
    alpha: false,
    antialias: false,
    powerPreference: "low-power",
  });
});

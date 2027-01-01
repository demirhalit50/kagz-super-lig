import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { startPitchRenderer } from "./pitch-renderer";

function setup() {
  const getContext = vi.fn(() => ({ isContextLost: () => false }));
  const canvas = Object.assign(new EventTarget(), { getContext }) as unknown as HTMLCanvasElement;
  const open = vi.fn(async () => {});
  const fallback = vi.fn();
  return { canvas, getContext, open, fallback };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("aynı karede bağlantı kaybı ve shader hatası yalnızca bir geçiş başlatır", async () => {
  const { canvas, open, fallback } = setup();
  const view = startPitchRenderer(canvas, "webgl", open, fallback);
  await vi.advanceTimersByTimeAsync(1);
  view.ready();
  await vi.advanceTimersByTimeAsync(21000);
  expect(fallback).not.toHaveBeenCalled();
  canvas.dispatchEvent(new Event("webglcontextlost"));
  view.fail();
  expect(fallback).toHaveBeenCalledTimes(1);
  expect(fallback).toHaveBeenCalledWith("recovery");
  expect(view.active()).toBe(false);
});

it("hafif bağlam MSAA olmadan açılır, ikinci kayıp işlemciye geçer", async () => {
  const { canvas, getContext, open, fallback } = setup();
  const view = startPitchRenderer(canvas, "recovery", open, fallback);
  await vi.advanceTimersByTimeAsync(300);
  expect(getContext).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(100);
  expect(getContext).toHaveBeenCalledWith("webgl2", {
    antialias: false,
    alpha: false,
    powerPreference: "low-power",
  });
  expect(open).toHaveBeenCalledTimes(1);
  view.fail();
  expect(fallback).toHaveBeenCalledWith("cpu");
});

it("kapanan tuvalin bekleyen denemesi ve olayları yeni tuvali etkilemez", async () => {
  const { canvas, open, fallback } = setup();
  const view = startPitchRenderer(canvas, "recovery", open, fallback);
  view.stop();
  await vi.advanceTimersByTimeAsync(25000);
  canvas.dispatchEvent(new Event("webglcontextlost"));
  expect(open).not.toHaveBeenCalled();
  expect(fallback).not.toHaveBeenCalled();
});

it("ilk çizim zaman aşımında bir kez hafif sahne denenir", async () => {
  const { canvas, open, fallback } = setup();
  startPitchRenderer(canvas, "webgl", open, fallback);
  await vi.advanceTimersByTimeAsync(21000);
  expect(fallback).toHaveBeenCalledTimes(1);
  expect(fallback).toHaveBeenCalledWith("recovery");
});

it("işlemci de açılamazsa döngü kurmadan 2D'ye döner", async () => {
  const { canvas, open, fallback } = setup();
  open.mockRejectedValueOnce(new Error("canvas"));
  startPitchRenderer(canvas, "cpu", open, fallback);
  await vi.advanceTimersByTimeAsync(21000);
  expect(fallback).toHaveBeenCalledTimes(1);
  expect(fallback).toHaveBeenCalledWith(null);
});

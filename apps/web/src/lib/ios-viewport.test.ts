import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PIN_HOLD_MS, isIosWebKit, startViewportPin, viewportShift } from "./ios-viewport";

const base = {
  innerHeight: 800,
  vvHeight: 800,
  vvOffsetTop: 0,
  vvScale: 1,
  editableFocused: false,
};

describe("iOS alt çubuk kayması: hesap", () => {
  it("kayma yoksa 0; offsetTop sıfırlanmadıysa o kadar aşağı", () => {
    expect(viewportShift(base)).toBe(0);
    expect(viewportShift({ ...base, vvOffsetTop: 300 })).toBe(300);
    // Görünür alan küçük kaldıysa (klavye açık gibi) çubuklar yukarı itilmez.
    expect(viewportShift({ ...base, vvHeight: 450 })).toBe(0);
  });

  it("yazı alanı odaktayken, yakınlaştırılmışken, 1 px ve görünür alanın %60'ından büyük kaymada 0", () => {
    expect(viewportShift({ ...base, vvOffsetTop: 300, editableFocused: true })).toBe(0);
    expect(viewportShift({ ...base, vvOffsetTop: 300, vvScale: 1.5 })).toBe(0);
    expect(viewportShift({ ...base, vvOffsetTop: 1 })).toBe(0);
    expect(viewportShift({ ...base, vvOffsetTop: 500 })).toBe(0);
  });

  it("iPhone ve iPadOS tanınır, Android tanınmaz", () => {
    const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15";
    expect(isIosWebKit({ userAgent: iphone, platform: "iPhone", maxTouchPoints: 5 })).toBe(true);
    expect(isIosWebKit({ userAgent: "Macintosh", platform: "MacIntel", maxTouchPoints: 5 })).toBe(
      true,
    );
    expect(isIosWebKit({ userAgent: "Macintosh", platform: "MacIntel", maxTouchPoints: 0 })).toBe(
      false,
    );
    expect(
      isIosWebKit({ userAgent: "Linux; Android 15", platform: "Linux", maxTouchPoints: 5 }),
    ).toBe(false);
  });
});

describe("iOS alt çubuk kayması: değişken", () => {
  class FakeViewport extends EventTarget {
    height = 800;
    offsetTop = 0;
    scale = 1;
  }
  let vv: FakeViewport;
  let win: Window;
  const shift = () => document.documentElement.style.getPropertyValue("--vv-shift");

  beforeEach(() => {
    vi.useFakeTimers();
    vv = new FakeViewport();
    win = Object.assign(Object.create(window) as Window, {
      visualViewport: vv,
      innerHeight: 800,
      navigator: { userAgent: "iPhone", platform: "iPhone", maxTouchPoints: 5 },
      document,
      addEventListener: window.addEventListener.bind(window),
      removeEventListener: window.removeEventListener.bind(window),
      requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(() => cb(0), 16) as never,
      cancelAnimationFrame: (id: number) => clearTimeout(id),
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    document.documentElement.style.removeProperty("--vv-shift");
  });

  it("kayma bir süre sürünce yazılır, düzelince hemen silinir; durdurunca temizlenir", () => {
    const stop = startViewportPin(win);
    vi.advanceTimersByTime(50);
    expect(shift()).toBe("");

    vv.offsetTop = 380;
    vv.dispatchEvent(new Event("resize"));
    vi.advanceTimersByTime(PIN_HOLD_MS / 2);
    expect(shift()).toBe("");
    vi.advanceTimersByTime(PIN_HOLD_MS);
    expect(shift()).toBe("380px");

    vv.offsetTop = 0;
    vv.dispatchEvent(new Event("scroll"));
    vi.advanceTimersByTime(20);
    expect(shift()).toBe("");

    vv.offsetTop = 200;
    vv.dispatchEvent(new Event("resize"));
    vi.advanceTimersByTime(PIN_HOLD_MS * 2);
    expect(shift()).toBe("200px");
    stop();
    expect(shift()).toBe("");
  });

  it("kısa süren kayma (Safari'nin geçici değeri) yazılmaz", () => {
    const stop = startViewportPin(win);
    vv.offsetTop = 300;
    vv.dispatchEvent(new Event("scroll"));
    vi.advanceTimersByTime(50);
    vv.offsetTop = 0;
    vv.dispatchEvent(new Event("scroll"));
    vi.advanceTimersByTime(PIN_HOLD_MS * 2);
    expect(shift()).toBe("");
    stop();
  });

  it("iOS dışında hiç çalışmaz", () => {
    const android = Object.assign(Object.create(win) as Window, {
      navigator: { userAgent: "Android", platform: "Linux", maxTouchPoints: 5 },
    });
    vv.offsetTop = 300;
    const stop = startViewportPin(android);
    vv.dispatchEvent(new Event("resize"));
    vi.advanceTimersByTime(PIN_HOLD_MS * 3);
    expect(shift()).toBe("");
    stop();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createPace,
  LEVELS,
  LOWEST,
  replayScale,
  savedLevel,
  saveLevel,
  startLevel,
} from "./quality";

describe("gol tekrarının kalite kademesi", () => {
  it("dahili ekran kartı ve telefon hafif, yazılımsal çizim en hafif, güçlü kart tam başlar", () => {
    expect(startLevel("ANGLE (Intel, Intel(R) UHD Graphics Direct3D11)", false)).toBe(2);
    expect(startLevel("ANGLE (Intel, Intel(R) Iris(R) Xe Graphics)", false)).toBe(1);
    expect(startLevel("Mali-G78", true)).toBe(1);
    expect(startLevel("Google SwiftShader", false)).toBe(LOWEST);
    expect(startLevel("ANGLE (NVIDIA, NVIDIA GeForce RTX 3060)", false)).toBe(0);
  });

  it("her kademe bir öncekinden ucuzdur ve çözünürlük piksel bütçesini aşmaz", () => {
    for (const [i, level] of LEVELS.entries()) {
      const scale = replayScale(1108, 552, 2, level);
      expect(1108 * 552 * scale * scale).toBeLessThanOrEqual(level.maxPixels * 1.03);
      if (i > 0) expect(scale).toBeLessThanOrEqual(replayScale(1108, 552, 2, LEVELS[i - 1]!));
    }
  });
});

describe("kademe hafızası", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.useRealTimers());

  it("aynı kartta hatırlanır, başka kartta ve üç gün sonra unutulur", () => {
    vi.useFakeTimers({ now: new Date("2026-12-22T10:00:00Z") });
    saveLevel("Intel UHD", 2);
    expect(savedLevel("Intel UHD")).toBe(2);
    expect(savedLevel("NVIDIA")).toBeNull();
    vi.setSystemTime(new Date("2026-12-26T10:00:00Z"));
    expect(savedLevel("Intel UHD")).toBeNull();
  });
});

it("kademe yalnızca kareler sürekli yavaşsa iner; gizli sekme sayılmaz", () => {
  const run = (ms: number, hidden = false) => {
    const pace = createPace(30, 20, 5);
    let now = 0;
    let drops = 0;
    for (let i = 0; i < 60; i++) if (pace.tick((now += ms), hidden)) drops++;
    return drops;
  };
  expect(run(16)).toBe(0);
  expect(run(60)).toBeGreaterThan(0);
  expect(run(60, true)).toBe(0);
});

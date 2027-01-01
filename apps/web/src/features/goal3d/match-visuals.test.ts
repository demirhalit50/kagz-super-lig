import { describe, expect, it } from "vitest";
import { cheerPose, CHEER_SECONDS } from "./cheer";
import { turfWear } from "./turf";

describe("Maç görselliği", () => {
  it("yumruk sevincinde kollar açılır, bitişte geri iner", () => {
    for (const seed of [0, 0.5, 1]) {
      const pose = (s: number) => cheerPose("fists", s, seed);
      expect(pose(0.4).left.upper[1]).toBeLessThan(0);
      expect(pose(2).left.upper[1]).toBeGreaterThan(0);
      expect(pose(CHEER_SECONDS).left.upper[1]).toBeLessThan(0);
    }
  });
  it("takım arkadaşının alkışı göğüsten baş üstüne geçer", () => {
    expect(cheerPose("clap", 0.1, 0.3).right.upper[1]).toBeLessThan(0);
    expect(cheerPose("clap", 2, 0.3).right.upper[1]).toBeGreaterThan(0.5);
  });
  it("iki kale ağzı eşit aşınır ve uzaktaki çim korunur", () => {
    for (const x of [40, 45, 50, 51, 52])
      for (const z of [0, 1, 3, 5]) {
        expect(turfWear(x, z)).toBeCloseTo(turfWear(-x, -z));
        expect(turfWear(x, z)).toBeLessThanOrEqual(1);
      }
    expect(turfWear(50, 1)).toBeGreaterThan(turfWear(28, 1));
  });
});

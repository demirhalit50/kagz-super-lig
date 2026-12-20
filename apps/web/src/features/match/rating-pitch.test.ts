import { describe, expect, it } from "vitest";
import { ratingPitchSpots } from "./rating-pitch";

const f442 = ["GK", "LB", "CB", "CB", "RB", "LM", "CM", "CM", "RM", "ST", "ST"].map(
  (position, slot) => ({ slot, position }),
);

describe("puan sahası yerleşimi", () => {
  it("ev sahibi alt yarıda: kaleci en altta, forvetler orta çizgiye yakın", () => {
    const s = ratingPitchSpots(f442, "home");
    expect(s.get(0)!.y).toBeGreaterThan(90);
    expect(s.get(9)!.y).toBeGreaterThan(50);
    expect(s.get(9)!.y).toBeLessThan(s.get(5)!.y);
    // Sol bek solda, sağ bek sağda.
    expect(s.get(1)!.x).toBeLessThan(s.get(4)!.x);
  });

  it("deplasman üst yarıda ve aynalanmış: sol beki sağ tarafta", () => {
    const s = ratingPitchSpots(f442, "away");
    expect(s.get(0)!.y).toBeLessThan(10);
    for (const spot of s.values()) expect(spot.y).toBeLessThan(50);
    expect(s.get(1)!.x).toBeGreaterThan(s.get(4)!.x);
  });

  it("her oyuncuya bir yer düşer", () => {
    expect(ratingPitchSpots(f442, "home").size).toBe(11);
  });
});

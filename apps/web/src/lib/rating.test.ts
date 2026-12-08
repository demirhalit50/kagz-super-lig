import { describe, expect, it } from "vitest";
import { abilityBand, abilityTone, attributeBand, BAND_TEXT } from "./rating";

describe("güç ve özellik renk bantları", () => {
  it("MY: 80+ / 70–79 / 60–69 / 50–59 / 50 altı", () => {
    expect([95, 80, 79, 70, 69, 60, 59, 50, 49, 1].map(abilityBand)).toEqual([
      5, 5, 4, 4, 3, 3, 2, 2, 1, 1,
    ]);
    expect(abilityTone(85)).toBe(BAND_TEXT[5]);
  });

  it("özellik (1–20): 16+ / 13–15 / 10–12 / 7–9 / 6 ve altı", () => {
    expect([20, 16, 15, 13, 12, 10, 9, 7, 6, 1].map(attributeBand)).toEqual([
      5, 5, 4, 4, 3, 3, 2, 2, 1, 1,
    ]);
  });
});

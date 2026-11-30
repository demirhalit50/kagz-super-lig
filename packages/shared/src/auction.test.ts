import { describe, expect, it } from "vitest";
import { minNextBid } from "./auction";

describe("açık artırma: en düşük teklif", () => {
  it("teklif yoksa taban fiyat, varsa en az %5 fazlası (yukarı yuvarlanır)", () => {
    expect(minNextBid(500_000, null)).toBe(500_000);
    expect(minNextBid(500_000, 1_000_000)).toBe(1_050_000);
    expect(minNextBid(10, 10)).toBe(11);
    expect(minNextBid(1, 1)).toBe(2);
  });
});

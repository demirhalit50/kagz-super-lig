import { describe, expect, it } from "vitest";
import { POSITIONS, positionPenalty as sharedPenalty } from "@kagz/shared";
import { POSITION_PENALTY_TIERS, positionPenalty } from "./position-penalty";

describe("positionPenalty", () => {
  it("kendi mevkisi 0, kaleci ile saha oyuncusu 1000", () => {
    expect(positionPenalty("CM", "CM")).toBe(0);
    expect(positionPenalty("GK", "CB")).toBe(1000);
    expect(positionPenalty("ST", "GK")).toBe(1000);
  });

  it("mesafeyle artar: yakın mevki az, uzak mevki çok", () => {
    expect(positionPenalty("AM", "CM")).toBe(3);
    expect(positionPenalty("AM", "LW")).toBe(6);
    expect(positionPenalty("DM", "AM")).toBe(12);
    expect(positionPenalty("CB", "AM")).toBe(18);
    expect(positionPenalty("CB", "ST")).toBe(25);
  });

  it("simetrik ve her çift yalnızca bir kademede", () => {
    const seen = new Set<string>();
    for (const t of POSITION_PENALTY_TIERS) {
      for (const pair of t.pairs) {
        const key = pair.split("-").sort().join("-");
        expect(seen.has(key)).toBe(false);
        seen.add(key);
      }
    }
    for (const a of POSITIONS) {
      for (const b of POSITIONS) expect(positionPenalty(a, b)).toBe(positionPenalty(b, a));
    }
  });

  it("shared'daki kopyayla (web) aynı", () => {
    for (const a of POSITIONS) {
      for (const b of POSITIONS) expect(positionPenalty(a, b)).toBe(sharedPenalty(a, b));
    }
  });
});

import { describe, expect, it } from "vitest";
import { generateDoubleRoundRobin } from "./round-robin";

describe("generateDoubleRoundRobin", () => {
  const teams = Array.from({ length: 12 }, (_, i) => `t${i}`);
  const fixtures = generateDoubleRoundRobin(teams);

  it("12 takım → 22 hafta, 132 maç", () => {
    expect(fixtures).toHaveLength(132);
    expect(Math.max(...fixtures.map((f) => f.round))).toBe(22);
  });

  it("her takım her hafta tam bir maç oynar", () => {
    for (let r = 1; r <= 22; r++) {
      const inRound = fixtures.filter((f) => f.round === r).flatMap((f) => [f.home, f.away]);
      expect(new Set(inRound).size).toBe(12);
    }
  });

  it("her eşleşme bir kez evde, bir kez deplasmanda", () => {
    for (const a of teams) {
      for (const b of teams) {
        if (a === b) continue;
        expect(fixtures.filter((f) => f.home === a && f.away === b)).toHaveLength(1);
      }
    }
  });

  it("ev sahipliği dengeli (her takım 11 iç saha maçı)", () => {
    for (const t of teams) expect(fixtures.filter((f) => f.home === t)).toHaveLength(11);
  });

  it("tek sayıda takımda bay haftası olur", () => {
    const odd = generateDoubleRoundRobin(["a", "b", "c"]);
    expect(odd).toHaveLength(6);
  });
});

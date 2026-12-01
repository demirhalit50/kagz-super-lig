import { describe, expect, it } from "vitest";
import { cupBracket, cupSchedule } from "./cup";

describe("cupBracket: takım sayısından bağımsız kupa tablosu", () => {
  it.each([
    // takım, bay, 1. tur maç, şanslı kaybeden, sonraki tur, turlar
    [12, 0, 6, 2, 8, ["firstRound", "quarterFinal", "semiFinal", "final"]],
    [13, 1, 6, 1, 8, ["firstRound", "quarterFinal", "semiFinal", "final"]],
    [14, 0, 7, 1, 8, ["firstRound", "quarterFinal", "semiFinal", "final"]],
    [16, 0, 8, 0, 8, ["firstRound", "quarterFinal", "semiFinal", "final"]],
    [20, 0, 10, 6, 16, ["firstRound", "roundOf16", "quarterFinal", "semiFinal", "final"]],
    [25, 1, 12, 3, 16, ["firstRound", "roundOf16", "quarterFinal", "semiFinal", "final"]],
    [8, 0, 4, 0, 4, ["firstRound", "semiFinal", "final"]],
    [3, 1, 1, 0, 2, ["firstRound", "final"]],
    [2, 0, 1, 0, 1, ["firstRound"]],
  ] as const)("%i takım", (teams, byes, ties, lucky, next, rounds) => {
    const b = cupBracket(teams);
    expect(b).toEqual({
      teams,
      byes,
      firstRoundTies: ties,
      luckyLosers: lucky,
      nextRoundSize: next,
      rounds: [...rounds],
    });
    // Herkes 1. turda: maç oynayan + bay = takım sayısı; sonraki tur tam dolu.
    expect(b.firstRoundTies * 2 + b.byes).toBe(teams);
    if (b.rounds.length > 1) expect(b.firstRoundTies + b.byes + b.luckyLosers).toBe(next);
  });

  it("her takım sayısında tutarlı (2–64)", () => {
    for (let n = 2; n <= 64; n++) {
      const b = cupBracket(n);
      expect(b.luckyLosers).toBeLessThanOrEqual(b.firstRoundTies);
      expect(Math.log2(b.nextRoundSize) % 1).toBe(0);
    }
    expect(() => cupBracket(1)).toThrow();
    expect(() => cupBracket(65)).toThrow();
  });
});

describe("cupSchedule: turlar sezona eşit aralıkla yayılır", () => {
  it("22 haftada 4 tur, 38 haftada 5 tur; aynı haftaya iki tur düşmez", () => {
    expect(cupSchedule(22, 4)).toEqual([4, 9, 13, 18]);
    expect(cupSchedule(38, 5)).toEqual([6, 13, 19, 25, 32]);
    expect(cupSchedule(3, 4)).toEqual([1, 2, 3, 4]);
  });
});

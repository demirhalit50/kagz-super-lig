import { describe, expect, it } from "vitest";
import { pickManagerOfMonth } from "./manager-of-month";

const m = (homeClubId: string, awayClubId: string, homeScore: number, awayScore: number) => ({
  homeClubId,
  awayClubId,
  homeScore,
  awayScore,
});

describe("ayın menajeri seçimi", () => {
  it("en çok puan; bot kulüp seçilmez", () => {
    const results = [m("bot", "a", 3, 0), m("bot", "b", 2, 0), m("a", "b", 1, 0)];
    expect(pickManagerOfMonth(results, new Set(["a", "b"]))).toEqual({
      clubId: "a",
      points: 3,
      goalDiff: -2,
      goalsFor: 1,
    });
  });

  it("eşitlikte averaj, sonra atılan gol", () => {
    const managed = new Set(["a", "b", "c"]);
    expect(pickManagerOfMonth([m("a", "x", 1, 0), m("b", "y", 3, 0)], managed)?.clubId).toBe("b");
    expect(pickManagerOfMonth([m("a", "x", 2, 1), m("b", "y", 3, 2)], managed)?.clubId).toBe("b");
  });

  it("menajerli kulüp yoksa null", () => {
    expect(pickManagerOfMonth([m("x", "y", 1, 0)], new Set(["a"]))).toBeNull();
  });
});

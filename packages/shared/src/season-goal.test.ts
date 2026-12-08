import { describe, expect, it } from "vitest";
import {
  SeasonGoalProgressSchema,
  seasonGoalMet,
  topThirdCutoff,
  type SeasonGoalProgress,
} from "./season-goal";

describe("sezon hedefi", () => {
  it("üst sıra sınırı: kulüp sayısının ilk üçte biri, aşağı yuvarlanır, en az 1", () => {
    expect([2, 3, 6, 10, 12, 14, 20].map(topThirdCutoff)).toEqual([1, 1, 2, 3, 4, 4, 6]);
  });

  it("hedef tutuyor mu: sıra sınırın içinde, kupada tur hedefe ulaştı, dakika doldu", () => {
    const top = (position: number): SeasonGoalProgress => ({
      kind: "topThird",
      position,
      target: 4,
      clubs: 12,
    });
    expect([1, 4, 5].map((p) => seasonGoalMet(top(p)))).toEqual([true, true, false]);

    const cup = (round: "quarterFinal" | "semiFinal" | "final" | null): SeasonGoalProgress => ({
      kind: "cup",
      round,
      target: "semiFinal",
      eliminated: false,
    });
    expect(
      ([null, "quarterFinal", "semiFinal", "final"] as const).map((r) => seasonGoalMet(cup(r))),
    ).toEqual([false, false, true, true]);

    const youth = (minutes: number): SeasonGoalProgress => ({
      kind: "youth",
      minutes,
      target: 1500,
      maxAge: 21,
    });
    expect([1499, 1500].map((m) => seasonGoalMet(youth(m)))).toEqual([false, true]);
  });

  it("ilerleme şeması katıdır (fazladan alan reddedilir)", () => {
    const ok = { kind: "youth", minutes: 10, target: 1500, maxAge: 21 };
    expect(SeasonGoalProgressSchema.safeParse(ok).success).toBe(true);
    expect(SeasonGoalProgressSchema.safeParse({ ...ok, potential: 80 }).success).toBe(false);
  });
});

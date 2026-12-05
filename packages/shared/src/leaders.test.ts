import { describe, expect, it } from "vitest";
import { LEADERS_LIMIT, countGoalsAndAssists, rankLeaders } from "./leaders";

describe("gol ve asist krallığı", () => {
  it("kendi kalesine gol sayılmaz; asist hedef oyuncu", () => {
    const { goals, assists } = countGoalsAndAssists([
      { type: "goal", playerId: "a", targetPlayerId: "b" },
      { type: "ownGoal", playerId: "x", targetPlayerId: null },
      { type: "goal", playerId: "x", targetPlayerId: null },
      { type: "goal", playerId: "a", targetPlayerId: null },
    ]);
    expect([...goals]).toEqual([["a", 2]]);
    expect([...assists]).toEqual([["b", 1]]);
  });

  it("çok olan önde, eşitlikte az maç; en fazla sınır kadar", () => {
    const e = (playerId: string, value: number, matches: number) => ({
      playerId,
      name: playerId,
      clubId: null,
      value,
      matches,
    });
    const ranked = rankLeaders([e("a", 3, 10), e("b", 5, 12), e("c", 3, 8)]);
    expect(ranked.map((x) => x.playerId)).toEqual(["b", "c", "a"]);
    const many = Array.from({ length: 15 }, (_, i) => e(`p${i}`, 1, 1));
    expect(rankLeaders(many)).toHaveLength(LEADERS_LIMIT);
  });
});

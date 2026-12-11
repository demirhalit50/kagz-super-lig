import { describe, expect, it } from "vitest";
import { pickTeamOfWeek, type TeamOfWeekEntry } from "./team-of-week";

const e = (id: string, position: TeamOfWeekEntry["position"], rating: number, extra = {}) =>
  ({
    playerId: id,
    clubId: "c",
    fixtureId: "f",
    position,
    minutes: 90,
    rating,
    goals: 0,
    assists: 0,
    age: 25,
    ...extra,
  }) satisfies TeamOfWeekEntry;

describe("haftanın 11'i seçimi", () => {
  it("4-4-2: hat başına puanı en yüksekler, hat sırasında", () => {
    const entries = [
      e("gk1", "GK", 7),
      e("gk2", "GK", 8),
      ...["CB", "CB", "LB", "RB", "CB"].map((p, i) => e(`d${i}`, p as "CB", 6 + i * 0.1)),
      ...["DM", "CM", "AM", "LM", "RM"].map((p, i) => e(`m${i}`, p as "CM", 6 + i * 0.1)),
      e("w", "LW", 9),
      e("s1", "ST", 7),
      e("s2", "ST", 6),
    ];
    const picks = pickTeamOfWeek(entries, 60);
    expect(picks.map((p) => p.line)).toEqual([
      ...["GK"],
      ...Array(4).fill("DEF"),
      ...Array(4).fill("MID"),
      ...Array(2).fill("FWD"),
    ]);
    expect(picks[0]!.playerId).toBe("gk2");
    expect(picks.filter((p) => p.line === "DEF").map((p) => p.playerId)).toEqual([
      "d4",
      "d3",
      "d2",
      "d1",
    ]);
    // Kanat forvet sayılır.
    expect(picks.filter((p) => p.line === "FWD").map((p) => p.playerId)).toEqual(["w", "s1"]);
  });

  it("dakika sınırı; eşitlikte gol + asist, sonra genç olan", () => {
    const picks = pickTeamOfWeek(
      [
        e("az", "GK", 9, { minutes: 59 }),
        e("yasli", "GK", 7, { age: 33 }),
        e("genc", "GK", 7, { age: 19 }),
        e("golcu", "ST", 7, { goals: 1 }),
        e("asistci", "ST", 7, { assists: 2 }),
        e("bos", "ST", 7),
      ],
      60,
    );
    expect(picks.map((p) => p.playerId)).toEqual(["genc", "asistci", "golcu"]);
  });
});

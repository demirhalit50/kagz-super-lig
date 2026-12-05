import { DEFAULT_INSTRUCTIONS, type MatchEvent } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { adviceFor, scoreAt, type Advisor } from "./LiveAdvice";

const good: Advisor = { role: "Analist", name: "Yılmaz", rating: 16 };
const weak: Advisor = { role: "Antrenör", name: "Kaya", rating: 5 };

describe("canlı öneri", () => {
  it("skor yalnızca o ana kadarki goller", () => {
    const ev = [
      { type: "goal", t: 100, side: "home" },
      { type: "ownGoal", t: 200, side: "away" },
      { type: "goal", t: 200, side: "home" },
      { type: "goal", t: 900, side: "away" },
    ] as unknown as MatchEvent[];
    expect(scoreAt(ev, 500)).toEqual({ home: 2, away: 0 });
  });

  it("berabere öneri yok", () => {
    expect(adviceFor(0, 50, DEFAULT_INSTRUCTIONS, good)).toBeNull();
  });

  it("önde, geç dakika: daha temkinli", () => {
    const a = adviceFor(1, 80, DEFAULT_INSTRUCTIONS, good)!;
    expect(a.kind).toBe("lead");
    expect(a.change).toEqual({ mentality: 2, defensiveLine: 2, tempo: 2 });
  });

  it("geride, geç dakika, iyi danışman: hücum ve uzun top", () => {
    const a = adviceFor(-1, 80, DEFAULT_INSTRUCTIONS, good)!;
    expect(a.change).toEqual({ mentality: 4, pressing: 4, tempo: 4, passingStyle: 4 });
  });

  it("zayıf danışman yalnızca genel söz verir", () => {
    const a = adviceFor(-1, 80, DEFAULT_INSTRUCTIONS, weak)!;
    expect(a.change).toEqual({});
    expect(a.text).toContain("Antrenör Kaya");
  });

  it("sınırdaki talimat değişmez", () => {
    const a = adviceFor(-2, 30, { ...DEFAULT_INSTRUCTIONS, mentality: 5 }, good)!;
    expect(a.change).toEqual({});
  });
});

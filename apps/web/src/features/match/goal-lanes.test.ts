import { describe, expect, it } from "vitest";
import { labelWidth, placeGoalLabels, type GoalLabel } from "./goal-lanes";

const goals = (...minutes: number[]): GoalLabel[] =>
  minutes.map((m) => ({ at: m / 90, text: `Yılmaz ${m}'` }));

function overlaps(labels: GoalLabel[], width: number) {
  const placed = placeGoalLabels(labels, width);
  return placed.some((a, i) =>
    placed.some(
      (b, j) =>
        j > i &&
        a.lane === b.lane &&
        Math.abs(a.x - b.x) < (labelWidth(labels[i]!.text) + labelWidth(labels[j]!.text)) / 2,
    ),
  );
}

describe("gol adları dakika çizgisinde", () => {
  it("uzak goller aynı sırada kalır", () => {
    expect(placeGoalLabels(goals(10, 45, 80), 340).map((p) => p.lane)).toEqual([0, 0, 0]);
  });

  it("yakın dakikalardaki adlar üst üste binmez (telefon ve geniş ekran)", () => {
    const busy = goals(52, 55, 55, 58, 61, 90, 90);
    for (const width of [300, 340, 700]) expect(overlaps(busy, width)).toBe(false);
  });

  it("ilk ve son dakikadaki ad çizginin dışına taşmaz; sıra girişteki gibi döner", () => {
    const labels = goals(90, 1);
    const [late, early] = placeGoalLabels(labels, 340);
    expect(late!.x + labelWidth(labels[0]!.text) / 2).toBeLessThanOrEqual(340);
    expect(early!.x - labelWidth(labels[1]!.text) / 2).toBeGreaterThanOrEqual(0);
  });
});

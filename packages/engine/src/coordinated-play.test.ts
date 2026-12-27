import { it, expect } from "vitest";
import { organize, canFill, handoffCost, type Participant } from "./coordinated-play";
import { switchLane } from "./pitch-reading";
const p = (id: number, role: Participant["role"], x: number, y: number, free = true) => ({
  id,
  role,
  x,
  y,
  free,
});
it("stoper yoksa sahte koşu yok, koridor kapanırsa orta saha bekler", () => {
  const team = [p(9, "ST", 68, 36), p(6, "CM", 56, 36)];
  expect(organize(team, [], 56, 32, false, "balanced", false)).toEqual([]);
  const plan = organize(team, [p(13, "CB", 70, 37)], 56, 32, false, "balanced", false);
  expect(plan.map((m) => [m.id, m.kind])).toEqual([
    [9, "draw"],
    [6, "fill"],
  ]);
  expect(canFill(0.3, 6, 8)).toBe(false);
  expect(canFill(1, 2, 8)).toBe(false);
  expect(canFill(1, 5, 3)).toBe(false);
  expect(canFill(1, 5, 8)).toBe(true);
});
it("iç ve dış bindirmede kanat bekle aynı koridora girmez", () => {
  const team = [p(1, "LB", 47, 8), p(7, "LW", 58, 12)];
  for (const mode of ["overlap", "underlap"] as const) {
    const plan = organize(team, [], 54, 11, false, mode, false);
    expect(plan.map((m) => m.kind)).toEqual(
      mode === "overlap" ? ["outside", "inside"] : ["inside", "outside"],
    );
    expect(Math.abs(plan[0]!.y - plan[1]!.y)).toBeGreaterThan(8);
  }
  expect(organize(team, [], 54, 11, false, "stay", false)).toEqual([]);
  team[0]!.free = false;
  expect(organize(team, [], 54, 11, false, "overlap", false)).toEqual([]);
});
it("duvar pasında üçüncü oyuncu açık çapraza çıkar", () => {
  const team = [p(8, "CM", 52, 32), p(7, "AM", 55, 40, false)];
  expect(organize(team, [], 50, 34, true, "stay", true)[0]).toMatchObject({
    id: 8,
    kind: "third",
    x: 57,
    y: 43,
  });
  expect(organize(team, [], 50, 34, false, "stay", true)).toEqual([]);
});
it("markajı küçük farkta tutar, bölge dışına taşınca komşuya verir", () => {
  expect(handoffCost(5, 0.06, true)).toBeLessThan(handoffCost(4, 0.06, false));
  expect(handoffCost(5, 0.22, true)).toBeGreaterThan(handoffCost(5, 0.06, false));
});
it("ters kanada çıkış için baskı, boş hedef ve kısa pas için açık merkez gerekir", () => {
  const rivals: [number, number][] = [
    [53, 12],
    [54, 16],
  ];
  expect(switchLane(0, 12, rivals, [0.2, 0.8, 0.9])).toBe(1);
  expect(switchLane(1, 12, rivals, [0.2, 0.8, 0.9])).toBe(2);
  expect(switchLane(0, 12, rivals, [0.2, 0.2, 0.9])).toBeUndefined();
  expect(switchLane(1, 12, rivals, [0.2, 0.8, 0.3])).toBeUndefined();
  expect(switchLane(1, 12, [], [0.2, 0.8, 0.9])).toBeUndefined();
  expect(
    organize(
      [p(7, "RW", 52, 53)],
      rivals.map(([x, y], i) => p(12 + i, "CM", x, y)),
      50,
      12,
      false,
      "stay",
      false,
    )[0]?.kind,
  ).toBe("switch");
});

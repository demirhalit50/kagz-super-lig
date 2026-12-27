import { expect, it } from "vitest";
import type { MatchEvent } from "@kagz/shared";
import { attackingRuns, openWing, type Attacker } from "./attacking-runs";

const p = (role: string, x: number, y: number, id = role): Attacker => ({
  role,
  x,
  y,
  id,
  j: 2,
  gap: 120,
});
const pass = {
  type: "pass",
  t: 10,
  side: "home",
  playerId: "B",
  targetPlayerId: "C",
} as MatchEvent;
const before = { ...pass, t: 7, playerId: "A", targetPlayerId: "B" };
it("boş kanat olay numarasından bağımsız olarak savunmanın tersinde", () => {
  expect(openWing(320, 340, [])).toBe(0);
  expect(openWing(320, 340, [p("CB", 260, 110)])).toBe(1);
  expect(openWing(320, 340, [p("CB", 260, 570)])).toBe(-1);
});
it("bağlantıda pasör ve alıcı sabit, dönüş pasında üçüncü adam koşar", () => {
  const team = [
    p("CM", 260, 340, "B"),
    p("AM", 265, 215, "C"),
    p("AM", 325, 245, "A"),
    p("CM", 250, 338, "D"),
  ];
  const wall = attackingRuns(
    team,
    [],
    270,
    370,
    212,
    { ...pass, targetPlayerId: "A" },
    before,
    1.2,
  );
  expect(wall[0]?.lane).toBe("third");
  expect(wall.every((r) => r.player.id !== "A" && r.player.id !== "B" && r.x >= 212)).toBe(true);
  const third = attackingRuns(team, [], 270, 370, 212, pass, before, 1.2);
  expect(third.some((r) => r.lane === "wall")).toBe(true);
  expect(third.every((r) => r.player.id !== "B" && r.player.id !== "C")).toBe(true);
});
it("kanat ve bek koridorları ayrılır, çizgi doluyken bek içeriden gelir", () => {
  const team = [p("RB", 235, 547), p("RW", 225, 469), p("CM", 280, 390)];
  const run = (y: number, t: number) => attackingRuns(team, [], 240, y, 95, pass, undefined, t);
  expect(run(510, 2).map((r) => r.lane)).toContain("overlap");
  expect(run(600, 2).map((r) => r.lane)).toContain("underlap");
  expect(run(510, 2).map((r) => r.lane)).toContain("cut");
  expect(run(510, 2).map((r) => r.lane)).toContain("late");
  expect(run(510, 0.5).map((r) => r.lane)).not.toContain("late");
});
it("kalabalıkta geriye destek çıkar, duran topta ve kopan zincirde duvar koşusu yok", () => {
  const team = [p("CM", 300, 250), p("ST", 200, 300)];
  const crowd = [p("CB", 158, 400), p("DM", 168, 423), p("CB", 154, 422)];
  const runs = attackingRuns(team, crowd, 270, 360, 128, pass, before, 1);
  expect(runs.find((r) => r.lane === "reset")?.x).toBeGreaterThan(300);
  expect(attackingRuns(team, crowd, 270, 360, 128, { ...pass, type: "corner" }, before, 1)).toEqual(
    [],
  );
  expect(
    attackingRuns(team, [], 270, 360, 128, pass, { ...before, side: "away" }, 1).some(
      (r) => r.lane === "wall",
    ),
  ).toBe(false);
});
it("iç koridor takım arkadaşıyla doluysa beki aynı yere sokmaz", () => {
  const runs = attackingRuns(
    [p("RB", 235, 547), p("RW", 193, 488)],
    [],
    240,
    600,
    95,
    pass,
    undefined,
    2,
  );
  expect(runs.some((r) => r.lane === "underlap")).toBe(false);
});

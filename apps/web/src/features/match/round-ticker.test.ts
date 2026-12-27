import type { LiveRoundMatch } from "@kagz/shared";
import { expect, it } from "vitest";
import { newGoals } from "./RoundTicker";

const row = (fixtureId: string, home: number, away = 0): LiveRoundMatch => ({
  fixtureId,
  homeClubId: "a",
  awayClubId: "b",
  phase: "live",
  score: { home, away },
});
it("ilk yüklemede ve izlenen maç için bildirim üretmez", () => {
  expect(newGoals([], [row("other", 2)], "own")).toEqual([]);
  expect(newGoals([row("own", 0)], [row("own", 1)], "own")).toEqual([]);
});
it("aynı yoklamadaki iki golü de iletir, tekrarları ve skor düzeltmesini atlar", () => {
  const first = [row("a", 0), row("b", 1), row("c", 2)];
  const next = [row("a", 0, 1), row("b", 2), row("c", 1)];
  expect(newGoals(first, next, "own")).toEqual(next.slice(0, 2));
  expect(newGoals(next, next, "own")).toEqual([]);
});

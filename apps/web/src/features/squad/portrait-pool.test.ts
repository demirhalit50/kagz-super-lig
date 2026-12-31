import { expect, it } from "vitest";
import { portraitSlots } from "./portrait-pool";

it("kadro sıralaması değişse de 33 oyuncunun portreleri ayrı ve sabittir", () => {
  const players = Array.from({ length: 33 }, (_, i) => ({ id: "p" + i }));
  const slots = portraitSlots(players);
  expect(new Set(slots.values()).size).toBe(33);
  expect(portraitSlots(players.reverse())).toEqual(slots);
  expect([...slots.values()].slice(0, 14).every((n) => n < 25)).toBe(true);
});

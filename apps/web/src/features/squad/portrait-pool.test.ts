import { expect, it } from "vitest";
import { portraitSlots } from "./portrait-pool";

it("kadro sıralaması değişse de 33 oyuncunun portreleri ayrı ve sabittir", () => {
  const players = Array.from({ length: 33 }, (_, i) => ({ id: "p" + i }));
  const slots = portraitSlots(players);
  expect(new Set(slots.values()).size).toBe(33);
  expect(portraitSlots(players.reverse())).toEqual(slots);
});

it("sunucunun ilk, son ve boş hücrelerini korur", () => {
  const slots = portraitSlots([
    { id: "a", portraitSlot: 0 },
    { id: "b", portraitSlot: 575 },
    { id: "c", portraitSlot: null },
  ]);
  expect([...slots.values()]).toEqual([0, 575, -1]);
});

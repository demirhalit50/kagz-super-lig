import { expect, it } from "vitest";
import { assignPortraits } from "./portrait-slots";

it("14 kulübün A takım ve PAF oyuncularına ayrı yüzler verir", () => {
  const counts = [23, 23, 25, 25, 23, 21, 25, 18, 22, 23, 20, 18, 20, 20];
  const players = counts.flatMap((count, club) =>
    Array.from({ length: count + 15 }, (_, i) => ({
      id: club + "/" + i,
      age: i < count ? 19 + (i % 17) : 16,
      club,
    })),
  );
  const slots = assignPortraits(players);
  expect(new Set(slots.values()).size).toBe(516);
  expect(assignPortraits(players.map((p) => ({ ...p, club: 13 - p.club })))).toEqual(slots);
});

it("kapasite dolduğunda önceki oyuncuların resmini tekrarlamaz", () => {
  const rows = Array.from({ length: 577 }, (_, i) => ({ id: String(i), age: 25 }));
  const slots = assignPortraits(rows);
  expect(new Set(slots.values()).size).toBe(576);
  expect(slots.has("576")).toBe(false);
});

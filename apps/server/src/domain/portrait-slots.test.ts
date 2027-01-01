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
  const rows = Array.from({ length: 865 }, (_, i) => ({ id: String(i), age: 25 }));
  const slots = assignPortraits(rows);
  expect(new Set(slots.values()).size).toBe(864);
  expect(slots.has("864")).toBe(false);
});

it("yeni transferler satıldığında ve kulüp değiştirdiğinde yüzlerini korur", () => {
  const old = Array.from({ length: 516 }, (_, i) => ({ id: "p" + i, age: 21 }));
  const pool = Array.from({ length: 288 }, (_, i) => ({
    id: "lot" + i,
    age: 17 + (i % 18),
    fresh: true,
  }));
  const slots = assignPortraits([...old, ...pool]);
  expect(new Set(slots.values()).size).toBe(804);
  expect(pool.every((p) => slots.get(p.id)! >= 576)).toBe(true);
  const sold = pool.map((p) => ({ ...p, clubId: "club-1" }));
  expect(assignPortraits([...old, ...sold])).toEqual(slots);
});

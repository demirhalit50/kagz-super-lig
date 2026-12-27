import { it, expect } from "vitest";
import { defendTogether, type Defender } from "./defensive-cover";
const p = (id: number, role: Defender["role"], x: number, y: number, busy = false) => ({
  id,
  role,
  x,
  y,
  busy,
});
const back = [p(1, "LB", 17, 13), p(2, "CB", 19, 29, true), p(3, "CB", 18, 38), p(4, "RB", 16, 55)];
it("çıkan stoperi bir kişi sigortalar, üçlü savunmanın tamamı kaymaz", () => {
  const jobs = defendTogether([...back, p(5, "CB", 21, 45)], [], 20, 28, 2, 16, null);
  expect(jobs).toHaveLength(1);
  expect(jobs[0]).toMatchObject({ id: 3, kind: "cover" });
  expect(jobs[0]!.x).toBeLessThan(19);
  expect(jobs[0]!.x).toBeGreaterThanOrEqual(14.5);
  expect(defendTogether(back, [], 20, 28, 1, 16, null)).toEqual([]);
});
it("yakın markajı devralan stoper kademeye zorlanmaz", () => {
  expect(
    defendTogether(
      back.map((q) => ({ ...q, busy: true })),
      [],
      20,
      28,
      2,
      16,
      null,
    ),
  ).toEqual([]);
});
it("uzak bek arka direği ve ters koşuyu iki kanatta simetrik kapatır", () => {
  const a = defendTogether(back, [{ x: 11, y: 43 }], 15, 9, 1, 10, null);
  const b = defendTogether(back, [{ x: 11, y: 25 }], 15, 59, 4, 10, null);
  expect(a[0]?.id).toBe(4);
  expect(b[0]?.id).toBe(1);
  expect(a[0]!.y + b[0]!.y).toBeCloseTo(68);
  expect(a[0]!.x).toBeLessThan(11);
  expect(defendTogether(back, [], 23, 9, 1, 10, null)).toEqual([]);
  expect(defendTogether(back, [], 12, 9, 1, 10, null)[0]?.y).toBe(40);
});
it("seken topun ilk desteği ve yay güvenliği ayrı oyuncularda", () => {
  const mids = [p(5, "DM", 15, 32), p(6, "CM", 21, 35)];
  const jobs = defendTogether(mids, [], 0, 0, -1, 10, { x: 14, y: 31 });
  expect(jobs.map((j) => [j.kind, j.id])).toEqual([
    ["collect", 5],
    ["screen", 6],
  ]);
  expect(jobs[1]!.x).toBeGreaterThan(16.5);
  expect(defendTogether(mids, [], 0, 0, -1, 10, null)).toEqual([]);
});
it("top zaten kontrol ediliyorsa ikinci oyuncu topa yığılmaz", () => {
  const jobs = defendTogether([p(5, "DM", 15, 32, true), p(6, "CM", 21, 35)], [], 0, 0, -1, 10, {
    x: 14,
    y: 31,
  });
  expect(jobs.map((j) => [j.kind, j.id])).toEqual([["screen", 6]]);
});

it("koridoru kapatan üçüncü oyuncunun yanına ikinci stoperi çekmez", () => {
  expect(defendTogether([...back, p(5, "DM", 15, 32)], [], 20, 28, 2, 16, null)).toEqual([]);
});
it("ters bek zaten marke edilen koşuya çıkmaz ve hatla arasını açmaz", () => {
  const runner = { x: 18, y: 45 };
  expect(defendTogether([...back, p(5, "CB", 16, 45)], [runner], 14, 10, 1, 5, null)).toEqual([]);
  expect(defendTogether(back, [runner], 14, 10, 1, 5, null)[0]!.x).toBe(11);
});

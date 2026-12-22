import { expect, it } from "vitest";
import { MatchPosture } from "./match-posture";

function sample(id: string, defending = false, keeper = false, possession = true) {
  const p = new MatchPosture(id);
  return Array.from({ length: 600 }, (_, i) => {
    p.update(i / 30, 1 / 30, i === 0, 0, 1, 16, 0.8, defending, keeper, true, possession);
    return [p.call, p.recover, p.scan];
  });
}

it("kimliğe göre değişen tarama ve çağrı aynı saatte tekrarlanır", () => {
  const first = sample("player-78");
  expect(first).toEqual(sample("player-78"));
  expect(first).not.toEqual(sample("player-23"));
  for (const i of [0, 1, 2]) expect(first.some((v) => Math.abs(v[i]!) > 0.35)).toBe(true);
});
it("savunmacı, kaleci ve topa sahip olmayan takım pas çağrısı yapmaz", () => {
  for (const gestures of [
    sample("x", true),
    sample("x", false, true),
    sample("x", false, false, false),
  ])
    expect(gestures.every((g) => g[0] === 0)).toBe(true);
});
it("açı sınırında küçük dönüş, duraklatma ve geriye sarma", () => {
  const p = new MatchPosture("x");
  p.update(5, 0, true, Math.PI - 0.001, 0, 3, 0, true, false, true, false);
  expect(p.mark).toBe(1);
  p.update(5.04, 0.04, false, -Math.PI + 0.001, 0, 3, 0, true, false, true, false);
  expect(Math.abs(p.pivot)).toBeLessThan(0.01);
  const mark = p.mark;
  p.update(5.04, 0, false, -Math.PI + 0.001, 9, 30, 0, false, false, true, false);
  expect(p.mark).toBe(mark);
  p.update(2, 0, true, 1.7, 0, 3, 0, false, true, true, false);
  expect([p.pivot, p.mark, p.ready]).toEqual([0, 0, 1]);
  p.identify("new");
  expect(p.ready).toBe(0);
});

import type { PositionFrame } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import type { ClipAction } from "./clip";
import { keeperShift, keeperStep } from "./keeper-angle";
import { keeperSet } from "./keeper-set";

/** Ev sahibi kalesi solda; `backs` topla kale arasındaki savunmacılar. */
const frame = (
  ball: [number, number],
  keeper: [number, number],
  backs: [number, number][] = [],
): PositionFrame => ({
  t: 0,
  home: [...keeper, ...backs.flat(), ...Array(20 - 2 * backs.length).fill(600)],
  away: [1030, 340, ...Array(20).fill(700)],
  ball,
});
const place = (f: PositionFrame) => {
  const [dx, dy] = keeperStep(f, "home");
  return [f.home[0]! + dx, f.home[1]! + dy] as const;
};

describe("kalecinin yer tutuşu", () => {
  it("açının ortasında durur: çaprazdan gelen topta yakın direğe kayar", () => {
    expect(place(frame([160, 340], [15, 355]))[1]).toBeCloseTo(340, 0);
    expect(place(frame([90, 200], [15, 340]))[1]).toBeLessThan(328);
    expect(place(frame([90, 480], [15, 340]))[1]).toBeGreaterThan(352);
  });

  it("karşı karşıya kalınca çıkar, önünde savunmacı varken çizgisine yakın kalır", () => {
    const alone = place(frame([130, 340], [12, 340]))[0];
    const covered = place(frame([130, 340], [12, 340], [[90, 340]]))[0];
    expect(alone).toBeGreaterThan(45);
    expect(covered).toBeLessThan(30);
  });

  it("uzak topta, top kendisindeyken ve kalesinden çıkmışken kayıttaki yerindedir", () => {
    expect(keeperStep(frame([600, 340], [60, 340]), "home")).toEqual([0, 0]);
    expect(keeperStep(frame([20, 342], [15, 340]), "home")).toEqual([0, 0]);
    expect(keeperStep(frame([200, 340], [140, 340]), "home")).toEqual([0, 0]);
  });

  it("top bir anda yer değiştirse de kaleci sıçramaz", () => {
    const frames = Array.from({ length: 12 }, (_, i) => ({
      ...frame([150, i < 6 ? 240 : 440], [15, 340]),
      t: i / 2,
    }));
    let before = keeperShift(frames, 0.5, "home", 0);
    for (let t = 0.1; t < 5.5; t += 0.1) {
      const now = keeperShift(frames, 0.5, "home", t);
      expect(Math.hypot(now[0] - before[0], now[1] - before[1])).toBeLessThan(7);
      before = now;
    }
  });
});

it("şuttan önce çöker, vuruşta iki ayağı yerdedir, top geçince doğrulur", () => {
  const shot = {
    kind: "strike",
    side: "away",
    slot: 9,
    t: 9,
    target: {},
    drive: { release: 10, end: 11 },
  } as unknown as ClipAction;
  const at = (t: number) => keeperSet([shot], "home", t);
  expect(at(8.5)).toBeUndefined();
  expect(at(9.8)!.hop).toBeGreaterThan(0.05);
  expect(at(10)!.hop).toBeCloseTo(0);
  expect(at(10.5)!.weight).toBe(1);
  expect(at(12)).toBeUndefined();
  expect(keeperSet([shot], "away", 10)).toBeUndefined();
});

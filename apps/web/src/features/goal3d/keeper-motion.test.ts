import { expect, it } from "vitest";
import { ACTION_LEAD, type ClipAction } from "./clip";
import { keeperMotion } from "./trial-board";

const dive: ClipAction = {
  kind: "dive",
  slot: 0,
  side: "away",
  t: 5 - ACTION_LEAD.dive,
  reactAt: 4.83,
  toward: { x: 51, z: 2 },
  reach: { lateral: 2, height: 1.3 },
};

it("işlemci görünümünde kısa tepki aralığında dalar ve toparlanır", () => {
  expect(keeperMotion([dive], "away", 4.82, 34)).toBeUndefined();
  expect(keeperMotion([dive], "home", 5, 34)).toBeUndefined();
  expect(keeperMotion([dive], "away", 5, 34)?.angle).toBeGreaterThan(1);
  expect(keeperMotion([dive], "away", 6.1, 34)).toBeUndefined();
});

it("ikinci hamle ilk yatışı keser ve ters tarafa uzanır", () => {
  const back = { ...dive, t: dive.t + 0.5, reactAt: 5.31, toward: { x: 51, z: -2 } };
  expect(keeperMotion([dive, back], "away", 5.5, 34)?.angle).toBeLessThan(-1);
});

it("üst direğe gelen merkezi topta dikey sıçrar", () => {
  const high = { ...dive, reach: { height: 2.5, lateral: 0 }, toward: { x: 51, z: 0 } };
  const pose = keeperMotion([high], "away", 5, 34);
  expect(pose?.angle).toBe(0);
  expect(pose?.hip).toBeGreaterThan(1.3);
});

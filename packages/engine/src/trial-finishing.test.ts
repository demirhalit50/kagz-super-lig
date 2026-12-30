import { expect, it } from "vitest";
import { shotOpening } from "./pitch-reading";

it("merkezdeki blok uzak köşeyi açık bırakabilir", () => {
  expect(shotOpening([85, 34], [[100, 34]], 0)).toBe(true);
  expect(
    shotOpening(
      [85, 34],
      [
        [100, 34],
        [100, 32],
        [100, 36],
      ],
      0,
    ),
  ).toBe(false);
});

it("yakın baskı, dar açı, uzak mesafe ve altıpas şut teşviki almaz", () => {
  expect(shotOpening([88, 34], [], 0)).toBe(true);
  expect(shotOpening([88, 34], [[90, 35]], 0.95)).toBe(false);
  expect(shotOpening([96, 45], [], 0)).toBe(false);
  expect(shotOpening([79, 34], [], 0)).toBe(false);
  expect(shotOpening([101, 34], [], 0)).toBe(false);
});

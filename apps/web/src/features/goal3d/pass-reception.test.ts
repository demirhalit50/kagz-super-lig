import { expect, it } from "vitest";
import type { PositionFrame } from "@kagz/shared";
import { legSpot, type Leg } from "./play-track";
import { rollIntoSpace } from "./pass-reception";
const receiver = { side: "away" as const, slot: 1 };
function sample() {
  const a = { x: 200, y: 340, t: 0, who: { side: "home" as const, slot: 1 } };
  const b = { x: 500, y: 340, t: 3, who: null };
  const leg: Leg = { a, b, travel: 3, drag: 0.9 };
  const next: Leg = {
    a: { ...b, t: 4.5, who: receiver },
    b: { ...b, t: 5 },
    travel: 0.5,
    drag: 0.3,
  };
  const frames: PositionFrame[] = Array.from({ length: 10 }, (_, i) => ({
    t: i * 0.5,
    home: [0, 0, 200, 340],
    away: [0, 0, 500, 160 + i * 20],
    ball: [Math.min(500, 200 + i * 50), 340],
  }));
  return { leg, next, frames };
}
it("boşta bekleyen pas ilk erişime kadar aynı doğrultuda yavaşlar", () => {
  const { leg, next, frames } = sample();
  const saved = structuredClone({ frames, next });
  rollIntoSpace(leg, next, frames, 0.5, receiver);
  expect(legSpot(leg, 3)[0]).toBeLessThan(500);
  expect(legSpot(leg, 4.5)).toEqual([500, 340]);
  let step = Infinity;
  for (let i = 1; i <= 90; i++) {
    const dx = legSpot(leg, i / 20)[0] - legSpot(leg, (i - 1) / 20)[0];
    expect(dx).toBeGreaterThan(0);
    expect(dx).toBeLessThan(step);
    step = dx;
  }
  expect({ frames, next }).toEqual(saved);
});
it("pas yolunu kesmiş oyuncunun arkasından ikinci kez top geçirmez", () => {
  const { leg, next, frames } = sample();
  frames[5]!.away = [0, 0, 450, 340];
  frames[6]!.away = [0, 0, 420, 340];
  rollIntoSpace(leg, next, frames, 0.5, receiver);
  expect(leg.travel).toBe(3);
});

import { expect, it } from "vitest";
import { runningStyle, cutLoad, upcomingCut } from "./gait";
import { shotPosition, ACTION_LEAD, type ClipAction } from "./clip";

it("koşu kimlikle tekrarlanır, ritim ve kol açıklığı farklılaşır", () => {
  const styles = Array.from({ length: 22 }, (_, i) => runningStyle("oyuncu-" + i));
  expect(styles[12]).toEqual(runningStyle("oyuncu-12"));
  expect(new Set(styles.map((s) => s.arm)).size).toBe(22);
  expect(new Set(styles.map((s) => s.cadence)).size).toBe(22);
  for (const { cadence } of styles) expect(Math.abs(cadence - 1)).toBeLessThanOrEqual(0.085);
});
it("dönüşün yükünü önceden bulur, yarı değişimi işareti bozmaz", () => {
  const m = {
    interval: 0.2,
    frames: [
      [0, 0],
      [0, 10],
      [10, 10],
    ].map((home, i) => ({ home, away: home, ball: [0, 0] as [number, number], t: i * 0.2 })),
  };
  expect(upcomingCut(m, 0.14)?.("home", 0)).toBeCloseTo(1);
  expect(cutLoad(0, -10, -10, 0)).toBe(1);
  expect(cutLoad(0, 10, -10, 0)).toBe(-1);
  expect(cutLoad(0, 10, 0, 0)).toBe(0);
  expect(cutLoad(0, 10, 100, 0)).toBe(0);
});
it("pas krampondan hızla ayrılır, kayıtlı yola yumuşak döner", () => {
  const pass: ClipAction = {
    kind: "kick",
    side: "home",
    slot: 2,
    t: -ACTION_LEAD.kick,
    kick: { foot: 1, power: 0.85, height: 0 },
    launch: { x: 0, z: 0, dx: 8, dz: 0 },
  };
  const x = (t: number) => shotPosition([pass], t, t * 20, 0)[0];
  expect(x(0)).toBeCloseTo(0);
  expect(x(0.05)).toBeGreaterThan(1);
  expect(x(0.1) - x(0.05)).toBeLessThan(x(0.05));
  expect(x(0.4)).toBeCloseTo(8);
  expect(shotPosition([pass], 0.05, -1, 0, true)[0]).toBeCloseTo(-x(0.05));
});

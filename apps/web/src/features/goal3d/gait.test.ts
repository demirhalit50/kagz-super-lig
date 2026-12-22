import { expect, it } from "vitest";
import { runningStyle, cutLoad, upcomingStep, brakeLoad, dribbleStep } from "./gait";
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
  expect(upcomingStep(m, 0.14)?.("home", 0).cut).toBeCloseTo(1);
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

it("fren yükü hız kaybı ile artar, ışınlanma ve hızlanma fren sayılmaz", () => {
  expect(brakeLoad(14, 5)).toBe(1);
  expect(brakeLoad(14, 11)).toBeGreaterThan(0);
  expect(brakeLoad(14, 11)).toBeLessThan(brakeLoad(14, 8));
  for (const [a, b] of [
    [0, 0],
    [2, 0],
    [4, 9],
    [10, 10],
    [40, 4],
  ])
    expect(brakeLoad(a!, b!)).toBe(0);
});

it("iki dokunuş arasında top ileri açılır, baskıda ve frende mesafe kısalır", () => {
  // Bir tam koşu döngüsünde her iki ayağın en uzun dokunuşunu bul.
  function maxReach(foot: number, pressure = 0, brake = 0, cut = 0) {
    const cycle = Array.from({ length: 100 }, (_, i) =>
      dribbleStep(i / 100, 7, foot, pressure, brake, cut),
    );
    return Math.max(...cycle.map((p) => p.reach));
  }
  const open = maxReach(1);
  expect(open).toBeGreaterThan(1);
  expect(maxReach(-1)).toBeCloseTo(open);
  expect(maxReach(1, 1)).toBeLessThan(open - 0.2);
  expect(maxReach(1, 0, 1)).toBeLessThan(open - 0.3);
  expect(maxReach(1, 0, 0, -1)).toBeLessThan(open - 0.15);
  const run = (stride: number) => dribbleStep(stride, 7, 1, 0, 0, 0);
  expect(run(0.065).reach).toBeGreaterThan(run(0.565).reach);
  expect(run(0.315).touch).toBe(1);
  expect(run(0.315).side).toBeCloseTo(-1);
  expect(run(0.815).side).toBeCloseTo(1);
  expect(run(0.9999999).reach).toBeCloseTo(run(0).reach, 5);
});

it("yarım saniyelik kayıtta ilk adım, fren ve dönüşü ayırır", () => {
  const step = (a: number[], b: number[], c: number[]) => {
    const frames = [a, a, b, c, c].map((home, i) => ({
      home,
      away: home,
      ball: [0, 0] as [number, number],
      t: i / 2,
    }));
    return upcomingStep({ frames, interval: 0.5 }, 0.94)!("home", 0);
  };
  const go = step([100, 100], [100, 100], [132, 100]);
  const stop = step([100, 100], [132, 100], [132, 100]);
  const turn = step([100, 100], [125, 100], [125, 125]);
  expect(go.start).toBeGreaterThan(0.85);
  expect(go.brake).toBe(0);
  expect(stop.brake).toBeGreaterThan(0.85);
  expect(stop.start).toBe(0);
  expect(turn.cut).toBeLessThan(-0.75);
  expect(turn.brake).toBeGreaterThan(0.1);
  expect(step([100, 100], [100, 100], [560, 400])).toEqual({ cut: 0, brake: 0, start: 0 });
});

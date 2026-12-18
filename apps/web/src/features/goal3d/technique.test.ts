import { approachPlan, shotSteps } from "./shot-steps";
import { it, expect } from "vitest";
import { createBall } from "./ball";
import { driveHeight, drivePath, drivePosition, driveProgress } from "./strike";
import { readStrike, strikePlan, type StrikeContext } from "./technique";

const chance: StrikeContext = {
  position: "LW",
  foot: 1,
  power: 0.83,
  distance: 17,
  height: 1.1,
  freeKick: false,
  penalty: false,
  speed: 2,
  lateral: 0.9,
  offset: 0.08,
  nearest: 3,
  angle: 0.05,
};

it("aynı oyuncu boşlukta iç yüzle, sıkıştığında kısa salınımla vurur", () => {
  const space = strikePlan(chance);
  expect(space.kind).toBe("placed");
  expect(strikePlan({ ...chance, position: "DM" }).kind).toBe("instep");
  const pressed = strikePlan({ ...chance, speed: 6.5, lateral: 4, nearest: 0.8 });
  expect(pressed.kind).toBe("instep");
  expect(pressed.back).toBeLessThan(space.back);
  const still = strikePlan({ ...chance, speed: 0, lateral: 0, nearest: 0.8, power: 1 });
  const sprint = strikePlan({ ...chance, speed: 6.5, lateral: 0, nearest: 0.8, power: 1 });
  expect(still.kind).toBe(sprint.kind);
  expect(sprint.plantWidth).toBeGreaterThan(still.plantWidth);
  expect(strikePlan({ ...chance, height: 0.28 }).kind).toBe("low");
});

it("dış ayak yalnız baskı, enine koşu ve dışa kaçan top bir araya geldiğinde seçilir", () => {
  const wide = { ...chance, nearest: 1.25, offset: 0.38 };
  const outside = strikePlan(wide);
  expect(outside.kind).toBe("outside");
  expect(outside.bend * strikePlan(chance).bend).toBeLessThan(0);
  expect(strikePlan({ ...wide, foot: -1 }).bend).toBe(-outside.bend);
  for (const change of [
    { penalty: true },
    { offset: 0 },
    { lateral: -2 },
    { nearest: 4 },
    { distance: 24 },
  ])
    expect(strikePlan({ ...wide, ...change }).kind).not.toBe("outside");
});

it("ölü yaprakta barajı aşan uçuş iki uçta sabit, az dönüşlü ve tekrarlanabilir", () => {
  const fk = { ...chance, freeKick: true, distance: 26, power: 1 };
  expect(strikePlan(fk).kind).toBe("knuckle");
  expect(strikePlan({ ...fk, angle: 0.39 }).kind).toBe("placed");
  expect(strikePlan({ ...fk, distance: 2 }).kind).toBe("instep");
  const p = drivePath(1, 2.2, 0, 0, 26, 0, 1.35, 1, 0, "knuckle");
  expect(drivePosition(p, 1.012, 1)).toEqual([0, 0]);
  expect(driveHeight(p, 1.38)).toBeGreaterThan(2);
  expect(driveHeight(p, 2.2)).toBeCloseTo(1.35);
  expect(drivePosition(p, 2.2, 1)[0]).toBeCloseTo(26);
  expect(drivePosition(p, 2.2, 1)[1]).toBeCloseTo(0);
  const trace = Array.from({ length: 121 }, (_, i) => drivePosition(p, 1 + i / 100, 1)[1]);
  expect(Math.max(...trace)).toBeGreaterThan(0.05);
  expect(Math.min(...trace)).toBeLessThan(-0.05);
  for (let i = 0; i < trace.length; i++) {
    expect(drivePosition(p, 1 + i / 100, -1)[1]).toBe(-trace[i]!);
    expect(Math.abs(trace[i]!)).toBeLessThan(0.3);
  }
  const ball = createBall();
  ball.move(0, 0, 0, true);
  const initial = ball.mesh.quaternion.clone();
  ball.move(1, 0, 0.35, false, p);
  expect(initial.angleTo(ball.mesh.quaternion)).toBeLessThan(0.15);
  ball.move(0, 0, 0, true);
  ball.move(1, 0, 0.35, false, { ...p, kind: "placed" });
  expect(initial.angleTo(ball.mesh.quaternion)).toBeGreaterThan(2);
});

it("yerden sert vuruşta kavis alçak, ileri hareket kesintisizdir", () => {
  const p = drivePath(1, 2, 0, 0, 20, 0, 0.27, 0.96, 0, "low");
  for (let i = 2; i <= 100; i++) {
    expect(driveHeight(p, 1 + i / 100)).toBeLessThan(0.36);
    expect(driveProgress(p, 1 + i / 100)).toBeGreaterThan(driveProgress(p, 1 + (i - 1) / 100));
  }
});

it("kaleci çıkış yönünü iki kalede aynı okur, sekmede tekrar hazırlık adımı atmaz", () => {
  const p = drivePath(1, 1.44, 0, 0, 12, 2, 1, 0.9, 0.038, "placed");
  const read = readStrike(p, 1, 1.44, 1.09, false);
  expect(readStrike({ ...p, dx: -12, dz: -2 }, 1, 1.44, 1.09, false)).toEqual(read);
  expect(read.reactAt).toBeGreaterThan(readStrike({ ...p, bend: 0 }, 1, 1.44, 1.09, false).reactAt);
  expect(read.reactAt).toBeLessThan(1.44);
  expect(read.read.adjust).toBeGreaterThan(0);
  expect(readStrike(p, -1, 1.44, 1.09, false).read.adjust).toBeLessThan(0);
  expect(readStrike(p, 1, 1.85, 1.5, false).read.preload).toBeGreaterThan(0.8);
  expect(readStrike(p, 1, 1.85, 1.5, true).read.preload).toBe(0);
});

it("çapraz koşuya uzun, dar alana kısa adımla girer ve topun başında durmaz", () => {
  const plan = strikePlan({ ...chance, power: 1 });
  const run = approachPlan(3.5, 1.9, false, plan);
  const small = approachPlan(0.55, 0, false, plan);
  expect(run.stride).toBeGreaterThan(3 * small.stride);
  for (const path of [small, run, approachPlan(0, 0, true, plan)]) {
    let prev = shotSteps(path, plan, -0.74, false);
    for (let k = -73; k <= 33; k++) {
      const cur = shotSteps(path, plan, k / 100, false);
      expect(cur.forward).toBeGreaterThan(prev.forward);
      expect(cur.forward - prev.forward).toBeLessThan(0.086);
      expect(Math.abs(cur.across - prev.across)).toBeLessThan(0.063);
      prev = cur;
    }
  }
  expect(shotSteps(run, plan, -0.74, false).forward).toBeCloseTo(-3.5);
  expect(shotSteps(small, plan, -0.74, false).forward).toBeGreaterThan(-1);
});

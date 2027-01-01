import * as THREE from "three";
import { expect, it } from "vitest";
import { shotPosition, type ClipAction } from "./clip";
import { ballInNet, goalMesh, netImpact } from "./goal";
import { backAt, catchBall, NET_SECONDS, POST_Z, roofAt, sideAt, type Vec } from "./goal-net";

const shot: ClipAction = {
  t: 9.6,
  side: "away",
  slot: 0,
  kind: "concede",
  lineAt: 10,
  reach: { height: 1.3, lateral: 2 },
  flight: {
    x: 32.5,
    z: 1,
    dx: 20,
    dz: 1,
    drive: 0,
    curl: 0,
    extra: 0,
    deflection: 0,
    release: 9,
    end: 10,
  },
};
const parts = (goal: THREE.Group) => {
  goal.updateMatrixWorld(true);
  return goal.getObjectByName("net") as THREE.Mesh;
};

it("kaleci çeldiğinde veya top çizgiye henüz varmadığında file hareket etmez", () => {
  expect(netImpact([{ ...shot, kind: "dive" }], 10.14)).toBeUndefined();
  expect(netImpact([shot], 9.99)).toBeUndefined();
  expect(netImpact([shot], 10 + NET_SECONDS + 1)).toBeUndefined();
  // Çizgiyi geçtiği anda top kayıttaki yerindedir.
  const [x, y, z] = ballInNet(netImpact([shot], 10)!, 52.5, 1.3, 2);
  expect([x, y, z].map((n) => +n.toFixed(3))).toEqual([52.5, 1.3, 2]);
});

it.each([false, true])(
  "golde yalnızca doğru ağ gerilir, geri sarmada aynı dalga oluşur (devre yönü %s)",
  (swapped) => {
    const sign = swapped ? -1 : 1;
    const goal = goalMesh(sign * 52.5);
    const points = parts(goal).geometry.getAttribute("position");
    const original = points.array.slice();
    goal.update(netImpact([shot], 10.25, !swapped), undefined, 10.25);
    expect(points.array).toEqual(original);
    const impact = netImpact([shot], 10.25, swapped)!;
    expect(impact.side).toBe(sign);
    expect(ballInNet(impact, sign * 53, 1, 2 * sign)[2] * sign).toBeGreaterThan(1.8);
    goal.update(impact, undefined, 10.25);
    const deformed = points.array.slice();
    let most = 0,
      z = 0;
    for (let i = 0; i < points.count; i++) {
      const pulled = points.getX(i) - original[i * 3]!;
      if (pulled > most) {
        most = pulled;
        z = points.getZ(i);
      }
      // Direğe ve yere bağlı ip yerinden oynamaz.
      if (original[i * 3]! < 0.01 || original[i * 3 + 1]! < 0.02) expect(pulled).toBeCloseTo(0, 5);
    }
    expect(most).toBeGreaterThan(0.25);
    expect(Math.abs(z - 2)).toBeLessThan(0.5);
    goal.update(undefined, undefined, 30);
    expect(points.array).toEqual(original);
    goal.update(impact, undefined, 10.25);
    expect(points.array).toEqual(deformed);
  },
);

/** Ağın üçgenlerinden geçen en yakın nokta: top yüzeyin içinde mi? */
function outside(mesh: THREE.Mesh, ball: Vec) {
  // Kalenin ortasından topun merkezine giden ışın ağı kesiyorsa top dışarıdadır.
  const from = new THREE.Vector3(0.6, 1, 0),
    to = new THREE.Vector3(...ball);
  const way = to.clone().sub(from);
  const ray = new THREE.Raycaster(from, way.clone().normalize(), 0, way.length());
  return ray.intersectObject(mesh, false).length > 0;
}

it.each([false, true])("top ağın içinde kalır, durur ve yere iner (telefon %s)", (low) => {
  const goal = goalMesh(52.5, low);
  goal.position.x = 0;
  const bad: string[] = [];
  const mesh = parts(goal);
  for (const [y, z] of [
    [0.13, 0],
    [0.5, -3.4],
    [1.2, 3],
    [2.1, 1],
    [2, 3.3],
  ] as const)
    for (const pace of [9, 20, 34])
      for (const across of [-12, 0, 12]) {
        const force = pace > 30 ? 1 : pace > 15 ? 0.5 : 0;
        const run = catchBall({ at: [0.02, y, z], speed: [pace, -1, across], force });
        for (let t = 0.05; t < NET_SECONDS; t += t < 1 ? 0.05 : 0.5) {
          goal.update({ side: 1, age: t, run, force }, undefined, t);
          mesh.geometry.boundingBox = null;
          const ball = run.ball(t);
          if (outside(mesh, ball))
            bad.push(
              [y, z, pace, across, t.toFixed(2), ...ball.map((n) => n.toFixed(2))].join(" "),
            );
          // Reklam panosuna (6,3 m) ve ağın dışındaki eşyalara ulaşmaz.
          expect(ball[0]).toBeLessThan(3.5);
        }
        const last = run.ball(NET_SECONDS),
          before = run.ball(NET_SECONDS - 0.5);
        expect(last[1]).toBeCloseTo(0.125, 2);
        expect(Math.hypot(last[0] - before[0], last[2] - before[2])).toBeLessThan(0.02);
        expect(last[0]).toBeGreaterThan(0.2);
      }
  expect(bad).toEqual([]);
});

it("ağın yüzeyleri köşelerde birleşir", () => {
  for (const z of [0, 2, POST_Z]) {
    const y = roofAt(1.95, z);
    expect(backAt(y, z)).toBeGreaterThan(1.8);
    expect(y).toBeGreaterThan(2.1);
  }
  expect(sideAt(0, 1)).toBeCloseTo(POST_Z);
});

it("sert şut önce daha çabuk yol alır ve aynı anda aynı hedefe ulaşır", () => {
  const hard = { ...shot, flight: { ...shot.flight!, drive: 1 } };
  const x = (a: ClipAction, t: number) => shotPosition([a], t, 0, 0)[0];
  expect(x(hard, 9)).toBe(x(shot, 9));
  expect(x(hard, 9.35)).toBeGreaterThan(x(shot, 9.35));
  expect(x(hard, 10)).toBeCloseTo(x(shot, 10));
});

it("vuruş sertleştikçe ağ derine gerilir ve top arka ağda yukarı sarar", () => {
  const depth = (force: number) => {
    const run = catchBall({ at: [0, 1, 1], speed: [30, 0, 0], force });
    const seen = Array.from({ length: 100 }, (_, n) => run.ball(n / 100));
    return {
      deep: Math.max(...seen.map((b) => b[0] - backAt(b[1], b[2]))),
      high: Math.max(...seen.map((b) => b[1])),
    };
  };
  const [soft, hard] = [depth(0), depth(1)];
  expect(hard.deep).toBeGreaterThan(soft.deep + 0.15);
  expect(hard.high).toBeGreaterThan(soft.high + 0.4);
});

it("yan file önce gerilir ve top köşeden içeri döner", () => {
  const run = catchBall({ at: [0, 1.91, 3.21], speed: [23, 1.35, 8.9], force: 0.83 });
  expect(run.axis).toBe(2);
  expect(run.impact).toBeGreaterThan(0);
  const shift = new THREE.Vector3();
  const q: Vec = [1.3, 1.95, sideAt(1.3, 1.95)];
  run.push(q, run.impact - 0.001, shift);
  expect(shift.length()).toBe(0);
  run.push(q, run.impact + 0.04, shift);
  expect(shift.z).toBeGreaterThan(0.05);
  expect(run.ball(0.8)[2]).toBeLessThan(3.5);
});

it("yerden şutta alt ip sabit kalır, top sekip ağdan ayrılır", () => {
  const run = catchBall({ at: [0, 0.125, -0.84], speed: [17.5, 0, -3.3], force: 0.43 });
  const shift = new THREE.Vector3();
  run.push([2.35, 0, -1.35], 0.17, shift);
  expect(shift.length()).toBe(0);
  expect(run.ball(0.19)[1]).toBeGreaterThan(0.15);
  expect(run.ball(0.8)[0]).toBeLessThan(2.1);
});

it("tavana yükselen şutta ilk teması üst ağ karşılar", () => {
  const run = catchBall({ at: [0, 2.14, -0.96], speed: [25, 4.8, 1.1], force: 0.82 });
  expect(run.axis).toBe(1);
  expect(run.ball(0.5)[1]).toBeLessThan(2);
});

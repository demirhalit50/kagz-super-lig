import * as THREE from "three";
import { expect, it } from "vitest";
import { shotPosition, type ClipAction } from "./clip";
import { goalMesh, netImpact } from "./goal";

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

it("kaleci çeldiğinde veya top çizgiye henüz varmadığında file hareket etmez", () => {
  expect(netImpact([{ ...shot, kind: "dive" }], 10.14)).toBeUndefined();
  expect(netImpact([shot], 9.99)).toBeUndefined();
  expect(netImpact([shot], 10)?.depth).toBeCloseTo(0);
  expect(netImpact([shot], 10.07)?.age).toBeLessThan(0);
  expect(netImpact([shot], 12)).toBeUndefined();
});
it.each([false, true])(
  "golde yalnızca doğru ağ gerilir, geri sarmada aynı dalga oluşur (devre yönü %s)",
  (swapped) => {
    const sign = swapped ? -1 : 1;
    const goal = goalMesh(sign * 52.5);
    const net = goal.children.find((c) => c instanceof THREE.LineSegments) as THREE.LineSegments;
    const points = net.geometry.getAttribute("position");
    const original = points.array.slice();
    goal.updateNet(netImpact([shot], 10.18, !swapped));
    expect(points.array).toEqual(original);
    const impact = netImpact([shot], 10.18, swapped)!;
    expect(impact.side).toBe(sign);
    expect(impact.z).toBe(2 * sign);
    expect(impact.depth).toBeGreaterThan(2.1);
    goal.updateNet(impact);
    const deformed = points.array.slice();
    let max = 0,
      center = 0;
    for (let i = 0; i < points.count; i++) {
      const delta = points.getX(i) - original[i * 3]!;
      if (delta > max) {
        max = delta;
        center = points.getZ(i);
      }
      if (points.getY(i) < 0.03 || Math.abs(points.getZ(i)) > 3.71) expect(delta).toBe(0);
    }
    expect(max).toBeGreaterThan(0.22);
    expect(center).toBeCloseTo(2, 0);
    goal.updateNet(undefined);
    expect(points.array).toEqual(original);
    goal.updateNet(impact);
    expect(points.array).toEqual(deformed);
  },
);

it("sert şut önce daha çabuk yol alır ve aynı anda aynı hedefe ulaşır", () => {
  const hard = { ...shot, flight: { ...shot.flight!, drive: 1 } };
  const x = (a: ClipAction, t: number) => shotPosition([a], t, 0, 0)[0];
  expect(x(hard, 9)).toBe(x(shot, 9));
  expect(x(hard, 9.35)).toBeGreaterThan(x(shot, 9.35));
  expect(x(hard, 10)).toBeCloseTo(x(shot, 10));
});

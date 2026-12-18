import { bootGeometry, bootFinish } from "./boots";
import { POSITIONS } from "@kagz/shared";
import { haircut } from "./hair";
import * as THREE from "three";
import { expect, it } from "vitest";
import { playerLook } from "./appearance";
import { BALL_R, createBall } from "./ball";
import { goalMesh } from "./goal";

it("oyuncu kimlikleri tekrar üretilebilir ve aynı kadroda farklı görünür", () => {
  const ids = Array.from({ length: 22 }, (_, i) => "club-5-p" + (i + 1));
  const faces = ids.map((id) => playerLook(id));
  expect(
    ids
      .reverse()
      .map((id) => playerLook(id))
      .reverse(),
  ).toEqual(faces);
  expect(new Set(faces.map((p) => [p.style, p.beard, p.skin, p.hair, p.iris].join())).size).toBe(
    22,
  );
});
it("topun panelleri dışa dönük ve dikişlerde kapalı", () => {
  const pos = createBall().mesh.geometry.getAttribute("position");
  const edges = new Map<string, number>();
  const key = (p: THREE.Vector3) =>
    p
      .toArray()
      .map((n) => Math.round(n * 1e6))
      .join(",");
  let minArea = Infinity,
    maxRadius = 0,
    minRadius = Infinity;
  for (let i = 0; i < pos.count; i += 3) {
    const tri = [0, 1, 2].map((j) => new THREE.Vector3().fromBufferAttribute(pos, i + j));
    const [a, b, c] = tri as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
    minArea = Math.min(minArea, a.dot(b.clone().sub(a).cross(c.clone().sub(a))));
    tri.forEach((p, j) => {
      const edge = [key(p), key(tri[(j + 1) % 3]!)].sort().join("/");
      edges.set(edge, (edges.get(edge) ?? 0) + 1);
      maxRadius = Math.max(maxRadius, p.length());
      minRadius = Math.min(minRadius, p.length());
    });
  }
  expect(minArea).toBeGreaterThan(0);
  expect(new Set(edges.values())).toEqual(new Set([2]));
  expect(maxRadius).toBeCloseTo(BALL_R, 6);
  expect(minRadius).toBeGreaterThan(0.99 * BALL_R);
});
it.each([-52.5, 52.5])("file kale ağzını kapatmaz ve sahanın dışında kalır (x=%s)", (x) => {
  const goal = goalMesh(x);
  goal.updateMatrixWorld();
  const net = goal.children.find((o) => o instanceof THREE.LineSegments) as THREE.LineSegments;
  const pos = net.geometry.getAttribute("position");
  const p = new THREE.Vector3();
  let minDepth = Infinity,
    back = 0,
    obstructed = false;
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).applyMatrix4(net.matrixWorld);
    const depth = (p.x - x) * Math.sign(x);
    minDepth = Math.min(minDepth, depth);
    back = Math.max(back, depth);
    if (depth < 1.5 && p.y < 2.44 && Math.abs(p.z) < 3.66) obstructed = true;
  }
  expect(minDepth).toBeGreaterThanOrEqual(-1e-6);
  expect(back).toBeGreaterThan(2);
  expect(obstructed).toBe(false);
});

it("aynı kimlik için yüz ve vücut ölçüleri korunur, kadroda farklı silüetler oluşur", () => {
  const squad = Array.from({ length: 22 }, (_, i) => playerLook("club-5-p" + (i + 1)));
  for (const key of [
    "height",
    "shoulders",
    "arms",
    "legs",
    "neck",
    "cheek",
    "bridge",
    "midface",
    "asymmetry",
    "chin",
    "noseWidth",
    "eyeSpacing",
  ] as const) {
    expect(new Set(squad.map((v) => v[key])).size).toBe(22);
  }
  for (const look of squad) {
    expect(look.shoulders).toBeGreaterThanOrEqual(-0.055);
    expect(look.shoulders).toBeLessThan(0.08);
    expect(look.arms).toBeGreaterThanOrEqual(-0.14);
    expect(look.arms).toBeLessThan(0.015);
    expect(look.neck).toBeGreaterThanOrEqual(0.99);
    expect(look.neck).toBeLessThan(1.065);
    expect(look.height).toBeGreaterThan(0.94);
    expect(look.height).toBeLessThan(1.06);
  }
});

it.each([0, 1, 2, 3, 4, 5, 6])(
  "saç modeli %s geçerli yüzeylere ve uzak plan sınırına sahiptir",
  (style) => {
    const g = haircut(style, 12.45);
    if (style === 0 || style === 6) {
      expect(g).toBeNull();
      return;
    }
    const index = g!.index!;
    expect(g!.userData.distantCount % 3).toBe(0);
    expect(g!.userData.distantCount).toBeLessThan(index.count);
    expect(g!.userData.distantCount).toBeGreaterThan(0);
    expect(index.array.every((i) => i < g!.getAttribute("position").count)).toBe(true);
    for (const name of ["position", "normal", "uv", "color"]) {
      expect(g!.getAttribute(name).array.every(Number.isFinite)).toBe(true);
    }
    g!.dispose();
  },
);

it("iki kısa kesim aynı kimlikle tekrar üretilebilir ve uzaktan da görünür", () => {
  const crop = haircut(1, 66.4)!;
  const comb = haircut(1, 52.1)!;
  const again = haircut(1, 66.4)!;
  expect(crop.getAttribute("position").count).not.toBe(comb.getAttribute("position").count);
  expect(crop.getAttribute("position").array).toEqual(again.getAttribute("position").array);
  for (const g of [crop, comb, again]) {
    expect(g.userData.distantCount).toBeGreaterThan(0);
    expect(g.userData.distantCount).toBeLessThan(g.index!.count);
    g.dispose();
  }
});

it("mevki değişince yüz ve donanım aynı kalır, bilinmeyen mevkide eski ölçüler kullanılır", () => {
  const id = "club-5-p15";
  const base = playerLook(id);
  for (const name of ["", "unknown", "__proto__"]) expect(playerLook(id, name)).toEqual(base);
  for (const position of POSITIONS) {
    const look = playerLook(id, position);
    expect(look).toMatchObject({
      skin: base.skin,
      hair: base.hair,
      style: base.style,
      seed: base.seed,
      jaw: base.jaw,
      boots: base.boots,
      iris: base.iris,
    });
    expect(look.height).not.toBe(base.height);
  }
  expect(playerLook(id, "GK").height).toBeGreaterThan(playerLook(id, "CM").height);
  expect(playerLook(id, "CB").shoulders).toBeGreaterThan(playerLook(id, "LW").shoulders);
  expect(playerLook(id, "ST").legs).toBeGreaterThan(playerLook(id, "LM").legs);
  expect(playerLook(id, "LB")).toEqual(playerLook(id, "RB"));
});

it.each(POSITIONS)(
  "%s için aynı mevkide çeşitlilik ve ince vücut sınırları korunur",
  (position) => {
    const squad = Array.from({ length: 32 }, (_, i) => playerLook("team-" + i, position));
    expect(new Set(squad.map((p) => p.height)).size).toBe(squad.length);
    for (const p of squad) {
      for (const [value, min, max] of [
        [p.height, 0.94, 1.06],
        [p.shoulders, -0.055, 0.08],
        [p.neck, 0.99, 1.065],
        [p.arms, -0.14, 0.015],
        [p.legs, -0.115, 0.15],
        [p.waist, -0.075, 0.075],
      ] as const) {
        expect(value).toBeGreaterThanOrEqual(min);
        expect(value).toBeLessThanOrEqual(max);
      }
    }
  },
);

it("22 saha yuvasında 22 farklı ana renk ve çiftin iki yanında aynı paneller", () => {
  const finishes = Array.from({ length: 22 }, (_, i) => bootFinish(i));
  expect(new Set(finishes.map((f) => f.primary.getHex())).size).toBe(22);
  const left = bootGeometry(1),
    right = bootGeometry(-1);
  const panel = left.getAttribute("panel");
  expect(panel.count).toBe(left.getAttribute("position").count);
  expect(panel.array).toEqual(right.getAttribute("panel").array);
  expect(new Set(Array.from({ length: panel.count }, (_, i) => panel.getZ(i))).size).toBe(4);
  for (const f of finishes) f.material.dispose();
  left.dispose();
  right.dispose();
});

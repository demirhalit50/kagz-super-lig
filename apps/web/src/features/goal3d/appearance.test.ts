import { bootGeometry, bootFinish } from "./boots";
import { POSITIONS } from "@kagz/shared";
import { HAIRCUTS } from "./face-look";
import { hairPiece } from "./hair";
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
  const net = goal.getObjectByName("net") as THREE.Mesh;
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
    if (depth < 1.5 && p.y < 2.15 && Math.abs(p.z) < 3.4) obstructed = true;
  }
  // Ağın ipi direğe sarılır: çizginin en çok 1 cm önüne taşabilir.
  expect(minDepth).toBeGreaterThanOrEqual(-0.01);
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

it("ten koyulaştıkça saç ve göz de koyulaşır, her kesim kadrolarda görülür", () => {
  const luma = (hex: number) => {
    const c = new THREE.Color(hex);
    return 0.3 * c.r + 0.59 * c.g + 0.11 * c.b;
  };
  const crowd = Array.from({ length: 600 }, (_, i) => playerLook("club-" + (i % 12) + "-p" + i));
  expect(new Set(crowd.map((p) => p.style)).size).toBe(HAIRCUTS.length);
  const mean = (tone: number, key: "skin" | "iris") => {
    const group = crowd.filter((p) => p.tone === tone);
    return group.reduce((sum, p) => sum + luma(p[key]), 0) / group.length;
  };
  for (const key of ["skin", "iris"] as const) {
    expect(mean(0, key)).toBeGreaterThan(mean(1, key));
    expect(mean(1, key)).toBeGreaterThan(mean(2, key));
  }
  // Camgöbeği göz yok: koyu tende iris her zaman kahverengi.
  for (const p of crowd.filter((p) => p.tone === 2)) {
    const iris = new THREE.Color(p.iris);
    expect(iris.r).toBeGreaterThan(iris.b);
  }
  // Ağartılmış saç seyrek kalır.
  const bleached = crowd.filter((p) => p.tone > 0 && luma(p.hair) > 0.15).length;
  expect(bleached).toBeLessThan(crowd.length * 0.06);
});

it("topuz ve burgular geçerli yüzeydir, aynı tohumla aynı çıkar, uzakta azalır", () => {
  for (const [style, name] of HAIRCUTS.entries()) {
    const g = hairPiece(style, 12.45);
    if (name !== "bun" && name !== "twists") {
      expect(g).toBeNull();
      continue;
    }
    const again = hairPiece(style, 12.45)!;
    expect(g!.getAttribute("position").array).toEqual(again.getAttribute("position").array);
    const index = g!.index!;
    expect(g!.userData.distantCount % 3).toBe(0);
    expect(g!.userData.distantCount).toBeGreaterThan(0);
    expect(g!.userData.distantCount).toBeLessThan(index.count);
    expect(index.array.every((i: number) => i < g!.getAttribute("position").count)).toBe(true);
    for (const key of ["position", "normal", "uv", "color"]) {
      expect(g!.getAttribute(key).array.every(Number.isFinite)).toBe(true);
    }
    g!.dispose();
    again.dispose();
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
  "%s için aynı mevkide boy ve vücut tipi gözle ayrılır, sporcu sınırında kalır",
  (position) => {
    const squad = Array.from({ length: 32 }, (_, i) => playerLook("team-" + i, position));
    expect(new Set(squad.map((p) => p.height)).size).toBe(squad.length);
    // En uzun ile en kısa, en ince ile en kalıplı arasında televizyonda görülecek fark var.
    const spread = (pick: (p: (typeof squad)[number]) => number) =>
      Math.max(...squad.map(pick)) - Math.min(...squad.map(pick));
    expect(spread((p) => p.height)).toBeGreaterThan(0.06);
    expect(spread((p) => p.girth)).toBeGreaterThan(0.08);
    for (const p of squad) {
      for (const [value, min, max] of [
        [p.height, 0.9, 1.1],
        [p.shoulders, -0.11, 0.15],
        [p.neck, 0.94, 1.11],
        [p.arms, -0.24, 0.1],
        [p.legs, -0.26, 0.27],
        [p.waist, -0.13, 0.15],
        [p.girth, 0.93, 1.07],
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

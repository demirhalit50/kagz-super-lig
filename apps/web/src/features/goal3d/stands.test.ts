import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { InstancedMesh, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { describe, expect, it } from "vitest";
import { crowdPoses } from "./assets";
import { farPerson, PART } from "./crowd-look";
import {
  buildStands,
  cheerAmount,
  crowdSeats,
  fallbackPerson,
  END_GAP,
  SIDE_GAP,
  STAND_ROWS,
  standRows,
} from "./stands";

describe("3D tribün ve seyirci", () => {
  it("dört kenarda basamaklar; sahanın ve kale arkası kamerasının dışında", () => {
    const rows = standRows();
    expect(rows).toHaveLength(4 * STAND_ROWS);
    for (const r of rows) {
      const [x, , z] = r.center;
      const [sx, , sz] = r.size;
      const inX = Math.abs(x) - sx / 2;
      const inZ = Math.abs(z) - sz / 2;
      // Kenar ya taç çizgisinin SIDE_GAP ötesinde ya da kale çizgisinin END_GAP ötesinde.
      expect(inZ >= 34 + SIDE_GAP - 1e-9 || inX >= 52.5 + END_GAP - 1e-9).toBe(true);
    }
    // Kale arkası kamerası (kale çizgisinin 22 m gerisi) tribünün içinde kalmaz.
    expect(END_GAP).toBeGreaterThan(22);
    // Arka sıralar daha yüksek.
    const north = rows.filter((r) => r.side === "north");
    expect(north[STAND_ROWS - 1]!.size[1]).toBeGreaterThan(north[0]!.size[1]);
  });

  it("seyirci rastgelesiz; kale arkaları kendi takımının, yanlar çoğunlukla ev sahibinin", () => {
    const seats = crowdSeats();
    expect(seats).toEqual(crowdSeats());
    expect(seats.length).toBeGreaterThan(1500);
    // Telefonda akıcı kalsın: binlerce, on binlerce değil.
    expect(seats.length).toBeLessThan(5000);
    const west = seats.filter((s) => s.x < -52.5 - END_GAP + 1);
    const east = seats.filter((s) => s.x > 52.5 + END_GAP - 1);
    expect(west.length).toBeGreaterThan(0);
    expect(west.every((s) => s.fan === "home")).toBe(true);
    expect(east.every((s) => s.fan === "away")).toBe(true);
    const sides = seats.filter((s) => Math.abs(s.z) > 34 + SIDE_GAP - 1);
    const home = sides.filter((s) => s.fan === "home").length / sides.length;
    expect(home).toBeGreaterThan(0.6);
    expect(home).toBeLessThan(0.8);
    for (const s of seats) {
      expect(s.phase).toBeGreaterThanOrEqual(0);
      expect(s.phase).toBeLessThan(Math.PI * 2);
    }
  });

  it("kamera dışındaki tribünler elenebilir ve mobilde seyirci sayısı yarıya iner", () => {
    const kit = { primary: "#1166ff", secondary: "#ffffff" };
    const count = (lowPower: boolean) => {
      const { group } = buildStands(kit, kit, [], lowPower);
      const sectors = group.children.filter((m): m is InstancedMesh => m instanceof InstancedMesh);
      expect(sectors.length).toBeGreaterThan(4);
      expect(
        sectors.every((m) => m.frustumCulled && m.boundingSphere && m.boundingSphere.radius < 25),
      ).toBe(true);
      return sectors.reduce((n, m) => n + m.count, 0);
    };
    expect(count(false)).toBe(crowdSeats().length);
    expect(count(true)).toBe(Math.ceil(crowdSeats().length / 2));
  });

  it("uzaktaki bölüm sade figüre iner, yaklaşınca ayrıntılı modele döner", () => {
    const kit = { primary: "#1166ff", secondary: "#ffffff" };
    const stands = buildStands(kit, kit);
    const sectors = stands.group.children.filter(
      (m): m is InstancedMesh => m instanceof InstancedMesh,
    );
    const near = sectors.map((m) => m.geometry);
    stands.setView(new Vector3(0, 10, 0), 5);
    expect(sectors.every((m, i) => m.geometry !== near[i])).toBe(true);
    expect(sectors.every((m) => m.geometry.getAttribute("aPhase").count >= m.count)).toBe(true);
    stands.setView(new Vector3(0, 10, 0), 500);
    expect(sectors.map((m) => m.geometry)).toEqual(near);
  });

  it("seyircinin saçı, teni, pantolonu ve atkısı ayrı bölgelerdir", () => {
    const parts = new Set<number>(farPerson().getAttribute("part").array);
    for (const p of [PART.skin, PART.hair, PART.trousers, PART.shirt]) expect(parts).toContain(p);
    expect(farPerson().getAttribute("position").count / 3).toBeLessThan(60);
  });

  it("golde seyirci zıplar, 6 sn'de söner; kavgada zıplamaz", () => {
    expect(cheerAmount(99, 100)).toBe(0);
    expect(cheerAmount(100, 100)).toBe(0);
    expect(cheerAmount(100.3, 100)).toBeCloseTo(0.95);
    expect(cheerAmount(103, 100)).toBeCloseTo(0.5);
    expect(cheerAmount(106.1, 100)).toBe(0);
    expect(cheerAmount(100.3, null)).toBe(0);
  });

  it("seyirci modeli: 8 poz, ayaklar yerde, boy metre cinsinden, tişört köşeleri işaretli", async () => {
    const file = readFileSync(resolve(__dirname, "../../../public/3d/crowd.glb"));
    // jsdom: ArrayBuffer bu ortamın sınıfından olsun (GLTFLoader `instanceof` ile bakar).
    const data = new ArrayBuffer(file.byteLength);
    new Uint8Array(data).set(file);
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.parseAsync(data, "");
    const poses = crowdPoses(gltf);
    expect(poses).toHaveLength(8);
    for (const g of poses) {
      g.computeBoundingBox();
      const box = g.boundingBox!;
      expect(box.min.y).toBeCloseTo(0, 1);
      expect(box.max.y).toBeGreaterThan(1.2);
      // El kaldıran pozlarda kol başın üstünde.
      expect(box.max.y).toBeLessThan(2.2);
      const color = g.getAttribute("color");
      expect(color.itemSize).toBe(4);
      const alphas = new Set<number>();
      for (let i = 0; i < color.count; i++) alphas.add(Math.round(color.getW(i)));
      expect(alphas).toEqual(new Set([0, 1]));
      // Telefonda binlerce kopya: poz başına az üçgen.
      expect(g.getAttribute("position").count / 3).toBeLessThan(600);
    }
  });

  it("yedek figür modelle aynı renk düzeninde: hepsi takım rengine boyanır", () => {
    const color = fallbackPerson().getAttribute("color");
    expect(color.itemSize).toBe(4);
    expect(color.getW(0)).toBe(1);
  });
});

it("bayraklar saha dışında, takım renklerinde ve tek geometride kalır", async () => {
  const { supporterFlags } = await import("./upper-tier");
  const { mesh } = supporterFlags(
    { primary: "#003399", secondary: "#ffffff" },
    { primary: "#ffee00", secondary: "#000000" },
  );
  const positions = mesh.geometry.getAttribute("position");
  const cloth = mesh.geometry.getAttribute("cloth");
  expect(positions.count).toBe(cloth.count);
  expect(positions.count).toBeLessThan(4000);
  let nearest = Infinity;
  for (let i = 0; i < positions.count; i++) {
    nearest = Math.min(
      nearest,
      Math.max(Math.abs(positions.getX(i)) - 52.5, Math.abs(positions.getZ(i)) - 34),
    );
  }
  expect(nearest).toBeGreaterThan(SIDE_GAP);
  expect(Array.isArray(mesh.material)).toBe(false);
  mesh.geometry.dispose();
  mesh.material.dispose();
});

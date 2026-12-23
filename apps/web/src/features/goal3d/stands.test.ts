import { InstancedMesh, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { fanGeometry, farFan, PART } from "./fans";
import { buildStands, crowdSeats, END_GAP, SIDE_GAP, STAND_ROWS, standRows } from "./stands";
import { crowdMood } from "./crowd-mood";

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
    expect(seats.length).toBeLessThan(6500);
    const west = seats.filter((s) => s.x < -52.5 - END_GAP + 1 && Math.abs(s.z) < 34);
    const east = seats.filter((s) => s.x > 52.5 + END_GAP - 1 && Math.abs(s.z) < 34);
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

  it("kamera dışındaki tribünler elenebilir ve mobilde seyircinin üçte biri çizilmez", () => {
    const kit = { primary: "#1166ff", secondary: "#ffffff" };
    const count = (lowPower: boolean) => {
      const { group } = buildStands(kit, kit, lowPower);
      const sectors = group.children.filter((m): m is InstancedMesh => m instanceof InstancedMesh);
      expect(sectors.length).toBeGreaterThan(4);
      expect(
        sectors.every((m) => m.frustumCulled && m.boundingSphere && m.boundingSphere.radius < 25),
      ).toBe(true);
      return sectors.reduce((n, m) => n + m.count, 0);
    };
    expect(count(false)).toBe(crowdSeats().length);
    expect(count(true)).toBe(Math.ceil((crowdSeats().length * 2) / 3));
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

  it("seyirci gövdesi: ayaklar yerde, bölgeleri ayrı, telefonda binlercesi çizilecek kadar hafif", () => {
    for (const [g, most] of [
      // Yakın model yalnızca kameranın çevresinde çizilir (telefonda daha dar bir çevrede).
      [fanGeometry(), 1200],
      [farFan(), 110],
    ] as const) {
      const parts = new Set<number>(g.getAttribute("part").array);
      for (const p of [PART.skin, PART.hair, PART.trousers, PART.shirt, PART.sleeve, PART.scarf])
        expect(parts).toContain(p);
      g.computeBoundingBox();
      // Eldeki bayrak bağlanma pozunda aşağı sarkar; ayaklar ve gövde yerin üstünde.
      const at = g.getAttribute("position");
      const limb = g.getAttribute("limb");
      for (let i = 0; i < at.count; i++)
        if (limb.getX(i) < 14) expect(at.getY(i)).toBeGreaterThan(-0.1);
      expect(g.boundingBox!.max.y).toBeGreaterThan(1.65);
      expect(g.boundingBox!.max.y).toBeLessThan(1.8);
      expect(g.index!.count / 3).toBeLessThan(most);
      expect(Array.from(g.getAttribute("normal").array).every(Number.isFinite)).toBe(true);
    }
  });

  it("golde atanın tribünü coşar, yiyeninki susar; kale önündeki atakta herkes ayağa kalkar", () => {
    const at = (t: number, ball: [number, number] = [0, 0]) =>
      crowdMood(t, 1, 100, "home", ball, true);
    expect(at(99).cheer).toEqual([0, 0]);
    expect(at(101).cheer[0]).toBeGreaterThan(0.95);
    expect(at(101).cheer[1]).toBe(0);
    expect(at(103).sad).toEqual([0, 1]);
    expect(at(103, [48, 2]).tense[0]).toBe(0);
    expect(at(120)).toMatchObject({ cheer: [0, 0], sad: [0, 0], tense: [0, 0] });
    expect(at(120, [48, 2]).tense[0]).toBe(1);
    expect(at(120, [48, 30]).tense[0]).toBe(0);
    // Canlı maçta saat hızlı akar, coşku gerçek süresini korur.
    expect(crowdMood(110, 2.6, 100, "away", [0, 0], true).cheer[1]).toBeGreaterThan(0.6);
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

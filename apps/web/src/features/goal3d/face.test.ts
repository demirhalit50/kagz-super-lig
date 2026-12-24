import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { expect, it } from "vitest";
import { expression } from "./face";
import { faceLook } from "./face-look";
import { bakeHead, headLibrary } from "./head-bake";
import { modelRig } from "./players";
import { clonePlayer } from "./portrait";

it("kırpma sırasında açılma ve kısma devreden çıkar, geri sarınca aynı ifade gelir", () => {
  const pose = (t: number) => expression(t, 0, 7.2, 0.4, 2, "strike", 0.5);
  const shut = pose(0.07);
  expect(shut).toMatchObject({ blink: 1, widen: 0, squint: 0 });
  expect(pose(0.2).blink).toBe(0);
  expect(pose(0.07)).toEqual(shut);
  const goal = expression(0.2, 0, 7.2, 0.4, 2, "celebrate", 0.5);
  expect(goal.smile).toBeGreaterThan(pose(0.2).smile);
  expect(goal.focus).toBeLessThan(pose(0.2).focus);
  for (const state of [shut, pose(0.2), goal]) {
    for (const value of Object.values(state)) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
  }
});

it("yüz geometrisi ortak, mimikler ve uzaklık düzeyi oyuncuya özeldir", async () => {
  await MeshoptDecoder.ready;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const parse = (name: string) =>
    loader.parseAsync(
      Uint8Array.from(readFileSync(resolve(__dirname, "../../../public/3d/" + name + ".glb")))
        .buffer,
      "",
    );
  const [body, head] = await Promise.all([parse("player"), parse("face")]);
  const source = head.scene.getObjectByName("MatchFace") as THREE.Mesh;
  body.scene.getObjectByName("Head")!.add(source);
  const scene = new THREE.Scene();
  const create = (slot: number) =>
    modelRig(scene, body, {
      slot,
      side: "home",
      kit: { primary: "#123456", secondary: "#ffffff" },
      actions: [{ kind: "celebrate", t: 0, side: "home", slot: 9 }],
    });
  const a = create(9),
    b = create(10);
  const left = a.group.getObjectByName("MatchFace") as THREE.Mesh;
  const right = b.group.getObjectByName("MatchFace") as THREE.Mesh;
  expect(left.geometry).toBe(right.geometry);
  expect(left.material).not.toBe(right.material);
  const names = Object.keys(expression(0, 0, 0, 0, 0, undefined, 0));
  expect(Object.keys(left.morphTargetDictionary!).sort()).toEqual(names.sort());
  for (const attr of left.geometry.morphAttributes.position!) {
    expect(attr.count).toBe(left.geometry.attributes.position!.count);
    expect(attr.array.some((x) => x !== 0)).toBe(true);
  }
  for (const rig of [a, b]) rig.update(0, 0, 1, 0, new THREE.Vector3(0, 0, 2), true);
  const smile = left.morphTargetDictionary!.smile!;
  expect(left.morphTargetInfluences![smile]).toBeGreaterThan(
    right.morphTargetInfluences![smile]! + 0.2,
  );
  expect(source.morphTargetInfluences![smile]).toBe(0);
  // Portre kopyası çene ve boyun teninin baş konumunu kendi kamerasıyla günceller.
  const copy = clonePlayer(a.group).getObjectByName("MatchFace") as THREE.Mesh;
  expect(Object.hasOwn(left, "onBeforeRender")).toBe(true);
  expect(copy.onBeforeRender).toBe(left.onBeforeRender);
  const eyes = a.group.getObjectByName("Eyes")!;
  a.setDistant!(true);
  a.setIdentity!("club-5-p15", "RM");
  const hair = a.group.getObjectByName("HairShell") as THREE.Mesh;
  const other = b.group.getObjectByName("HairShell") as THREE.Mesh;
  const headBone = a.group.getObjectByName("Head")!;
  const wideScale = headBone.scale.y;
  a.setIdentity!("club-5-p15", "CB");
  expect(headBone.scale.y).toBeLessThan(wideScale);
  expect(a.group.getObjectByName("HairShell")).toBe(hair);
  a.setIdentity!("club-5-p15", "RM");
  expect(headBone.scale.y).toBe(wideScale);
  // Uzakta da aynı kafa: aynı köşeler, seyrek dizin, daha az saç katmanı. Paket yüz çizilmez.
  expect(left.visible).toBe(true);
  expect(left.geometry.getAttribute("position")).toBe(right.geometry.getAttribute("position"));
  expect(left.geometry.index!.count).toBeLessThan(right.geometry.index!.count / 5);
  expect(hair.geometry.index!.count).toBeLessThan(other.geometry.index!.count / 10);
  expect(hair.geometry.getAttribute("position")).toBe(other.geometry.getAttribute("position"));
  expect(eyes.visible).toBe(false);
  a.setDistant!(false);
  expect(left.geometry).toBe(right.geometry);
  expect(hair.geometry).toBe(other.geometry);
});

it("kafalar MakeHuman biçimlerinden karışır: herkes ayrı, sonuç kararlı, kapak gözün üstünde", async () => {
  await MeshoptDecoder.ready;
  const file = readFileSync(resolve(__dirname, "../../../public/3d/face.glb"));
  const gltf = await new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .parseAsync(Uint8Array.from(file).buffer, "");
  const face = gltf.scene.getObjectByName("MatchFace") as THREE.Mesh;
  const library = headLibrary(face);
  // Biçimler ayrıldı; köşe niteliği olarak ekran kartına gitmez.
  expect(Object.keys(face.geometry.attributes).sort()).toEqual(["normal", "position", "uv"]);
  const count = library.rest.length / 3;
  expect(library.far.every((i) => i < count)).toBe(true);
  const look = (skin: number, seed: number) => {
    let state = seed;
    return faceLook(
      { skin, hair: 0, iris: 0 },
      () => (state = (state * 16807) % 2147483647) / 2147483647,
    );
  };
  const bake = (skin: number, seed: number) => {
    const { head } = look(skin, seed);
    for (const [name] of head) expect(library.shapes.has(name)).toBe(true);
    const out = new Float32Array(count * 8);
    bakeHead(library, head, out);
    return out;
  };
  const heads = Array.from({ length: 11 }, (_, i) => bake(i % 8, 97 + i * 1301));
  expect(bake(3, 97 + 3 * 1301)).toEqual(heads[3]);
  for (const [i, a] of heads.entries()) {
    expect(a.every(Number.isFinite)).toBe(true);
    for (const b of heads.slice(0, i)) {
      let far = 0;
      for (let k = 0; k < a.length; k += 8)
        far = Math.max(
          far,
          Math.hypot(a[k]! - b[k]!, a[k + 1]! - b[k + 1]!, a[k + 2]! - b[k + 2]!),
        );
      // En çok ayrışan yerde en az 4 mm: ışık altında ayrı insan okunur.
      expect(far).toBeGreaterThan(0.004);
    }
    // Hiçbir köşe komşusundan kopup diken olmaz.
    for (let k = 0; k < library.index.length; k += 3) {
      const [p, q] = [library.index[k]!, library.index[k + 1]!];
      const edge = (list: ArrayLike<number>, stride: number) =>
        Math.hypot(...[0, 1, 2].map((c) => list[p * stride + c]! - list[q * stride + c]!));
      if (edge(a, 8) > edge(library.rest, 3) + 0.012) throw new Error(`diken: ${p}-${q}`);
    }
  }
});

it("dinlenen yüz şaşkın değildir: kapak hafif iner, ağız kapalı kalır", () => {
  for (let seed = 0; seed < 70; seed += 3.7) {
    const rest = expression(1, seed, 0, 0, 30, undefined, 0);
    expect(rest.widen).toBe(0);
    expect(rest.jaw).toBeLessThan(0.02);
    expect(rest.jaw).toBeLessThan(expression(1, seed, 7.5, 0.5, 30, undefined, 0).jaw);
  }
});

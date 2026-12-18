import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { expect, it } from "vitest";
import { expression, FACE_OFFSET_Y } from "./face";
import { modelRig } from "./players";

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
  expect(left.morphTargetInfluences![smile]).toBeGreaterThan(0);
  expect(right.morphTargetInfluences![smile]).toBe(0);
  expect(source.morphTargetInfluences![smile]).toBe(0);
  const eyes = a.group.getObjectByName("Eyes")!;
  a.setDistant!(true);
  a.setIdentity!("club-5-p15", "RM");
  const hair = a.group.getObjectByName("HairDetail")!;
  const headBone = a.group.getObjectByName("Head")!;
  const wideScale = headBone.scale.y;
  a.setIdentity!("club-5-p15", "CB");
  expect(headBone.scale.y).toBeLessThan(wideScale);
  expect(a.group.getObjectByName("HairDetail")).toBe(hair);
  a.setIdentity!("club-5-p15", "RM");
  expect(headBone.scale.y).toBe(wideScale);
  expect(hair.position.y).toBe(0);
  expect(left.visible).toBe(false);
  expect(eyes.visible).toBe(true);
  expect(right.visible).toBe(true);
  a.setDistant!(false);
  expect(left.visible).toBe(true);
  expect(eyes.visible).toBe(false);
  expect(hair.position.y).toBe(FACE_OFFSET_Y);
  a.setDistant!(true);
  expect(hair.position.y).toBe(0);
  a.setDistant!(false);
  expect(hair.position.y).toBe(FACE_OFFSET_Y);
});

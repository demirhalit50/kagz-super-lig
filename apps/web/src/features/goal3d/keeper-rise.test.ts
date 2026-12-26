import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { beforeAll, expect, it } from "vitest";
import { ACTION_LEAD, type ClipAction } from "./clip";
import { fullDive, lastDive, riseProgress, riseTime } from "./keeper-rise";
import { modelRig } from "./players";

let gltf: GLTF;
beforeAll(async () => {
  const bytes = readFileSync(resolve(__dirname, "../../../public/3d/player.glb"));
  const data = new Uint8Array(bytes.length);
  data.set(bytes);
  await MeshoptDecoder.ready;
  gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(data.buffer, "");
});

const dive = (side: 1 | -1, over: Partial<ClipAction> = {}): ClipAction =>
  ({
    t: 10,
    side: "home",
    slot: 0,
    kind: "dive",
    parry: true,
    reach: { side, lateral: 2.1, height: 1.2 },
    saveOrigin: { x: -51, z: 0 },
    riseBy: 3.6,
    ...over,
  }) as ClipAction;

it("yalnız tam uçuşta yerde kalır, hemen gereken kaleci eski kısa kalkışını yapar", () => {
  expect(fullDive("dive", 1.5, undefined)).toBe(true);
  expect(fullDive("dive", 0.3, undefined)).toBe(false);
  expect(fullDive("concede", 0.5, undefined)).toBe(false);
  expect(riseTime(dive(1), 0.6)).toBeUndefined();
  expect(riseTime(dive(1), 1.8)).toBe(1.8);
  expect(riseTime(dive(1), Infinity)).toBe(3.6);
  expect(riseProgress(0.5, 3.6)).toBe(0);
  expect(riseProgress(3.6, 3.6)).toBe(1);
  const a = dive(1);
  expect(lastDive([a], "home", 11.5)).toBe(a);
  expect(lastDive([a], "away", 11.5)).toBeUndefined();
});

it.each([1, -1] as const)("yerden ışınlanmadan, yüzü sahaya dönük doğrulur (%s)", (side) => {
  const a = dive(side);
  const scene = new THREE.Scene();
  const rig = modelRig(scene, gltf, {
    side: "home",
    slot: 0,
    kit: { primary: "#c00", secondary: "#fff", numberColor: "#fff" },
    actions: [a],
  } as Parameters<typeof modelRig>[2]);
  const bone = (name: string) =>
    rig.group.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
  const hit = a.t + ACTION_LEAD.dive;
  const ball = new THREE.Vector3(-40, 0.11, 0);
  let low = Infinity;
  let prev: { head: THREE.Vector3; hip: THREE.Vector3 } | undefined;
  const dt = 1 / 30;
  for (let t = a.t - 1; t < hit + 5; t += dt) {
    rig.update(-51, 0, t, dt, ball, !prev);
    scene.updateMatrixWorld(true);
    const now = { head: bone("Head"), hip: bone("pelvis") };
    const age = t - hit;
    if (age > 0.9) {
      low = Math.min(low, now.head.y);
      // Baş ve kalça hiçbir karede sıçramaz.
      expect((now.head.y - prev!.head.y) / dt).toBeLessThan(2.2);
      expect(now.hip.distanceTo(prev!.hip) / dt).toBeLessThan(3);
      // Göğüs sahaya bakar: omuz çizgisinin önü +x yönündedir.
      const across = bone("upperarm_l").sub(bone("upperarm_r"));
      const front = across.cross(now.head.clone().sub(now.hip));
      expect(front.normalize().x).toBeGreaterThan(0.2);
    }
    prev = now;
  }
  expect(low).toBeLessThan(0.75);
  expect(prev!.head.y).toBeGreaterThan(1.3);
  // Sonunda kayıttaki yerindedir.
  expect(Math.abs(prev!.hip.z)).toBeLessThan(0.3);
});

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { beforeAll, expect, it } from "vitest";
import { hipWeights, lowerBodyGeometry, type BoneIndex } from "./lower-body";
import { modelRig } from "./players";
import { stanceClip } from "./stance";

const bones: BoneIndex = { pelvis: [0, 0], thigh: [1, 2], calf: [3, 4], foot: [5, 6] };
const kinds = ["legs", "shorts", "trousers"] as const;

let model: GLTF;
beforeAll(async () => {
  const bytes = readFileSync(resolve(__dirname, "../../../public/3d/player.glb"));
  const data = new Uint8Array(bytes.length);
  data.set(bytes);
  await MeshoptDecoder.ready;
  model = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(data.buffer, "");
});

it.each(kinds)("%s: köşeler sonlu, kemik ağırlıkları 1'e tamamlanır, yüzler dışa bakar", (kind) => {
  const g = lowerBodyGeometry(kind, bones);
  const [position, normal, weight] = ["position", "normal", "skinWeight"].map((n) =>
    g.getAttribute(n),
  ) as [THREE.BufferAttribute, THREE.BufferAttribute, THREE.BufferAttribute];
  expect(position.array.every(Number.isFinite)).toBe(true);
  let outward = 0;
  let sides = 0;
  for (let i = 0; i < position.count; i++) {
    let sum = 0;
    for (let k = 0; k < 4; k++) sum += weight.getComponent(i, k);
    expect(sum).toBeCloseTo(1, 5);
    // Dış yandaki köşelerin ışığı dışarıdan alması gerekir (ters örülen yüz içeriden görünür).
    if (Math.abs(position.getX(i)) < 0.17 || position.getY(i) < 0.68) continue;
    sides++;
    if (normal.getX(i) * position.getX(i) > 0) outward++;
  }
  if (sides) expect(outward / sides).toBeGreaterThan(0.95);
});

it("orta dikişte sol ve sağ yarı aynı kemik payını alır: adımda kumaş açılmaz", () => {
  for (const y of [0.82, 0.86, 0.9, 0.95])
    for (const z of [-0.12, -0.03, 0.06]) {
      const [own, other] = hipWeights(0, y, z);
      expect(own).toBeCloseTo(other, 6);
      expect(own + other).toBeLessThanOrEqual(1);
    }
  expect(hipWeights(0.12, 0.64, 0)[0]).toBeCloseTo(1, 3);
});

it("şortun paçası uyluktan her yanda bir iki santim açık durur", () => {
  const radius = (kind: "legs" | "shorts") => {
    const p = lowerBodyGeometry(kind, bones).getAttribute("position");
    const rays: number[] = [];
    for (let i = 0; i < p.count; i++) {
      if (p.getX(i) <= 0 || Math.abs(p.getY(i) - 0.65) > 0.014) continue;
      const [x, z] = [p.getX(i) - 0.119, p.getZ(i) + 0.034];
      const at = Math.round(((Math.atan2(z, x) + Math.PI) / (2 * Math.PI)) * 8) % 8;
      rays[at] = Math.max(rays[at] ?? 0, Math.hypot(x, z));
    }
    return rays;
  };
  const cloth = radius("shorts");
  const gaps = radius("legs").map((r, i) => cloth[i]! - r);
  expect(gaps).toHaveLength(8);
  expect(Math.min(...gaps)).toBeGreaterThan(0.006);
  expect(Math.max(...gaps)).toBeLessThan(0.035);
});

const kit = { primary: "#123456", secondary: "#ffffff" };
function rig() {
  const scene = new THREE.Scene();
  const player = modelRig(scene, model, {
    side: "home",
    slot: 4,
    kit,
    actions: [],
    playerId: "body",
    position: "CM",
  });
  return { player, scene };
}
/** Kramponların en alçak noktası (dişler dahil), sol ve sağ. */
function soles(group: THREE.Object3D) {
  group.updateMatrixWorld(true);
  const p = new THREE.Vector3();
  const low: number[] = [];
  group.traverse((n) => {
    if (n.name !== "Boot" || !(n instanceof THREE.Mesh)) return;
    const v = n.geometry.getAttribute("position");
    let y = Infinity;
    for (let i = 0; i < v.count; i++)
      y = Math.min(y, p.fromBufferAttribute(v, i).applyMatrix4(n.matrixWorld).y);
    low.push(y);
  });
  return low;
}

it("duran oyuncunun iki ayağı da yerde, dizleri düze yakın, elleri kalçasının yanında", () => {
  const { player } = rig();
  const far = new THREE.Vector3(0, 0.1, 40);
  player.update(0, 0, 10, 0, far, true);
  for (let i = 1; i < 60; i++) {
    player.update(0, 0, 10 + i * 0.1, 0.1, far, false);
    for (const y of soles(player.group)) expect(Math.abs(y + 0.013)).toBeLessThan(0.008);
  }
  const at = (name: string) =>
    player.group.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
  for (const end of ["_l", "_r"]) {
    const [hip, knee, ankle] = [at("thigh" + end), at("calf" + end), at("foot" + end)];
    const bend = knee.clone().sub(hip).angleTo(ankle.clone().sub(knee));
    expect(bend).toBeLessThan(0.55);
    const hand = at("hand" + end);
    expect(Math.abs(hand.x - hip.x)).toBeLessThan(0.17);
    expect(hand.y).toBeLessThan(hip.y + 0.06);
  }
});

it("koşarken basan krampon çime gömülmez, havada da kalmaz", () => {
  const { player } = rig();
  const ball = new THREE.Vector3(0, 0.1, 200);
  player.update(0, 0, 10, 0, ball, true);
  const lows: number[] = [];
  for (let i = 1; i < 120; i++) {
    player.update(0, i * 0.05 * 5.5, 10 + i * 0.05, 0.05, ball, false);
    if (i > 40) lows.push(Math.min(...soles(player.group)));
  }
  expect(Math.min(...lows)).toBeGreaterThan(-0.03);
  // İki uçuş evresi arasında bir ayak yerdedir: dişler santimin altında bir payla çime basar.
  expect(lows.filter((y) => y < 0.01).length / lows.length).toBeGreaterThan(0.35);
});

it("kıyafet değişince şort ve bacak yerine pantolon görünür", () => {
  const { player } = rig();
  const seen = () => {
    const names: string[] = [];
    player.group.traverse((n) => {
      if (n.visible && kinds.some((k) => k === n.name)) names.push(n.name);
    });
    return names.sort();
  };
  expect(seen()).toEqual(["legs", "shorts"]);
  player.setWear?.("track");
  expect(seen()).toEqual(["trousers"]);
  player.setWear?.(undefined);
  expect(seen()).toEqual(["legs", "shorts"]);
});

it("ayakta duruş klibi modelden kurulur, başı ve sonu aynıdır", () => {
  for (const stance of ["left", "right", "alert"] as const) {
    const clip = stanceClip(model, stance)!;
    expect(clip).toBe(stanceClip(model, stance));
    for (const track of clip.tracks) {
      const n = track.getValueSize();
      const [first, end] = [track.values.slice(0, n), track.values.slice(-n)];
      first.forEach((v, i) => expect(v).toBeCloseTo(end[i]!, 5));
    }
  }
});

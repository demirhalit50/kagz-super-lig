import * as THREE from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";

/**
 * Ayakta duruş (Burak, 2026-12-23). Paketin bekleme klibi dövüş duruşu: ayaklar açık, dizler
 * kırık, kollar gövdeden uzak. Burada modelin bağlanma pozundan televizyondaki futbolcunun
 * duruşu kurulur: ayaklar kalça genişliğinde, ağırlık bir bacakta, dizler düze yakın, kollar
 * yanda. Ayaklar her karede aynı noktaya basar, ağırlık ikisi arasında yavaşça gezinir.
 *
 * `left` / `right`: ağırlığın olduğu bacak. `alert`: top yakındayken dizler yumuşak, kollar hazır.
 */
export type Stance = "left" | "right" | "alert";

interface Shape {
  /** Bileklerin yana, ileri ve dışa dönük yeri (m, m, rad); sol sağ. */
  feet: readonly [readonly [number, number, number], readonly [number, number, number]];
  /** Leğenin kayması, inişi ve yana yatması. */
  shift: number;
  drop: number;
  roll: number;
  lean: number;
  /** Üst kolun dışa ve öne açıklığı, ön kolun içe ve öne kıvrılması. */
  arm: readonly [number, number];
  fore: readonly [number, number];
}

const RELAXED: Shape = {
  feet: [
    [0.006, -0.012, 0.1],
    [0.034, 0.05, 0.24],
  ],
  shift: 0.02,
  drop: 0.004,
  roll: 0.045,
  lean: 0.01,
  arm: [0.17, -0.03],
  fore: [0.02, 0.2],
};
const ALERT: Shape = {
  feet: [
    [0.052, 0.05, 0.14],
    [0.052, -0.05, 0.2],
  ],
  shift: 0,
  drop: 0.045,
  roll: 0,
  lean: 0.13,
  arm: [0.3, 0.02],
  fore: [-0.1, 0.75],
};

/** Ağırlık aktarımının süresi (sn). */
const SECONDS = 6;
const KEYS = 8;

const clips = new WeakMap<GLTF, Map<Stance, THREE.AnimationClip | null>>();
export function stanceClip(gltf: GLTF, stance: Stance): THREE.AnimationClip | null {
  let known = clips.get(gltf);
  if (!known) clips.set(gltf, (known = new Map()));
  if (!known.has(stance)) known.set(stance, build(gltf, stance));
  return known.get(stance)!;
}

function build(gltf: GLTF, stance: Stance): THREE.AnimationClip | null {
  const root = cloneSkinned(gltf.scene);
  root.updateMatrixWorld(true);
  const bone = (name: string) => root.getObjectByName(name);
  const pelvis = bone("pelvis");
  if (!pelvis?.parent || !bone("foot_l") || !bone("hand_l")) return null;
  const shape = stance === "alert" ? ALERT : RELAXED;
  // Ağırlık sağdaysa duruş aynalanır.
  const mirror = stance === "right" ? -1 : 1;

  const touched = new Set<THREE.Object3D>([pelvis]);
  const rest = new Map<THREE.Object3D, THREE.Quaternion>();
  root.traverse((n) => rest.set(n, n.quaternion.clone()));
  const at = (n: THREE.Object3D) => n.getWorldPosition(new THREE.Vector3());
  const facing = (n: THREE.Object3D) => n.getWorldQuaternion(new THREE.Quaternion());
  const pelvisAt = at(pelvis);
  const euler = (x: number, y: number, z: number) =>
    new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, "YXZ"));

  /** Kemiği dünya ekseninde çevirir. */
  function spin(n: THREE.Object3D, by: THREE.Quaternion) {
    const parent = facing(n.parent!);
    n.quaternion.premultiply(parent.clone().invert().multiply(by).multiply(parent));
    n.updateMatrixWorld(true);
    touched.add(n);
  }
  /** Kemiği, çocuğu dünyada `to` yönünde kalacak kadar çevirir. */
  function point(n: THREE.Object3D, child: THREE.Object3D, to: THREE.Vector3) {
    const from = at(child).sub(at(n)).normalize();
    spin(n, new THREE.Quaternion().setFromUnitVectors(from, to.clone().normalize()));
  }

  const legs = (["_l", "_r"] as const).map((end, i) => {
    const [thigh, calf, foot] = [bone("thigh" + end)!, bone("calf" + end)!, bone("foot" + end)!];
    const side = i === 0 ? 1 : -1;
    const [out, ahead, turn] = shape.feet[mirror === 1 ? i : 1 - i]!;
    const home = at(foot);
    return {
      thigh,
      calf,
      foot,
      a: at(calf).distanceTo(at(thigh)),
      b: home.distanceTo(at(calf)),
      sole: euler(0, side * turn, 0).multiply(facing(foot)),
      goal: home.add(new THREE.Vector3(side * out, 0, ahead)),
      knee: new THREE.Vector3(side * (turn * 0.8 + 0.05), 0, 1),
    };
  });
  function plant(leg: (typeof legs)[number]) {
    const hip = at(leg.thigh);
    const way = leg.goal.clone().sub(hip);
    const d = Math.min(way.length(), leg.a + leg.b - 0.0004);
    way.normalize();
    const along = (leg.a ** 2 - leg.b ** 2 + d * d) / (2 * d);
    const pole = leg.knee.clone().addScaledVector(way, -leg.knee.dot(way)).normalize();
    const knee = way
      .clone()
      .multiplyScalar(along)
      .addScaledVector(pole, Math.sqrt(Math.max(0, leg.a ** 2 - along ** 2)));
    point(leg.thigh, leg.calf, knee);
    point(leg.calf, leg.foot, leg.goal.clone().sub(at(leg.calf)));
    leg.foot.quaternion.copy(facing(leg.foot.parent!).invert().multiply(leg.sole));
    leg.foot.updateMatrixWorld(true);
    touched.add(leg.foot);
  }

  const times: number[] = [];
  const turns = new Map<THREE.Object3D, number[]>();
  const places: number[] = [];
  for (let k = 0; k <= KEYS; k++) {
    for (const [n, q] of rest) n.quaternion.copy(q);
    const phase = (k / KEYS) * Math.PI * 2;
    const sway = Math.sin(phase);
    const x = mirror * shape.shift + 0.006 * sway;
    const target = pelvisAt
      .clone()
      .add(new THREE.Vector3(x, -shape.drop - 0.0015 * (1 + sway), 0.004 * Math.cos(phase)));
    pelvis.position.copy(pelvis.parent.worldToLocal(target));
    pelvis.updateMatrixWorld(true);
    // Ağırlığın olmadığı kalça iner; omuzlar yerinde kalsın diye bel karşı yana yatar.
    const roll = mirror * (shape.roll + 0.008 * sway);
    spin(pelvis, euler(0, 0, roll));
    for (const [name, share] of [
      ["spine_01", 0.6],
      ["spine_02", 0.45],
    ] as const) {
      const n = bone(name);
      if (n) spin(n, euler(shape.lean * 0.5, 0, -roll * share));
    }
    const neck = bone("neck_01");
    if (neck) spin(neck, euler(-shape.lean * 0.85, 0, 0));
    for (const [i, end] of (["_l", "_r"] as const).entries()) {
      const side = i === 0 ? 1 : -1;
      const [upper, lower, hand] = [
        bone("upperarm" + end)!,
        bone("lowerarm" + end)!,
        bone("hand" + end)!,
      ];
      // Kollar birbirinin aynısı durmaz: ağırlığın olduğu yandaki biraz geride.
      const uneven = side === mirror ? -0.05 : 0.04;
      point(
        upper,
        lower,
        new THREE.Vector3(side * shape.arm[0], -1, shape.arm[1] + uneven + 0.012 * sway),
      );
      point(
        lower,
        hand,
        new THREE.Vector3(side * shape.fore[0], -1, shape.fore[1] + uneven - 0.01 * sway),
      );
      // Parmaklar gevşek: serçeye doğru daha kıvrık.
      for (const [digit, curl] of [
        ["index", 0.28],
        ["middle", 0.36],
        ["ring", 0.42],
        ["pinky", 0.46],
      ] as const)
        for (const [joint, share] of [
          ["_01", 0.75],
          ["_02", 1.25],
          ["_03", 0.8],
        ] as const) {
          const n = bone(digit + joint + end);
          if (!n) continue;
          n.quaternion.multiply(euler(curl * share, 0, 0));
          touched.add(n);
        }
      hand.updateMatrixWorld(true);
    }
    legs.forEach(plant);
    times.push((k / KEYS) * SECONDS);
    places.push(...pelvis.position.toArray());
    for (const n of touched) {
      const list = turns.get(n) ?? [];
      list.push(...n.quaternion.toArray());
      turns.set(n, list);
    }
  }
  return new THREE.AnimationClip("stance-" + stance, SECONDS, [
    new THREE.VectorKeyframeTrack("pelvis.position", times, places),
    ...[...turns].map(
      ([n, values]) => new THREE.QuaternionKeyframeTrack(n.name + ".quaternion", times, values),
    ),
  ]);
}

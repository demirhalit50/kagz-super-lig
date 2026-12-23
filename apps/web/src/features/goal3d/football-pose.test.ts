import { approachPlan, shotSteps } from "./shot-steps";
import { strikePlan } from "./technique";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { beforeAll, expect, it } from "vitest";
import { type ClipAction, ACTION_LEAD } from "./clip";
import { modelRig } from "./players";
import { strideLength } from "./football-pose";

let model: GLTF;
beforeAll(async () => {
  const bytes = readFileSync(resolve(__dirname, "../../../public/3d/player.glb"));
  const data = new Uint8Array(bytes.length);
  data.set(bytes);
  await MeshoptDecoder.ready;
  model = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(data.buffer, "");
});
function pose(kind: ClipAction["kind"], slot = 0) {
  const action: ClipAction = {
    kind,
    t: 0,
    side: "home",
    slot,
    toward: { x: -49, z: 0 },
    reach: { height: 1.2, lateral: 1.9 },
  };
  const rig = modelRig(new THREE.Scene(), model, {
    slot,
    side: "home",
    kit: { primary: "#123456", secondary: "#ffffff" },
    actions: [action],
  });
  const bone = (name: string) =>
    rig.group.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
  const show = (t: number, dt = 0) =>
    rig.update(-50, 0, t, dt, new THREE.Vector3(-49, 1, 0), dt === 0);
  return { action, bone, show, rig };
}
it("aynı ana geri dönünce kaleci güncel hedefe uzanır, inişte yere gömülmez", () => {
  const { action, bone, show } = pose("dive");
  for (const sign of [-1, 1]) {
    action.toward = { x: -49.5, z: sign * 1.9 };
    show(-0.1);
    show(ACTION_LEAD.dive, 0.45);
    const hand = bone(sign === 1 ? "hand_r" : "hand_l");
    expect(hand.z * sign).toBeGreaterThan(1.7);
    expect(Math.abs(hand.y - 1.2)).toBeLessThan(0.25);
    for (let i = 0; i < 31; i++) {
      show(0.35 + i / 30, 1 / 30);
      for (const joint of ["hand_r", "hand_l", "foot_r", "foot_l", "ball_l", "ball_r"])
        expect(bone(joint).y).toBeGreaterThan(0);
    }
    show(1.5);
    expect(Math.abs(bone("Head").z)).toBeLessThan(0.1);
  }
});
it("kaleci göğsüne gelen topu iki eliyle toplar, yakın şutta alanı kapatır", () => {
  const { show, bone, action } = pose("catch");
  show(0.35);
  const span = () => bone("hand_l").distanceTo(bone("hand_r"));
  expect(span()).toBeLessThan(0.4);
  const reach = bone("hand_l").x;
  show(0.7);
  expect(bone("hand_l").x).toBeLessThan(reach);
  action.kind = "keeperBlock";
  show(0.35);
  expect(span()).toBeGreaterThan(1);
});
it.each(["penaltyKick", "kick", "strike"] as const)(
  "%s ayağı vuruştan önce geri alır ve sonra öne savurur",
  (kind) => {
    const { show, bone } = pose(kind, 9);
    const lead = ACTION_LEAD[kind];
    show(lead * 0.5);
    const back = bone("foot_r").x;
    show(lead + 0.09);
    const front = bone("foot_r").x;
    expect(front - back).toBeGreaterThan(0.5);
    show(lead + 0.09);
    expect(bone("foot_r").x).toBeCloseTo(front);
  },
);
it("adım uzunluğu yürüyüşten sprinte kesintisiz artar", () => {
  expect(strideLength(1.5)).toBeCloseTo(2);
  expect(strideLength(3.599)).toBeCloseTo(strideLength(3.601));
  expect(strideLength(6.5)).toBeGreaterThan(4);
});

it("müdahalede doğru krampon öne uzanır ve animasyon sonraki poza taşınmaz", () => {
  const rig = modelRig(new THREE.Scene(), model, {
    side: "home",
    slot: 1,
    kit: { primary: "#0066ee", secondary: "#ffffff" },
    actions: [],
  });
  const toe = (side: string) =>
    rig.group.getObjectByName("ball_" + side)!.getWorldPosition(new THREE.Vector3());
  const ball = new THREE.Vector3(0, 0.12, 0.6);
  rig.update(0, 0, 0, 0, ball, true);
  const idle = toe("l");
  for (const foot of [1, -1]) {
    rig.update(0, 0, 1, 0, ball, true, { kind: "poke", weight: 1, foot, yaw: 0, elapsed: 0 });
    const lead = toe(foot === 1 ? "l" : "r");
    const support = toe(foot === 1 ? "r" : "l");
    expect(lead.z - support.z).toBeGreaterThan(0.25);
    expect(Math.min(lead.y, support.y)).toBeGreaterThan(0);
  }
  rig.update(0, 0, 0, 0, ball, true);
  expect(toe("l").distanceTo(idle)).toBeLessThan(0.001);
});

it("yüksek şutta iki ayağı da yerden kesilir, topa iki elle uzanır ve inişte dizlerini kırar", () => {
  const { action, bone, show } = pose("dive");
  action.reach = { lateral: 0.1, height: 2.09 };
  show(0.1);
  const crouch = bone("Head").y;
  show(0.35);
  expect(bone("hand_l").y).toBeCloseTo(2.09, 1);
  expect(bone("hand_l").distanceTo(bone("hand_r"))).toBeLessThan(0.38);
  expect(Math.min(bone("ball_l").y, bone("ball_r").y)).toBeGreaterThan(0.25);
  const peak = bone("Head").y;
  expect(peak - crouch).toBeGreaterThan(0.4);
  show(0.84);
  expect(bone("ball_l").y).toBeLessThan(0.12);
  expect(bone("Head").y).toBeLessThan(peak - 0.35);
});
it("sol ve sağ ayakla şut birbirinin aynasıdır, voleyi yerden daha yüksekte vurur", () => {
  const { action, bone, show } = pose("strike", 9);
  for (const foot of [1, -1]) {
    action.kick = { foot, height: 0, power: 1 };
    show(ACTION_LEAD.strike);
    const leg = foot === 1 ? "l" : "r";
    const other = foot === 1 ? "r" : "l";
    expect(bone("ball_" + leg).x - bone("ball_" + other).x).toBeGreaterThan(0.3);
  }
  const ground = bone("ball_r").y;
  action.kind = "volley";
  action.kick = { foot: -1, height: 0.85, power: 1 };
  show(ACTION_LEAD.volley);
  expect(bone("ball_r").y).toBeGreaterThan(ground + 0.25);
});
it("koşucu dönüşün içine yatar, duraklatma ve geri sarma gövde açısını biriktirmez", () => {
  const rig = modelRig(new THREE.Scene(), model, {
    side: "home",
    slot: 9,
    kit: { primary: "#123455", secondary: "#ffffff" },
    actions: [],
  });
  const ball = new THREE.Vector3(1, 0, 10);
  const body = rig.group.children[0]!;
  for (const sign of [-1, 1]) {
    rig.update(0, 0, 0, 0, ball, true);
    expect(body.rotation.z).toBe(0);
    for (let i = 1; i <= 15; i++) rig.update(0, i * 0.2, i / 30, 1 / 30, ball, false);
    for (let i = 1; i <= 5; i++) rig.update(sign * i * 0.2, 3, (15 + i) / 30, 1 / 30, ball, false);
    expect(body.rotation.z * sign).toBeLessThan(-0.08);
    const spine = rig.group.getObjectByName("spine_01")!;
    const q = spine.quaternion.clone();
    for (let i = 0; i < 4; i++) rig.update(sign, 3, 20 / 30, 0, ball, false);
    expect(spine.quaternion.angleTo(q)).toBeLessThan(0.001);
  }
});

it("kayışta kalça alçalır, uzanan krampon ve eller çimin üzerinde kalır", () => {
  const rig = modelRig(new THREE.Scene(), model, {
    side: "home",
    slot: 9,
    kit: { primary: "#0000ff", secondary: "#ffffff" },
    actions: [],
  });
  const ball = new THREE.Vector3(0, 0.12, 0.9);
  const bone = (name: string) =>
    rig.group.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
  rig.update(0, 0, 0, 0, ball, true);
  const height = bone("Head").y;
  for (const foot of [-1, 1]) {
    rig.update(0, 0, 1, 0, ball, true, { kind: "slide", foot, elapsed: 0.05, weight: 1, yaw: 0 });
    const lead = bone(foot === 1 ? "ball_l" : "ball_r");
    expect(lead.z).toBeGreaterThan(0.6);
    expect(lead.y).toBeLessThan(0.13);
    expect(height - bone("Head").y).toBeGreaterThan(0.28);
    for (const joint of ["hand_l", "hand_r", "ball_l", "ball_r"])
      expect(bone(joint).y).toBeGreaterThan(0);
    rig.update(0, 0, 0, 0, ball, true);
    expect(bone("Head").y).toBeCloseTo(height);
  }
});
it("top sürüşte adımla yön değiştirir, kondisyon koşu pozunu etkiler", () => {
  const sample = (condition: number) => {
    const rig = modelRig(new THREE.Scene(), model, {
      side: "home",
      slot: 9,
      kit: { primary: "#0000ff", secondary: "#ffffff" },
      actions: [],
    });
    const offsets = [];
    for (let i = 0; i < 43; i++) {
      const z = i * 0.12;
      rig.update(
        0,
        z,
        i / 30,
        1 / 30,
        new THREE.Vector3(0, 0.12, z + 0.6),
        !i,
        { kind: "carry", weight: 1, elapsed: 1, foot: 1, yaw: 0 },
        condition,
      );
      if (i > 10) offsets.push(rig.contact!.point.x);
    }
    return { offsets, spine: rig.group.getObjectByName("spine_01")!.quaternion.clone() };
  };
  const fresh = sample(100);
  expect(Math.min(...fresh.offsets)).toBeLessThan(-0.12);
  expect(Math.max(...fresh.offsets)).toBeGreaterThan(0.12);
  expect(sample(45).spine.angleTo(fresh.spine)).toBeGreaterThan(0.08);
});

it("değişiklikte yeni oyuncunun yüzünü yükler ve tekrarı geri sarınca eski görünümü korur", () => {
  const make = (slot: number, playerId: string) =>
    modelRig(new THREE.Scene(), model, {
      slot,
      playerId,
      side: "home",
      kit: { primary: "#123456", secondary: "#ffffff" },
      actions: [],
    });
  const rig = make(5, "p-1"),
    other = make(9, "p-1");
  const head = rig.group.getObjectByName("Head")!;
  const width = head.scale.x;
  const hair = head.getObjectByName("HairDetail")!;
  expect(hair).toBeDefined();
  rig.setIdentity!("p-1");
  expect(head.getObjectByName("HairDetail")).toBe(hair);
  rig.setIdentity!("p-2");
  expect(head.getObjectByName("HairDetail")).toBeUndefined();
  expect(head.scale.x).not.toBe(width);
  expect(other.group.getObjectByName("Head")!.scale.x).toBe(width);
  expect(other.group.getObjectByName("HairDetail")).toBeDefined();
  rig.setIdentity!("p-1");
  rig.update(0, 0, 1, 0, new THREE.Vector3(0, 1, 10), true);
  expect(head.scale.x).toBeCloseTo(width, 6);
  expect(head.children.filter((o) => o.name === "HairDetail")).toHaveLength(1);
  expect(model.scene.getObjectByName("HairDetail")).toBeUndefined();
});

it("saçın uzak planı ve oyuncu değişikliği diğer modelleri etkilemez", () => {
  const build = (playerId: string) =>
    modelRig(new THREE.Scene(), model, {
      slot: 4,
      side: "away",
      playerId,
      kit: { primary: "#012345", secondary: "#fff" },
      actions: [],
    });
  const rig = build("p-4"),
    other = build("p-4");
  const hair = (r: typeof rig) => (r.group.getObjectByName("HairDetail") as THREE.Mesh).geometry;
  const first = hair(rig);
  const skull = () => rig.group.getObjectByName("Head")!;
  const headY = skull().scale.y;
  expect(first.getAttribute("position").array).toEqual(hair(other).getAttribute("position").array);
  rig.setDistant!(true);
  expect(first.drawRange.count).toBeGreaterThan(0);
  expect(first.drawRange.count).toBeLessThan(first.index!.count);
  expect(hair(other).drawRange.count).toBe(Infinity);
  rig.setDistant!(false);
  expect(first.drawRange.count).toBe(Infinity);
  rig.setIdentity!("p-2");
  expect(skull().scale.y).not.toBe(headY);
  rig.setIdentity!("p-4");
  expect(skull().scale.y).toBe(headY);
  expect(hair(rig).getAttribute("position").array).toEqual(first.getAttribute("position").array);
});

it("adım düzeltmesi kökü sürüklemez, duraklamada sabit kalır ve sarınca temizlenir", () => {
  const rig = modelRig(new THREE.Scene(), model, {
    slot: 8,
    side: "home",
    kit: { primary: "#222222", secondary: "#ffffff" },
    actions: [],
  });
  const body = rig.group.children[0]!;
  const ball = new THREE.Vector3(1, 0.15, 9);
  let maxShift = 0;
  for (let i = 0; i <= 40; i++) {
    const z = i * 0.12;
    rig.update(0, z, i / 30, 1 / 30, ball, i === 0);
    expect(rig.group.position.z).toBe(z);
    maxShift = Math.max(maxShift, Math.hypot(body.position.x, body.position.z));
    const before = body.position.clone();
    rig.update(0, z, i / 30, 0, ball, false);
    expect(body.position.distanceTo(before)).toBeLessThan(0.0001);
  }
  expect(maxShift).toBeGreaterThan(0.001);
  expect(maxShift).toBeLessThanOrEqual(0.09001);
  rig.update(0, 0, 0, 0, ball, true);
  expect(body.position.length()).toBe(0);
});

it("kaleci yüksek tutuşta sıçrar ve topu toplarken teması korur, çelince bırakır", () => {
  const action: ClipAction = {
    kind: "catch",
    t: 0,
    side: "home",
    slot: 0,
    reach: { lateral: 0.1, height: 1.92 },
  };
  const rig = modelRig(new THREE.Scene(), model, {
    slot: 0,
    side: "home",
    kit: { primary: "#224488", secondary: "#ffffff" },
    actions: [action],
  });
  const ball = new THREE.Vector3(-48, 1.92, 0);
  const sample = (t: number) => rig.update(-49, 0, t, 0, ball, true);
  sample(0.35);
  const toe = rig.group.getObjectByName("ball_l")!;
  expect(toe.getWorldPosition(new THREE.Vector3()).y).toBeGreaterThan(0.25);
  sample(0.64);
  expect(rig.contact?.weight).toBeCloseTo(1);
  expect(rig.contact?.held).toBe(true);
  action.parry = true;
  sample(0.64);
  expect(rig.contact?.weight).toBe(0);
  expect(rig.contact?.held).toBe(false);
});

it("savunmacı kısa geri adımda sırtını topa dönmez, hızlanınca koşuya geçer", () => {
  const rig = modelRig(new THREE.Scene(), model, {
    slot: 2,
    side: "home",
    kit: { primary: "#bb1111", secondary: "#ffffff" },
    actions: [],
  });
  const ball = new THREE.Vector3(0, 0.1, 6);
  const step = (i: number, z: number) =>
    rig.update(0, z, i / 30, i ? 1 / 30 : 0, ball, !i, undefined, 100, true);
  for (let i = 0; i <= 45; i++) {
    step(i, (-2.4 * i) / 30);
    if (i > 12) {
      expect(Math.cos(rig.group.rotation.y)).toBeGreaterThan(0.95);
      for (const name of ["ball_l", "ball_r"]) {
        const toe = rig.group.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
        expect(toe.y).toBeGreaterThan(-0.01);
        expect(toe.y).toBeLessThan(0.5);
      }
    }
  }
  for (let i = 46; i <= 106; i++) step(i, -3.6 - (6.5 * (i - 45)) / 30);
  expect(Math.cos(rig.group.rotation.y)).toBeLessThan(-0.9);
});

it.each([-1, 1])("çelmede top parmak ucuna değer, tutuşa dönüşmez (%s)", (sign) => {
  const { action, bone, show, rig } = pose("dive");
  action.reach = { lateral: 2.1, height: 1.18, side: sign };
  action.fingertip = true;
  action.parry = true;
  show(ACTION_LEAD.dive);
  const side = sign === 1 ? "l" : "r";
  const point = rig.contact!.point;
  expect(rig.contact!.held).toBe(false);
  expect(rig.contact!.weight).toBeCloseTo(1);
  expect(point.distanceTo(bone("middle_04_leaf_" + side))).toBeCloseTo(0.09);
  expect(point.distanceTo(bone("hand_" + side))).toBeGreaterThan(0.18);
  expect(Math.abs(point.z + sign * 2.1)).toBeLessThan(0.5);
  expect(Math.abs(point.y - 1.18)).toBeLessThan(0.43);
  show(ACTION_LEAD.dive + 0.062);
  expect(rig.contact!.weight).toBe(0);
});
it("kaleci yakın şutta açı kapatırken iki ayağını dengeler, tepkiye geçişte sıçramaz", () => {
  const { action, show, bone } = pose("catch");
  action.closeDown = { release: -0.22, step: 0.52 };
  show(-1);
  const x = bone("pelvis").x;
  show(-0.22);
  expect(bone("pelvis").x - x).toBeGreaterThan(0.38);
  const head = bone("Head");
  const span = bone("ball_r").distanceTo(bone("ball_l"));
  expect(span).toBeGreaterThan(0.45);
  show(0);
  expect(head.distanceTo(bone("Head"))).toBeLessThan(0.06);
  show(-1);
  expect(bone("pelvis").x).toBeCloseTo(x);
});
it("sert şutta destek ayağı basılı kalır ve vuruş bacağı daha ileri uzanır", () => {
  const { action, show, bone } = pose("strike", 9);
  const strike = (power: number) => {
    action.kick = { foot: 1, power, height: 0 };
    show(ACTION_LEAD.strike + 0.12);
    expect(bone("ball_r").y).toBeLessThan(0.16);
    return bone("ball_l").y;
  };
  expect(strike(1)).toBeGreaterThan(strike(0.55) + 0.11);
});
it("depar ve fren adımlarında kemik açıları duraklatıldığında birikmez", () => {
  const { rig, bone } = pose("strike", 9);
  const ball = new THREE.Vector3(0, 0.11, 15);
  let z = 0;
  for (let i = 0; i < 48; i++) {
    z += Math.min(7, i * 0.5, (48 - i) * 0.35) / 30;
    rig.update(0, z, 3 + i / 30, 1 / 30, ball, i === 0);
    const foot = bone("foot_r");
    rig.update(0, z, 3 + i / 30, 0, ball, false);
    expect(bone("foot_r").distanceTo(foot)).toBeLessThan(0.005);
    expect(Math.min(bone("ball_l").y, bone("ball_r").y)).toBeGreaterThan(-0.02);
  }
});

it.each([1.2, 3.6, 7.2])("top %s m/s koşuda iki krampona da yaklaşır ve geriye kaçmaz", (speed) => {
  const { rig, bone } = pose("strike", 6);
  let previous = 0;
  const nearest = [Infinity, Infinity];
  for (let i = 0; i <= 180; i++) {
    const t = i / 60,
      z = speed * t;
    rig.update(0, z, t + 2, 1 / 60, new THREE.Vector3(0, 0.11, z + 0.6), !i, {
      kind: "carry",
      weight: 1,
      foot: 1,
      yaw: 0,
      elapsed: t,
    });
    const { point, weight } = rig.contact!;
    if (i > 50) {
      expect(weight).toBe(1);
      expect(point.z).toBeGreaterThan(previous);
      expect(point.z - previous).toBeLessThan((speed * 2 + 0.8) / 60);
      for (const [j, end] of ["l", "r"].entries())
        nearest[j] = Math.min(nearest[j]!, bone("ball_" + end).distanceTo(point));
    }
    previous = point.z;
  }
  expect(Math.max(...nearest)).toBeLessThan(0.24);
});
it("kalecinin destek ayağı yüklenirken yerden kopmaz, kalça havada yerçekimiyle alçalır", () => {
  const { action, bone, show } = pose("dive");
  action.reach = { height: 1.18, lateral: 2.14, side: -1 };
  action.fingertip = true;
  show(0.099);
  const loaded = bone("pelvis").y;
  show(0.101);
  expect(Math.abs(bone("pelvis").y - loaded)).toBeLessThan(0.02);
  expect(Math.min(bone("ball_l").y, bone("ball_r").y)).toBeLessThan(0.04);
  const hip = (t: number) => {
    show(t);
    return bone("pelvis").y;
  };
  expect((hip(0.45) - 2 * hip(0.4) + hip(0.35)) / 0.05 ** 2).toBeCloseTo(-9.81, 1);
  expect(hip(0.78)).toBeLessThan(0.4);
  expect(hip(0.96)).toBeLessThan(0.49);
});
it("alçak tutuşta bir diz yere iner ve iki el de topun yüksekliğine ulaşır", () => {
  const { action, bone, show } = pose("catch");
  for (const height of [0.18, 0.48, 0.77, 1.18, 1.55, 2.1]) {
    action.reach = { lateral: 0.06, height };
    show(ACTION_LEAD.catch);
    for (const side of ["l", "r"])
      expect(Math.abs(bone("hand_" + side).y - height)).toBeLessThan(0.1);
    if (height === 0.18) expect(Math.min(bone("calf_l").y, bone("calf_r").y)).toBeLessThan(0.17);
  }
});

it.each([30, 60])(
  "%i kare/sn top sürüşünde basan krampon sabitlenir, diz bükülür ve ayak kalkar",
  (fps) => {
    const { rig, bone } = pose("strike", 6);
    const steps: THREE.Vector3[] = [];
    const showStep = (i: number, dt = 1 / fps) => {
      const t = i / fps,
        z = 4.5 * t;
      rig.update(0, z, 2 + t, dt, new THREE.Vector3(0, 0.11, z + 0.6), !i, {
        kind: "carry",
        foot: 1,
        elapsed: t,
        weight: 1,
        yaw: 0,
      });
    };
    for (let i = 0; i <= 2.6 * fps; i++) {
      showStep(i);
      const toe = bone("ball_l");
      if (i > fps) steps.push(toe);
    }
    // Bir basış içinde 100 ms boyunca aynı noktada kalmalı.
    const n = Math.round(fps * 0.1);
    const grip = steps.some(
      (p, i) =>
        i + n < steps.length &&
        p.y < 0.07 &&
        steps.slice(i, i + n + 1).every((q) => q.distanceTo(p) < 0.085 && q.y < 0.085),
    );
    expect(grip).toBe(true);
    expect(Math.max(...steps.map((p) => p.y))).toBeGreaterThan(0.24);
    const paused = bone("foot_l");
    showStep(2.6 * fps, 0);
    expect(paused.distanceTo(bone("foot_l"))).toBeLessThan(0.001);
  },
);
it.each([-1, 1])("yan düşüşte önkol yükü alır ve baş çime girmez (%s)", (side) => {
  const { action, bone, show } = pose("dive");
  action.reach = { height: 1.18, lateral: 2.14, side };
  action.fingertip = true;
  let elbow = 1;
  for (let i = 32; i < 62; i++) {
    show(i / 60);
    const y = bone(side === 1 ? "lowerarm_l" : "lowerarm_r").y;
    elbow = Math.min(elbow, y);
    expect(y).toBeGreaterThan(0.06);
    expect(bone("Head").y).toBeGreaterThan(0.13);
  }
  expect(elbow).toBeLessThan(0.11);
  show(1.31);
  expect(bone("Head").y).toBeGreaterThan(1.35);
});

it("ikinci hamlede ilk inişi kesmeden diğer eldiveni topa uzatır", () => {
  const first: ClipAction = {
    kind: "dive",
    side: "home",
    slot: 0,
    t: 0,
    parry: true,
    reboundShot: 4,
    reach: { side: -1, height: 1.18, lateral: 0.9 },
  };
  const second: ClipAction = {
    kind: "dive",
    side: "home",
    slot: 0,
    t: 1,
    reactAt: 1,
    shotSeq: 4,
    followUp: true,
    reach: { side: 1, height: 1.18, lateral: 1.4 },
  };
  const rig = modelRig(new THREE.Scene(), model, {
    slot: 0,
    side: "home",
    kit: { primary: "#123456", secondary: "#ffffff" },
    actions: [first, second],
  });
  const show = (t: number) => rig.update(-49, 0, t, 0, new THREE.Vector3(-48, 1, 0), true);
  const hip = () => rig.pelvis!.getWorldPosition(new THREE.Vector3());
  show(0.35);
  expect(rig.contact!.point.z).toBeGreaterThan(0.5);
  show(0.999);
  const before = hip();
  show(1.001);
  expect(hip().distanceTo(before)).toBeLessThan(0.04);
  show(1.35);
  expect(rig.contact!.point.z).toBeLessThan(-1);
  const target = rig.contact!.point.clone();
  show(1.14);
  show(1.35);
  expect(target.distanceTo(rig.contact!.point)).toBeLessThan(0.001);
});
it("sert şutta eldivenler ikinci kavrama için aşağı iner", () => {
  const { action, show, rig } = pose("dive");
  action.reach = { lateral: 0, height: 1.1 };
  action.regrip = true;
  show(0.35);
  const first = rig.contact!.point.y;
  show(0.54);
  expect(rig.contact!.point.y).toBeLessThan(first - 0.22);
  expect(rig.contact!.held).toBe(true);
});

it.each([30, 60])(
  "%i kare/sn depar sırasında iki kramponla kısa temaslar ve serbest yuvarlanma",
  (fps) => {
    const { rig, bone } = pose("strike", 6);
    let last = 1,
      count = 0,
      near = 0,
      free = 0;
    for (let i = 0; i <= fps * 4; i++) {
      const t = i / fps,
        z = t * 7.2;
      rig.update(0, z, t + 2, 1 / fps, new THREE.Vector3(0, 0.11, z + 0.6), !i, {
        kind: "carry",
        foot: 1,
        weight: 1,
        yaw: 0,
        elapsed: t,
      });
      if (i <= fps) continue;
      const ball = rig.contact!.point;
      const d = Math.min(bone("ball_l").distanceTo(ball), bone("ball_r").distanceTo(ball));
      if (d < 0.24 && last >= 0.24) count++;
      if (d < 0.24) near++;
      if (ball.z - z > 1) free++;
      expect(d).toBeGreaterThan(0.105);
      last = d;
    }
    expect(count).toBeGreaterThanOrEqual(8);
    expect(near).toBeLessThan(fps);
    expect(free).toBeGreaterThan(fps * 0.25);
  },
);

it("fren için son adımda kalça alçalır, beklerken eski yük sıfırlanır", () => {
  const sample = (brake: number) => {
    const { rig, bone } = pose("strike", 6);
    for (let i = 0; i <= 60; i++) {
      rig.update(
        0,
        i / 10,
        2 + i / 60,
        1 / 60,
        new THREE.Vector3(0, 0.11, 10),
        i === 0,
        undefined,
        100,
        false,
        0,
        i >= 50 ? brake : 0,
      );
    }
    const low = bone("pelvis").y;
    const q = bone("foot_l");
    rig.update(0, 6, 3, 0, new THREE.Vector3(0, 0.11, 10), false);
    expect(bone("foot_l").distanceTo(q)).toBeLessThan(0.002);
    rig.update(0, 6, 3, 0, new THREE.Vector3(0, 0.11, 10), true);
    return { low, reset: bone("pelvis").y };
  };
  const stop = sample(1),
    running = sample(0);
  expect(stop.low).toBeLessThan(running.low - 0.035);
  expect(stop.reset).toBeCloseTo(running.reset, 4);
});

it.each([1, -1])(
  "kaleci önkolu yerdeyken yeni konuma sürüklenmez, iki ayakla dengelenir (%i)",
  (side) => {
    const { rig, bone, action } = pose("dive");
    action.reach = { side, lateral: 2.14, height: 1.18 };
    action.parry = true;
    action.saveOrigin = { x: -50, z: 0 };
    const show = (t: number) => rig.update(-51, -side, t, 0, new THREE.Vector3(-47, 1, 0), true);
    show(0.71);
    expect(rig.group.position.x).toBeCloseTo(-50);
    expect(rig.group.position.z).toBeCloseTo(0);
    show(1.12);
    expect(bone("pelvis").y).toBeLessThan(0.64);
    const heights = [];
    for (let i = 0; i <= 20; i++) {
      show(1.43 + i * 0.022);
      heights.push(bone("ball_l").y - bone("ball_r").y);
    }
    expect(Math.min(...heights)).toBeLessThan(-0.035);
    expect(Math.max(...heights)).toBeGreaterThan(0.035);
    show(2.1);
    expect(rig.group.position.x).toBe(-51);
    expect(rig.group.position.z).toBe(-side);
  },
);

it.each([-1, 1])(
  "şutta %i ayağı gerilir, destek ayağı sabit kalır, krampon topla buluşur",
  (foot) => {
    const { rig, action, bone } = pose("strike", 9);
    action.target = { time: 2, height: 1 };
    action.stance = { x: 0, z: 0, yaw: 0, approach: 0 };
    action.kick = { foot, power: 1, height: 0 };
    const kick = foot === 1 ? "ball_l" : "ball_r",
      base = foot === 1 ? "ball_r" : "ball_l";
    const at = (p: number) => {
      rig.update(0, -0.6 + p * 1.8, ACTION_LEAD.strike + p, 0, new THREE.Vector3(0, 0.11, 0), true);
      return bone(kick);
    };
    const heel = at(-0.19);
    const plant = bone(base);
    expect(heel.y).toBeGreaterThan(0.78);
    expect(heel.z).toBeLessThan(-0.8);
    const contact = at(0);
    expect(bone(base).distanceTo(plant)).toBeLessThan(0.022);
    expect(Math.abs(contact.x)).toBeLessThan(0.065);
    expect(contact.z).toBeCloseTo(-0.16, 1);
    expect(contact.y).toBeCloseTo(0.1, 1);
    expect(at(0.09).z).toBeGreaterThan(0.35);
    expect(bone(base).distanceTo(plant)).toBeLessThan(0.022);
    expect(at(0).distanceTo(contact)).toBeLessThan(0.002);
  },
);

it.each(["strike", "kick", "first", "open", "return"] as const)(
  "%s için vuruşu parmak kemiğinden değil, görünen krampon yüzeyinden ölçer",
  (mode) => {
    const pass = mode === "strike" || mode === "kick" ? undefined : mode;
    const kind = mode === "strike" ? "strike" : "kick";
    for (const foot of [-1, 1]) {
      const { rig, action } = pose(kind, 9);
      if (kind === "strike") action.target = { time: 2, height: 1 };
      action.stance = { x: 0, z: 0, yaw: 0, approach: 0 };
      action.kick = { foot, power: 0.89, height: 0, pass };
      const shoe = rig.group
        .getObjectByName(foot === 1 ? "foot_l" : "foot_r")!
        .getObjectByName("Boot") as THREE.Mesh;
      const vertices = shoe.geometry.getAttribute("position");
      const point = new THREE.Vector3();
      const ball = new THREE.Vector3(0, 0.11, 0);
      const distance = (phase: number) => {
        rig.update(0, -0.57, ACTION_LEAD[kind] + phase, 0, ball, true);
        shoe.updateWorldMatrix(true, false);
        let nearest = Infinity;
        for (let i = 0; i < vertices.count; i++) {
          point.fromBufferAttribute(vertices, i).applyMatrix4(shoe.matrixWorld);
          nearest = Math.min(nearest, ball.distanceTo(point));
        }
        return nearest - 0.11;
      };
      expect(distance(-0.08)).toBeGreaterThan(0.15);
      expect(Math.abs(distance(0))).toBeLessThan(0.01);
      expect(Math.abs(distance(0.012))).toBeLessThan(0.015);
      expect(Math.abs(distance(0))).toBeLessThan(0.01);
    }
  },
);

it("duran topa çapraz koşar, bitirişte hemen kayıtlı savunma konumuna sıçramaz", () => {
  const { rig, action, bone } = pose("kickLong", 9);
  action.kick = { foot: 1, power: 1, height: 0 };
  action.target = { time: 3, height: 1 };
  action.stance = { x: 0, z: 0, yaw: 0, approach: 0 };
  action.t = 2 - ACTION_LEAD.kickLong;
  action.preparation = {
    runUp: true,
    start: 1.34,
    ready: 1.825,
    release: 2,
    fromX: 0,
    fromZ: 0,
    x: 0,
    z: 0,
  };
  const at = (phase: number) => {
    rig.update(
      phase > 0 ? 2 : 0,
      phase > 0 ? -2 : 0,
      2 + phase,
      0,
      new THREE.Vector3(0, 0.11, 0),
      true,
    );
    return bone("pelvis");
  };
  const start = at(-1.4);
  expect(start.z).toBeLessThan(-2);
  expect(start.x).toBeLessThan(-0.5);
  const hit = at(0),
    after = at(0.35);
  expect(after.z).toBeGreaterThan(hit.z);
  expect(hit.distanceTo(after)).toBeLessThan(0.65);
  expect(at(1.4).x).toBeCloseTo(2, 0);
});

it.each(["instep", "placed", "outside", "low", "knuckle", "curl", "chip", "tap", "toe"] as const)(
  "%s için iki ayakta da taban, diz, krampon açısı ve küre teması tutarlıdır",
  (kind) => {
    for (const foot of [-1, 1]) {
      const { rig, action, bone } = pose("strike", 9);
      const power = kind === "placed" ? 0.84 : 1;
      action.target = { time: 1.6, height: kind === "low" ? 0.28 : 1 };
      const yaw = foot * 1.63;
      action.stance = { x: 0, z: 0, yaw, approach: 0.3 };
      action.kick = { foot, power, height: 0 };
      const plan = strikePlan({
        foot,
        power,
        position: "LW",
        distance: ["outside", "placed", "toe", "chip"].includes(kind)
          ? 12
          : kind === "tap"
            ? 6
            : 26,
        range: kind === "tap" ? 5 : undefined,
        seed: kind === "toe" ? 0.9 : kind === "curl" ? 0.8 : 0,
        duration: kind === "chip" ? 1 : undefined,
        keeper: kind === "chip" ? { gap: 6, off: 5, side: 0 } : undefined,
        height: action.target.height,
        freeKick: kind === "knuckle" || kind === "curl",
        penalty: false,
        speed: kind === "toe" ? 6.5 : 2,
        lateral: 1,
        angle: 0.04,
        offset: kind === "outside" ? 0.45 : 0,
        nearest: kind === "outside" ? 1.4 : kind === "toe" ? 0.8 : 3,
      });
      expect(plan.kind).toBe(kind);
      action.technique = plan;
      const hit = foot === 1 ? "l" : "r",
        base = foot === 1 ? "r" : "l";
      const ball = new THREE.Vector3(0, 0.11, 0);
      const shoe = rig.group.getObjectByName("foot_" + hit)!.getObjectByName("Boot") as THREE.Mesh;
      const vertices = shoe.geometry.getAttribute("position");
      const v = new THREE.Vector3();
      function at(phase: number) {
        rig.update(0, -0.45, ACTION_LEAD.strike + phase, 0, ball, true);
        shoe.updateWorldMatrix(true, false);
        let floor = Infinity,
          gap = Infinity;
        for (let i = 0; i < vertices.count; i++) {
          v.fromBufferAttribute(vertices, i).applyMatrix4(shoe.matrixWorld);
          floor = Math.min(floor, v.y);
          gap = Math.min(gap, v.distanceTo(ball) - 0.11);
        }
        return { gap, floor };
      }
      function kneeAngle(end: string) {
        const knee = bone("calf_" + end);
        return (
          (bone("thigh_" + end)
            .sub(knee)
            .angleTo(bone("foot_" + end).sub(knee)) *
            180) /
          Math.PI
        );
      }
      at(-0.18);
      const heel = bone("foot_" + base),
        bent = kneeAngle(hit);
      const shoulders = bone("upperarm_l").sub(bone("upperarm_r"));
      // Topuk destek bacağının arkasına kaymasın, yükü alan diz kilitlenmesin.
      const width = bone("foot_" + hit).sub(heel);
      expect(foot * (width.x * Math.cos(yaw) - width.z * Math.sin(yaw))).toBeGreaterThan(0.34);
      expect(kneeAngle(base)).toBeGreaterThan(122);
      expect(kneeAngle(base)).toBeLessThan(160);
      expect(bone("hand_" + base).distanceTo(bone("upperarm_" + base))).toBeGreaterThan(0.48);
      expect(at(-0.065).gap).toBeGreaterThan(0.15);
      for (const t of [-0.012, 0, 0.012]) {
        const { gap, floor } = at(t);
        expect(Math.abs(gap)).toBeLessThan(0.01);
        expect(floor).toBeGreaterThan(-0.003);
        expect(bone("foot_" + base).distanceTo(heel)).toBeLessThan(0.018);
      }
      at(0);
      const direction = bone("ball_" + hit).sub(bone("foot_" + hit));
      const opening =
        foot *
        Math.atan2(
          direction.x * Math.cos(yaw) - direction.z * Math.sin(yaw),
          direction.x * Math.sin(yaw) + direction.z * Math.cos(yaw),
        );
      expect(opening).toBeCloseTo(plan.opening, 1);
      expect(kneeAngle(hit)).toBeGreaterThan(117);
      expect(kneeAngle(hit)).toBeGreaterThan(bent + 20);
      expect(kneeAngle(base)).toBeGreaterThan(135);
      expect(kneeAngle(base)).toBeLessThan(178);
      at(0.1);
      expect(shoulders.angleTo(bone("upperarm_l").sub(bone("upperarm_r")))).toBeGreaterThan(0.45);
      expect(Math.abs(at(0).gap)).toBeLessThan(0.01);
    }
  },
);

it.each(["header", "volley", "scissor"] as const)(
  "%s iki tarafta da küreye değer, oyuncu inişte çimin altına geçmez",
  (kind) => {
    for (const foot of [-1, 1]) {
      const { rig, bone, action } = pose(kind === "header" ? "header" : "volley", 9);
      const high = kind === "scissor",
        header = kind === "header";
      const height = header ? 2.03 : high ? 1.7 : 0.89;
      const x = header ? 0 : foot * (high ? 0.51 : 0.22),
        z = header ? 0.24 : high ? 0.66 : 0.87;
      const at = { x: 0, z: 0 };
      const ball = new THREE.Vector3(x, height + 0.11, z);
      action.t = 2 - ACTION_LEAD[action.kind];
      action.air = {
        kind,
        foot,
        height,
        x,
        z,
        release: 2,
        striker: {
          slot: 9,
          yaw: 0,
          start: 1,
          ...at,
          from: at,
          exit: at,
          recover: 1.6,
          jump: header ? 0.39 : high ? 0.38 : 0,
        },
      };
      const show = (t: number) => rig.update(0, 0, 2 + t, 0, ball, true);
      show(0);
      if (header) {
        const face = rig.group
          .getObjectByName("Head")!
          .localToWorld(new THREE.Vector3(0, 0.148, 0.082));
        expect(face.distanceTo(ball)).toBeCloseTo(0.11, 3);
        expect(Math.abs(bone("calf_l").y - bone("calf_r").y)).toBeGreaterThan(0.1);
      } else {
        const shoe = rig.group
          .getObjectByName(foot === 1 ? "foot_l" : "foot_r")!
          .getObjectByName("Boot") as THREE.Mesh;
        const vertices = shoe.geometry.getAttribute("position");
        const v = new THREE.Vector3();
        shoe.updateWorldMatrix(true, false);
        let distance = Infinity;
        for (let i = 0; i < vertices.count; i++) {
          v.fromBufferAttribute(vertices, i).applyMatrix4(shoe.matrixWorld);
          distance = Math.min(distance, v.distanceTo(ball));
        }
        expect(Math.abs(distance - 0.11)).toBeLessThan(0.01);
        const support = bone(foot === 1 ? "ball_r" : "ball_l").y;
        if (high) {
          expect(support).toBeGreaterThan(0.25);
          expect(Math.abs(bone("Head").x - bone("pelvis").x)).toBeGreaterThan(0.35);
        } else expect(support).toBeLessThan(0.08);
      }
      const contact = bone("pelvis");
      for (let i = -12; i <= 30; i++) {
        show(i / 30);
        for (const part of ["ball_r", "ball_l", "hand_l", "hand_r", "Head"])
          expect(bone(part).y).toBeGreaterThan(0);
      }
      if (header || high) expect(bone("pelvis").y).toBeLessThan(contact.y - 0.15);
      show(0);
      expect(contact.distanceTo(bone("pelvis"))).toBeLessThan(0.001);
    }
  },
);

it.each([-1, 1])(
  "şutu üç adımla alır, yükü destek dizinden iniş ayağına geçirir (ayak %i)",
  (foot) => {
    const { action, rig, bone } = pose("strike", 9);
    const release = ACTION_LEAD.strike;
    const plan = strikePlan({
      foot,
      power: 1,
      distance: 25,
      height: 1,
      angle: 0,
      offset: 0,
      nearest: 4,
      lateral: 0,
      speed: 3,
      freeKick: false,
      penalty: false,
    });
    const hit = foot === 1 ? "l" : "r",
      base = foot === 1 ? "r" : "l";
    action.kick = { foot, power: 1, height: 0 };
    action.target = { time: release + 1, height: 1 };
    action.stance = { x: 0, z: 0, yaw: 0, approach: 0 };
    action.preparation = {
      start: 0,
      ready: release - 0.15,
      release,
      fromX: 0,
      fromZ: 0,
      x: 0,
      z: 0,
      runUp: false,
    };
    action.technique = plan;
    action.approachPlan = approachPlan(1.6, 0.4, false, plan);
    const ball = new THREE.Vector3(0, 0.11, 0);
    function sample(t: number) {
      rig.update(0, -0.5, release + t, 0, ball, true);
      return { hip: bone("pelvis"), base: bone("foot_" + base), hit: bone("foot_" + hit) };
    }
    const first = sample(-0.735),
      second = sample(-0.456),
      third = sample(-0.18);
    expect(first.base.distanceTo(sample(-0.661).base)).toBeLessThan(0.012);
    expect(second.hit.distanceTo(sample(-0.38).hit)).toBeLessThan(0.012);
    expect(first.base.z).toBeLessThan(second.hit.z - 0.23);
    expect(second.hit.z).toBeLessThan(third.base.z - 0.35);
    expect(third.hit.y).toBeGreaterThan(0.52);
    const loaded = sample(-0.101),
      strike = sample(0);
    expect(foot * loaded.hip.x).toBeLessThan(foot * second.hip.x - 0.08);
    expect(strike.hip.y - loaded.hip.y).toBeGreaterThan(0.04);
    expect(strike.hip.z - third.hip.z).toBeGreaterThan(0.23);
    expect(foot * strike.base.x).toBeCloseTo(-plan.plantWidth, 2);
    expect(strike.base.z).toBeGreaterThan(-0.14);
    expect(bone("ball_" + base).z).toBeGreaterThan(0);
    expect(strike.base.distanceTo(third.base)).toBeLessThan(0.008);

    // Topa en yakın krampon noktası bağcıkların iç tarafında olmalı.
    const mesh = rig.group.getObjectByName("foot_" + hit)!.getObjectByName("Boot") as THREE.Mesh;
    mesh.updateWorldMatrix(true, false);
    const vs = mesh.geometry.getAttribute("position"),
      v = new THREE.Vector3(),
      contact = new THREE.Vector3();
    let gap = Infinity;
    for (let i = 0; i < vs.count; i++) {
      v.fromBufferAttribute(vs, i).applyMatrix4(mesh.matrixWorld);
      if (v.distanceTo(ball) < gap) {
        gap = v.distanceTo(ball);
        contact.copy(v);
      }
    }
    expect(gap).toBeCloseTo(0.11, 2);
    contact.sub(strike.hit);
    expect(
      foot * contact.x * Math.cos(plan.opening) - contact.z * Math.sin(plan.opening),
    ).toBeLessThan(-0.008);
    const { landing } = shotSteps(action.approachPlan, plan, 0, false);
    const swing = sample(0.155),
      land = sample(landing);
    expect(swing.hit.z).toBeGreaterThan(swing.hip.z + 0.3);
    expect(swing.base.y).toBeGreaterThan(strike.base.y + 0.045);
    expect(land.hit.y).toBeLessThan(0.12);
    expect(land.base.y).toBeGreaterThan(land.hit.y + 0.12);
    expect(land.hit.distanceTo(sample(landing + 0.06).hit)).toBeLessThan(0.01);
    expect(land.hip.z).toBeGreaterThan(strike.hip.z + 0.32);
    expect(sample(0).base.distanceTo(strike.base)).toBeLessThan(0.001);
    // Koşudan şuta geçişte önceki kareden kalan fren ve gövde salınımı
    // oyuncuyu bir anlığına geri çekmesin.
    const sprint = approachPlan(3.5, 1.85, false, plan);
    action.approachPlan = sprint;
    for (let frame = -96; frame <= -45; frame++) {
      const t = frame / 100;
      rig.update(1, -3, release + t, 0.01, ball, frame === -96, undefined, 75, false, 0.7, 1);
      if (frame < -74) continue;
      const steps = shotSteps(sprint, plan, t, false);
      expect(bone("pelvis").z).toBeCloseTo(steps.forward, 3);
      expect(bone("pelvis").x * foot).toBeCloseTo(steps.across, 3);
    }
  },
);

it.each([1, -1])("ilk kontrolü %i iç ayakla topa değerek yapar", (foot) => {
  const { rig } = pose("kick", 7);
  const shoe = rig.group
    .getObjectByName(foot === 1 ? "foot_l" : "foot_r")!
    .getObjectByName("Boot") as THREE.Mesh;
  const vertices = shoe.geometry.getAttribute("position");
  const sample = new THREE.Vector3();
  for (const yaw of [0, 1.3, -2.8]) {
    const x = 11.2,
      z = -18.6;
    const ball = new THREE.Vector3(
      x + 0.53 * Math.sin(yaw) + foot * 0.16 * Math.cos(yaw),
      0.11,
      z + 0.53 * Math.cos(yaw) - foot * 0.16 * Math.sin(yaw),
    );
    rig.update(x, z, 3, 0, ball, true, {
      kind: "control",
      trap: true,
      elapsed: 0,
      weight: 1,
      foot,
      cushion: 0.7,
      yaw,
    });
    shoe.updateWorldMatrix(true, false);
    let distance = Infinity;
    for (let i = 0; i < vertices.count; i++) {
      sample.fromBufferAttribute(vertices, i).applyMatrix4(shoe.matrixWorld);
      distance = Math.min(distance, ball.distanceTo(sample));
    }
    expect(Math.abs(distance - 0.11)).toBeLessThan(0.015);
    expect(rig.contact?.weight).toBe(0);
  }
});

it("duran oyuncu yükselen topu boynuyla izler, duraklatınca poz birikmez", () => {
  const rig = modelRig(new THREE.Scene(), model, {
    side: "home",
    slot: 7,
    kit: { primary: "#123455", secondary: "#ffffff" },
    actions: [],
  });
  const ball = new THREE.Vector3(0, 0, 4);
  const neck = rig.group.getObjectByName("neck_01")!;
  rig.update(0, 0, 0, 0, ball, true);
  const low = neck.quaternion.clone();
  ball.y = 5;
  rig.update(0, 0, 0, 0, ball, false);
  const high = neck.quaternion.clone();
  expect(high.angleTo(low)).toBeGreaterThan(0.3);
  for (let i = 0; i < 6; i++) rig.update(0, 0, 0, 0, ball, false);
  expect(high.angleTo(neck.quaternion)).toBeLessThan(0.001);
});

it("sprintte dişler zemine oturur ve itişte krampon ucu sabit kalır", () => {
  const rig = modelRig(new THREE.Scene(), model, {
    side: "home",
    slot: 9,
    kit: { primary: "#123456", secondary: "#ffffff" },
    actions: [],
  });
  const boot = rig.group.getObjectByName("foot_l")!.getObjectByName("Boot")! as THREE.Mesh;
  const pos = boot.geometry.getAttribute("position");
  const ball = new THREE.Vector3(0, 0, 30),
    p = new THREE.Vector3(),
    lowest = new THREE.Vector3(),
    anchor = new THREE.Vector3();
  let stance = 0,
    longest = 0,
    maxHeight = 0,
    minHeight = Infinity;
  // 60 Hz, 6,67 m/s. İlk saniye hızlanmaya ayrılır. Kemiğin merkezi yerine
  // her karede gerçek krampon geometrisinin en düşük noktasını ölç.
  for (let i = 0; i < 120; i++) {
    rig.update(0, i / 9, i / 60, 1 / 60, ball, i === 0);
    if (i < 60) continue;
    boot.updateWorldMatrix(true, false);
    lowest.y = Infinity;
    for (let j = 0; j < pos.count; j++) {
      p.fromBufferAttribute(pos, j).applyMatrix4(boot.matrixWorld);
      if (p.y < lowest.y) lowest.copy(p);
    }
    maxHeight = Math.max(maxHeight, lowest.y);
    minHeight = Math.min(minHeight, lowest.y);
    if (lowest.y > 0.01) {
      stance = 0;
      continue;
    }
    if (!stance || Math.abs(lowest.z - anchor.z) > 0.015) {
      anchor.copy(lowest);
      stance = 0;
    }
    longest = Math.max(longest, ++stance);
  }
  expect(minHeight).toBeGreaterThan(-0.007);
  expect(maxHeight).toBeGreaterThan(0.25);
  expect(longest).toBeGreaterThanOrEqual(5);
});

it.each([1.2, 3.6, 5.2, 7.2])(
  "taban kilidi %s m/s hızda kısa destek penceresini korur",
  (speed) => {
    const rig = modelRig(new THREE.Scene(), model, {
      side: "home",
      slot: 8,
      kit: { primary: "#112233", secondary: "#ffffff" },
      actions: [],
      playerId: "club-2-p9",
    });
    const feet = ["ball_l", "ball_r"].map((name) => rig.group.getObjectByName(name)!);
    const previous = feet.map(() => new THREE.Vector3());
    const point = new THREE.Vector3();
    const ball = new THREE.Vector3(0, 0.11, 200);
    let count = 0,
      sum = 0;
    for (let i = 0; i <= 210; i++) {
      const t = i / 60;
      rig.update(0, t * speed, t, 1 / 60, ball, !i);
      expect(rig.group.position.z).toBe(t * speed);
      feet.forEach((foot, j) => {
        const last = previous[j]!;
        foot.getWorldPosition(point);
        if (i > 60 && point.y < 0.065 && last.y < 0.065) {
          sum += Math.hypot(point.x - last.x, point.z - last.z);
          count++;
        }
        last.copy(point);
      });
    }
    expect(count).toBeGreaterThan(20);
    expect(sum / count).toBeLessThan(speed === 1.2 ? 0.015 : 0.009);
  },
);

it.each([3.6, 7.2])("koşuda %s m/s hızda gövde zıplamaz, eller ters bacakla çalışır", (speed) => {
  const { rig, bone } = pose("strike", 8);
  const ball = new THREE.Vector3(0, 0.11, 200);
  let lo = Infinity,
    hi = -Infinity,
    opposite = 0,
    full = 0;
  for (let i = 0; i < 210; i++) {
    rig.update(0, (i * speed) / 60, 2 + i / 60, 1 / 60, ball, !i);
    if (i < 90) continue;
    const head = bone("Head");
    lo = Math.min(lo, head.y);
    hi = Math.max(hi, head.y);
    const hands = bone("hand_l").z - bone("hand_r").z;
    const legs = bone("ball_l").z - bone("ball_r").z;
    if (Math.abs(legs) > 0.4) {
      full++;
      if (legs * hands < 0) opposite++;
    }
    expect(bone("hand_l").x).toBeGreaterThan(0);
    expect(bone("hand_r").x).toBeLessThan(0);
  }
  expect(hi - lo).toBeLessThan(0.13);
  expect(hi - lo).toBeGreaterThan(0.03);
  expect(full).toBeGreaterThan(30);
  expect(opposite / full).toBeGreaterThan(0.85);
});

it.each([-50, 50])(
  "ortadan alçak penaltı golünde (%i m) yana uçmaz ve taban yerden kesilmez",
  (x) => {
    const { rig, bone, action } = pose("concede");
    action.reach = { lateral: 0, side: 0, height: 0.395, interceptHeight: 0.47 };
    action.toward = { x, z: 0 };
    action.reactAt = 0.14;
    const ball = new THREE.Vector3(x, 0.47, 0);
    for (let i = 0; i <= 36; i++) {
      rig.update(x, 0, i / 60, 1 / 60, ball, i === 0);
      expect(Math.abs(bone("Head").z)).toBeLessThan(0.15);
      expect(Math.min(bone("ball_l").y, bone("ball_r").y)).toBeLessThan(0.12);
      expect(rig.contact?.weight).toBe(0);
    }
    expect(bone("pelvis").y).toBeLessThan(0.73);
    expect(bone("hand_l").y).toBeLessThan(0.87);
  },
);
it.each([-50, 50])("yan şutta (%i m) baş ve uzanan el top tarafında kalır", (x) => {
  const { rig, bone, action } = pose("concede");
  for (const sign of [-1, 1]) {
    const side = sign * Math.sign(x);
    action.reach = { lateral: 1.93, side, height: 1.05, interceptHeight: 0.68 };
    action.toward = { x, z: sign * 1.93 };
    const ball = new THREE.Vector3(x, 0.68, sign * 1.93);
    rig.update(x, 0, 0, 0, ball, true);
    rig.update(x, 0, 0.35, 0.35, ball, false);
    expect(sign * bone("Head").z).toBeGreaterThan(0.6);
    expect(sign * bone(side > 0 ? "hand_l" : "hand_r").z).toBeGreaterThan(1.2);
    expect(bone("pelvis").y).toBeLessThan(0.95);
  }
});
it("pas isteği kolu baş hizasına kaldırır ve hareket bitince omuz serbest kalır", () => {
  const { action, rig, bone } = pose("kick", 1);
  action.t = 10;
  const show = (weight: number) =>
    rig.update(
      0,
      0,
      1,
      0,
      new THREE.Vector3(2, 0.11, 11),
      true,
      undefined,
      100,
      false,
      0,
      0,
      true,
      0,
      { kind: "offer", weight, hand: 1 },
    );
  show(0);
  const rest = bone("hand_l").y;
  show(1);
  expect(bone("hand_l").y).toBeGreaterThan(rest + 0.52);
  expect(bone("hand_l").y).toBeGreaterThan(bone("Head").y - 0.05);
  show(0);
  expect(bone("hand_l").y).toBeCloseTo(rest, 3);
});
it("kaleci penaltıdan önce iki tarafa eşit hazırlanır, hedefi erkenden ele vermez", () => {
  const { action, bone, rig } = pose("concede");
  action.t = 1.1;
  action.reactAt = 1.14;
  action.flight = {
    release: 1,
    end: 1.5,
    x: -41.5,
    z: 0,
    dx: -11,
    dz: 3,
    extra: 0,
    drive: 0,
    curl: 0,
    deflection: 0,
  };
  const show = (side: number) => {
    action.reach = { height: 1, side, lateral: 2.9 };
    action.flight!.dz = side * 3;
    rig.update(-51, 0, 0.98, 0, new THREE.Vector3(-41.5, 0.11, 0), true);
    return bone("pelvis");
  };
  const a = show(-1),
    b = show(1);
  expect(a.distanceTo(b)).toBeLessThan(0.005);
  expect(Math.abs(b.z)).toBeLessThan(0.13);
  expect(b.y).toBeLessThan(0.87);
});
it("forma tutuşu kol mesafesinde başlar, tuttuktan sonra el serbest kalır", () => {
  const { action, rig, bone } = pose("kick", 1);
  action.t = 10;
  const show = () => rig.update(0, 0, 0, 0, new THREE.Vector3(0, 0.11, 10), true);
  show();
  const shirt = new THREE.Object3D();
  shirt.position.set(0.62, 1.32, 0.41);
  const initial = bone("hand_l");
  rig.holdShirt!(shirt, 0);
  expect(bone("hand_l").distanceTo(shirt.position)).toBeLessThan(
    initial.distanceTo(shirt.position),
  );
  show();
  rig.holdShirt!(shirt, 0.3);
  expect(bone("hand_l").distanceTo(initial)).toBeLessThan(0.001);
  shirt.position.x = 1.8;
  rig.holdShirt!(shirt, 0);
  expect(bone("hand_l").distanceTo(initial)).toBeLessThan(0.001);
});

it.each([-1, 1])("V1.2.3 açık ayakla müdahale ve iki elle toplama (%i)", (side) => {
  const { action, show, bone, rig } = pose("dive");
  action.keeperPlan = { style: "split", side, span: 1.07, reachShare: 1 };
  action.reach = { side, lateral: 1.07, height: 0.12 };
  const foot = side > 0 ? "ball_l" : "ball_r";
  show(0.35);
  expect(rig.contact!.point.distanceTo(bone(foot))).toBeLessThan(0.22);
  expect(rig.contact!.point.y).toBeLessThan(0.27);
  expect(rig.contact!.held).toBe(false);
  expect(bone("hand_l").distanceTo(bone("hand_r"))).toBeGreaterThan(1.05);
  const hit = rig.contact!.point.clone();
  show(0.7);
  expect(rig.contact!.held).toBe(true);
  expect(bone("hand_l").distanceTo(bone("hand_r"))).toBeLessThan(0.5);
  show(0.35);
  expect(rig.contact!.point.distanceTo(hit)).toBeLessThan(0.001);
});
it.each(["palm", "tip"] as const)("V1.2.3 %s çelmesinde yalnız ön el topa gider", (style) => {
  const { action, show, bone, rig } = pose("dive");
  action.parry = true;
  action.fingertip = style === "tip";
  action.keeperPlan = { style, side: 1, span: 2.12, reachShare: 0 };
  action.reach = { side: 1, lateral: 2.12, height: style === "tip" ? 1.82 : 0.95 };
  show(0.35);
  const point = rig.contact!.point;
  expect(point.distanceTo(bone("hand_r"))).toBeGreaterThan(0.71);
  expect(point.distanceTo(bone(style === "tip" ? "middle_04_leaf_l" : "hand_l"))).toBeLessThan(
    0.12,
  );
  expect(rig.contact!.held).toBe(false);
  show(0.47);
  expect(rig.contact!.weight).toBe(0);
});
it("V1.2.3 penaltıda yönü belli etmeden adımlayıp çizgide bekler", () => {
  const { action, bone, show, rig } = pose("concede");
  action.t = 1.13;
  action.flight = {
    release: 1,
    end: 1.6,
    x: -41,
    z: 0,
    dx: -11,
    dz: 3,
    curl: 0,
    drive: 0,
    extra: 0,
    deflection: 0,
  };
  action.penaltySet = { release: 1 };
  action.shotSeq = 3;
  const actions = [
    action,
    { t: 0.3, kind: "penaltyKick" as const, side: "away" as const, slot: 9, variant: 3 },
  ];
  const player = modelRig(new THREE.Scene(), model, {
    slot: 0,
    side: "home",
    kit: { primary: "#123456", secondary: "#fff" },
    actions,
  });
  const at = (t: number) => {
    player.update(-50, 0, t, 0, new THREE.Vector3(-41, 0.11, 0), true);
    return player.pelvis!.getWorldPosition(new THREE.Vector3());
  };
  const early = at(0.11);
  const late = at(0.55);
  expect(Math.abs(early.z - late.z)).toBeGreaterThan(0.35);
  expect(player.group.position.x).toBeCloseTo(-52.32);
  action.reach!.side = -1;
  action.flight.dz = -3;
  expect(at(0.11).distanceTo(early)).toBeLessThan(0.01);
  show(0.2);
  expect(bone("Head").y).toBeGreaterThan(1);
  expect(rig.contact!.weight).toBe(0);
});
it("V1.2.3 gol sonrasında üç ayrı tepki söner, top kaleciye bağlanmaz", () => {
  const { action, show, bone, rig } = pose("concede");
  action.lineAt = 0.7;
  const heights = [];
  for (const variant of [0, 1, 2]) {
    action.variant = variant;
    show(2.3);
    heights.push(bone("hand_l").y);
    expect(rig.contact!.weight).toBe(0);
  }
  expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(0.8);
  show(4.4);
  const normal = bone("Head");
  show(2.3);
  show(4.4);
  expect(bone("Head").distanceTo(normal)).toBeLessThan(0.001);
});

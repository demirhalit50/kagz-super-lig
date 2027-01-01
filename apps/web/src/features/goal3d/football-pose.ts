import type { KeeperSet } from "./keeper-set";
import { followArc } from "./shot-kinds";
import { cheerPose, type CheerPose } from "./cheer";
import type { Signal } from "./intent";
import type { MatchPosture } from "./match-posture";
import type { ShotSteps } from "./shot-steps";
import { setPlayPose } from "./set-play-pose";
import { aerialPose } from "./aerial-pose";
import { passPose } from "./pass-pose";
import { IMPACT } from "./strike";
import type { runningStyle } from "./gait";
import { footwork } from "./footwork";
import type { DuelCue } from "./duels";
import { duelPose, isDuelAct } from "./duel-pose";
import { defencePose } from "./defence-pose";
import * as THREE from "three";
import { diveArc, TAKEOFF } from "./keeper-rise";
import { ACTION_LEAD, type ActionKind, type ClipAction } from "./clip";

/** Doğrulurken yere değebilen eklemler ve etlerinin kalınlığı (m). */
const FLOOR = [
  ["pelvis", 0.15],
  ["calf_l", 0.075],
  ["calf_r", 0.075],
  ["foot_l", 0.09],
  ["foot_r", 0.09],
  ["ball_l", 0.02],
  ["ball_r", 0.02],
  ["hand_l", 0.06],
  ["hand_r", 0.06],
  ["lowerarm_l", 0.067],
  ["lowerarm_r", 0.067],
  ["Head", 0.14],
] as const;

const ramp = (a: number, b: number, t: number) => THREE.MathUtils.smoothstep(t, a, b);

// Paket modelinde sağ ayak yürüyüş, koşu ve sprint döngülerinin yarısında yere basar.
// Aynı fazı koruyarak hız değişimlerinde iki ters adımın birbirini silmesini önle.
export function strideLength(speed: number) {
  const jog = 3.6 * (28 / 30);
  if (speed < 3.6) return THREE.MathUtils.lerp(2, jog, ramp(1.5, 3.6, speed));
  return THREE.MathUtils.lerp(jog, 6.5 * (20 / 30), ramp(3.6, 6.5, speed));
}

/** Özel klip yoksa modelin bağlanma pozundan eklem hedefleri üretir. Sahadaki
 * konuma dokunmaz. Gövde hareketi yalnızca görsel alt grupta uygulanır. */
export function footballPose(root: THREE.Object3D, body: THREE.Group) {
  const joints = new Map<
    string,
    {
      bone: THREE.Object3D;
      rest: THREE.Quaternion;
      old: THREE.Quaternion;
      saved?: THREE.Quaternion;
    }
  >();
  root.traverse((bone) => {
    if (bone instanceof THREE.Bone)
      joints.set(bone.name, {
        bone,
        rest: bone.quaternion.clone(),
        old: new THREE.Quaternion(),
      });
  });
  let detailed = true;
  const active = new Set<string>();
  const target = new THREE.Quaternion();
  const rot = new THREE.Euler();
  function remember(name: string) {
    const j = joints.get(name);
    if (j && !active.has(name)) {
      j.old.copy(j.bone.quaternion);
      active.add(name);
    }
  }
  const laces = { kind: "instep", opening: 0.13, pitch: 0.38, touch: -0.029 } as const;
  const feet = footwork(root, remember);
  const passes = passPose((name, w, x, y, z) => bend(name, w, x, y, z), feet);
  function bend(name: string, weight: number, x: number, y = 0, z = 0) {
    const j = joints.get(name);
    if (!j || weight <= 0) return;
    remember(name);
    target.setFromEuler(rot.set(x, y, z, "ZXY")).premultiply(j.rest);
    j.bone.quaternion.slerp(target, weight);
  }
  function clear() {
    for (const name of active) {
      const j = joints.get(name)!;
      j.bone.quaternion.copy(j.old);
    }
    active.clear();
    body.rotation.z = 0;
    body.position.set(0, 0, 0);
  }
  const world = new THREE.Vector3();
  // Ayak bileği ve kramponun ucu zeminin altına inmesin. Kalkarken destek
  // ayağının yükseklik hatasını gövdeden düzelt, uçuşta iki ayak da yerden kesilebilir.
  function ground(planted: boolean) {
    let lift = -Infinity;
    for (const name of ["foot_l", "foot_r", "ball_l", "ball_r", "hand_l", "hand_r"]) {
      const joint = joints.get(name);
      if (!joint) continue;
      const y = joint.bone.getWorldPosition(world).y;
      const min = name.startsWith("ball") ? 0.02 : name.startsWith("foot") ? 0.09 : 0.075;
      lift = Math.max(lift, min - y);
    }
    if (Number.isFinite(lift)) body.position.y += planted ? lift : Math.max(0, lift);
  }
  // Koşu klibinin doğal kol ve bacak salınımını koru. Dönüşte ağırlık merkezi
  // virajın içine yatar, omuzlar destek ayağıyla ters yönde döner.

  function offBall(p: MatchPosture, stride: number, gaze: number, fatigue: number) {
    // Boş alan kontrolü önce boyundan başlar. Pas çağrısında yalnız bir kol açılır.
    const turn = p.scan * 0.96 + p.pivot * 0.42;
    if (Math.abs(turn) > 0.001) {
      bend(
        "neck_01",
        Math.min(1, Math.abs(turn) * 1.6),
        -0.08,
        Math.sign(turn) * 0.91,
        0.09 * turn,
      );
      bend("spine_02", Math.abs(turn) * 0.6, 0.08, turn * 0.44, 0);
    }
    if (Math.abs(p.call) > 0.001) {
      const end = p.call > 0 ? "_l" : "_r";
      const w = Math.abs(p.call);
      bend("upperarm" + end, w, -0.28, Math.sign(p.call) * 0.32, Math.sign(p.call) * 0.65);
      bend("lowerarm" + end, w, 0.62);
      bend("hand" + end, w, -0.25, 0, 0.12);
      bend("neck_01", w, -0.11, gaze);
    }
    if (p.mark + p.recover > 0.001) {
      const w = Math.max(p.mark, p.recover);
      bend("spine_01", w, 0.26 + 0.32 * p.recover, 0.21 * gaze, 0.065 * Math.sin(stride * 6.283));
      bend("neck_01", w, -0.22 + 0.24 * p.recover, gaze);
      for (const sign of [1, -1]) {
        const end = sign === 1 ? "_l" : "_r";
        bend("upperarm" + end, w, 0.08 + 0.23 * p.recover, 0, -sign * (0.84 + 0.43 * p.recover));
        bend("lowerarm" + end, w, 0.53 + 0.34 * fatigue);
      }
    }
    // Yavaş dönüşte dış ayağı kaldır, iki tabanı birden döndürme.
    const lift = Math.abs(p.pivot) * (0.5 - 0.5 * Math.cos(stride * 4 * Math.PI));
    if (lift > 0.001) {
      const end = p.pivot > 0 ? "_r" : "_l";
      bend("thigh" + end, lift, -0.46, 0, p.pivot * 0.14);
      bend("calf" + end, lift, 0.79);
      bend("foot" + end, lift, -0.33, p.pivot * 0.23);
    }
  }

  // Koşuyu başlatan oyuncu omuz üzerinden pası kontrol eder, yakındaki
  // savunmacı yavaşlarken gövdesini topa açar. Sabit bir el sallama döngüsü yok.
  function checkRun(
    speed: number,
    start: number,
    brake: number,
    cut: number,
    angle: number,
    distance: number,
    attack: boolean,
    defend: boolean,
  ) {
    const view = ramp(2.5, 6, distance) * (1 - ramp(24, 34, distance));
    const open = THREE.MathUtils.clamp(angle, -1.22, 1.22);
    const checking = view * Math.max(start, Math.abs(cut) * 0.8, brake * 0.72);
    if (checking < 0.015) return;
    bend("neck_01", checking, -0.13, open * 0.89, 0.11 * cut);
    bend("spine_02", checking * 0.76, 0.05, open * 0.46, -0.16 * cut);
    if (attack && !defend) {
      const sign = angle > 0 ? 1 : -1;
      const end = sign === 1 ? "_l" : "_r";
      const signal = view * start * ramp(0.4, 1.8, speed) * ramp(0.45, 1.65, Math.abs(angle));
      bend("upperarm" + end, signal, 0.28, sign * 0.37, sign * 0.19);
      bend("lowerarm" + end, signal, 0.38);
    }
    if (defend) {
      const w = checking * (1 - ramp(3, 6, speed));
      for (const sign of [-1, 1]) {
        const end = sign === 1 ? "_l" : "_r";
        bend("upperarm" + end, w, 0.19, 0, -sign * 0.51);
        bend("lowerarm" + end, w, 0.77);
      }
    }
  }

  function setKeeper(
    weight: number,
    t: number,
    seed: number,
    angle: number,
    y: number,
    distance: number,
  ) {
    if (weight < 0.001) return;
    const shift = Math.sin(t * 4.6 + seed * 6.28);
    const high = ramp(y, 0.35, 1.9);
    const yaw = THREE.MathUtils.clamp(Math.atan2(Math.sin(angle), Math.cos(angle)), -0.64, 0.64);
    bend("neck_01", weight, -0.27 - Math.atan2(y - 1.45, Math.max(1, distance)) * 0.63, yaw);
    bend("spine_02", weight, 0.13 - 0.14 * high, 0.24 * yaw, 0.075 * shift);
    for (const sign of [1, -1]) {
      const end = sign === 1 ? "_l" : "_r";
      bend(
        "upperarm" + end,
        weight,
        -0.34 - 0.36 * high,
        0,
        -sign * (0.86 - 0.12 * high + 0.06 * shift * sign),
      );
      bend("lowerarm" + end, weight, 0.65 + 0.38 * high);
    }
  }
  /** Şuta hazır duruş (keeper-set.ts): alçak kalça, geniş ayaklar, eller dizlerin yanında açık. */
  function braceKeeper({ weight, hop, load }: KeeperSet) {
    const w = 0.92 * weight;
    const deep = 0.12 * load - 1.6 * hop;
    bend("spine_01", w, 0.5 + deep * 0.4);
    bend("spine_02", w, 0.16);
    bend("neck_01", w, -0.5);
    for (const sign of [1, -1]) {
      const end = sign === 1 ? "_l" : "_r";
      bend("thigh" + end, w, -0.82 - deep, 0, -sign * 0.3);
      bend("calf" + end, w, 1.3 + 1.7 * deep);
      bend("foot" + end, w, -0.48 - 0.7 * deep, 0, sign * 0.24);
      bend("upperarm" + end, w, -0.5, 0, -sign * 0.72);
      bend("lowerarm" + end, w, 0.72);
      bend("hand" + end, w, -0.3);
    }
    ground(true);
    body.position.y += weight * hop;
  }
  const pelvisBone = root.getObjectByName("pelvis");
  const armGoal = new THREE.Vector3();
  const armLocal = new THREE.Vector3();
  const baseAxis = new THREE.Vector3();
  const armRot = new THREE.Quaternion();
  const armBones = ["_l", "_r"].map((end) => {
    const shoulder = joints.get("upperarm" + end)?.bone;
    const elbow = joints.get("lowerarm" + end)?.bone;
    const hand = joints.get("hand" + end)?.bone;
    if (shoulder && elbow && hand) return { shoulder, elbow, hand };
  });
  // Kolun bağlanma yönü modelden gelir. Dirseği gövdenin dışında,
  // bileği önde göğüs hizasında ve arkada kalçanın yanında tut.
  function aimArm(
    joint: THREE.Object3D,
    child: THREE.Object3D,
    group: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    w: number,
  ) {
    if (!joint.parent) return;
    remember(joint.name);
    baseAxis.copy(child.position).normalize().applyQuaternion(joint.quaternion);
    group.getWorldQuaternion(armRot);
    armGoal.set(x, y, z).normalize().applyQuaternion(armRot);
    joint.parent.getWorldQuaternion(armRot).invert();
    armLocal.copy(armGoal).applyQuaternion(armRot).normalize();
    armRot.setFromUnitVectors(baseAxis, armLocal).multiply(joint.quaternion);
    joint.quaternion.slerp(armRot, w);
  }
  // Omuz ve dirseği ayrı hedefle. Kol hareketi koşunun destek ayağını bozmaz.
  // Diz üstüne çöker, bir eliyle çimi yumruklar; öteki eli dizindedir.
  function slam(w: number, beat: number) {
    const hit = ramp(0.28, 0.5, beat) * (1 - ramp(0.62, 0.98, beat));
    for (const sign of [1, -1]) {
      const end = sign === 1 ? "_l" : "_r";
      const front = sign === 1;
      const thigh = front ? 1.72 : 0.42;
      const knee = front ? 1.78 : 1.95;
      bend("thigh" + end, w, -thigh, 0, -sign * 0.14);
      bend("calf" + end, w, knee);
      bend("foot" + end, w, front ? thigh - knee : 0.55);
    }
    bend("spine_01", w, 0.42 + 0.24 * hit);
    bend("spine_02", w, 0.26 + 0.12 * hit);
    bend("neck_01", w, 0.42);
    const group = body.parent;
    const [left, right] = armBones;
    if (group && left && right) {
      const mix = (a: number, b: number) => a + (b - a) * hit;
      aimArm(left.shoulder, left.elbow, group, 0.3, -0.62, 0.72, w);
      aimArm(left.elbow, left.hand, group, -0.15, -0.45, 0.88, w);
      aimArm(right.shoulder, right.elbow, group, -0.34, mix(0.3, -0.72), mix(0.9, 0.66), w);
      aimArm(right.elbow, right.hand, group, 0.1, mix(0.94, -0.95), mix(0.3, 0.3), w);
    }
    const y = body.position.y;
    ground(true);
    body.position.y = THREE.MathUtils.lerp(y, body.position.y, w);
  }
  /** Sevinç ve baraj duruşu (cheer.ts): kollar, gövde, dizler ve sıçrama. */
  function cheer(p: CheerPose, w: number) {
    const group = body.parent;
    const [left, right] = armBones;
    if (!group || !left || !right || w <= 0) return;
    bend("spine_01", w * 0.7, p.spine[0] * 0.6, p.spine[1] * 0.4);
    bend("spine_02", w, p.spine[0] * 0.7, p.spine[1] * 0.7);
    bend("neck_01", w, p.neck[0], p.neck[1]);
    // Havadayken bacaklar hafif toplanır, biri ötekinden geride.
    const air = Math.min(1, p.hop / 0.12);
    for (const sign of [1, -1]) {
      const end = sign === 1 ? "_l" : "_r";
      const tuck = air * (sign === 1 ? 0.62 : 0.24);
      const fold = Math.max(p.crouch * 0.62, tuck * 0.5);
      bend(
        "thigh" + end,
        w * (1 - p.kneel) * Math.max(air, p.crouch > 0 ? 1 : 0),
        -fold,
        0,
        -sign * 0.12,
      );
      bend(
        "calf" + end,
        w * (1 - p.kneel) * Math.max(air, p.crouch > 0 ? 1 : 0),
        fold * 1.55 + tuck,
      );
      bend(
        "foot" + end,
        w * (1 - p.kneel) * Math.max(air, p.crouch > 0 ? 1 : 0),
        air ? 0.5 * air : -fold * 0.55,
      );
      if (p.kneel > 0) {
        bend("thigh" + end, w * p.kneel, -0.1, 0, -sign * 0.2);
        bend("calf" + end, w * p.kneel, 1.68);
        bend("foot" + end, w * p.kneel, 0.62);
      }
    }
    for (const [arm, side] of [
      [left, p.left],
      [right, p.right],
    ] as const) {
      aimArm(arm.shoulder, arm.elbow, group, ...side.upper, w);
      aimArm(arm.elbow, arm.hand, group, ...side.fore, w);
    }
    if (p.crouch > 0 || p.kneel > 0 || air > 0) {
      const y = body.position.y;
      ground(true);
      body.position.y = THREE.MathUtils.lerp(y, body.position.y, w);
    }
    body.position.y += p.hop * w;
  }
  function signal(
    { kind, weight: w, hand, beat = 0, cheer: joy }: Signal,
    gaze: number,
    speed: number,
  ) {
    const group = body.parent;
    if (!group) return;
    const still = w * (1 - ramp(0.8, 2.4, speed));
    if (joy) return cheer(cheerPose(joy.kind, joy.time, joy.seed), still);
    if (kind === "slam") return slam(still, beat);
    // Çöken oyuncu: yumruğu çimde, başı önde.
    if (kind === "kneel") return slam(still, 0.56);
    if (kind === "tend") return slam(still, 0.44 + 0.16 * Math.sin(beat * Math.PI * 2));
    if (kind === "shake" || kind === "raise") {
      const [left, right] = armBones;
      if (!left || !right) return;
      if (kind === "raise") {
        bend("neck_01", w, -0.22);
        for (const [arm, s] of [
          [left, 1],
          [right, -1],
        ] as const) {
          aimArm(arm.shoulder, arm.elbow, group, s * 0.5, 0.86, 0.16, w);
          aimArm(arm.elbow, arm.hand, group, s * 0.16, 0.98, 0.08, w);
        }
        return;
      }
      // Sağ el öne uzanır, el sıkışırken hafifçe sallanır.
      const swing = 0.09 * Math.sin(beat * Math.PI * 2);
      bend("spine_02", still, 0.12, 0.16);
      aimArm(right.shoulder, right.elbow, group, -0.12, -0.72, 0.62, still);
      aimArm(right.elbow, right.hand, group, 0.16, 0.06 + swing, 1, still);
      return;
    }
    const miss = kind === "miss",
      appeal = kind === "appeal",
      sad = kind === "regret";
    const call = kind === "offer";
    const both = appeal || miss || sad;
    const weight = w * (1 - ramp(5.2, 8.8, speed));
    bend(
      "neck_01",
      weight,
      sad ? 0.49 : miss ? -0.34 : -0.13,
      THREE.MathUtils.clamp(gaze, -0.94, 0.94),
      hand * 0.09,
    );
    bend(
      "spine_02",
      weight,
      sad ? 0.35 : miss ? -0.22 : -0.08,
      hand * (appeal ? 0.38 : 0.17),
      hand * 0.08,
    );
    for (const sign of [1, -1]) {
      const arm = armBones[sign === 1 ? 0 : 1];
      if (!arm || (!both && sign !== hand)) continue;
      const high = call ? 1.18 : kind === "organize" ? 0.45 : 0.12;
      aimArm(
        arm.shoulder,
        arm.elbow,
        group,
        sign * (sad ? 0.46 : miss ? 0.86 : call ? 0.58 : 1),
        sad ? -1 : miss ? 0.76 : appeal ? -0.27 : high,
        miss ? 0.35 : appeal ? 0.6 : 0.34,
        weight,
      );
      aimArm(
        arm.elbow,
        arm.hand,
        group,
        sign * (sad ? -0.34 : miss ? -0.92 : call ? 0.16 : 0.73),
        sad ? -0.8 : miss ? 0.42 : appeal ? 0.51 : high,
        miss ? -0.39 : call ? 0.22 : 0.84,
        weight,
      );
      bend(sign === 1 ? "hand_l" : "hand_r", weight, appeal ? -0.53 : 0.22, sign * 0.27, 0);
    }
  }

  // Faul kaydında müdahale ve düşüş aynı olaya bağlıysa, yakındaki
  // forma omzuna uzan. Modelin kol boyunu değiştirmeden dirseği geri al.
  function holdShirt(torso: THREE.Object3D, age: number) {
    if (!body.parent || age < -0.28 || age > 0.23) return;
    const target = torso.getWorldPosition(world);
    if (target.y < 0.99) return;
    body.parent.worldToLocal(target);
    const side = target.x >= 0 ? 1 : -1;
    const d = Math.hypot(target.x, target.z);
    if (d > 1.08 || target.z < -0.48) return;
    const w = ramp(-0.28, -0.055, age) * (1 - ramp(0.035, 0.23, age)) * (1 - ramp(0.73, 1.08, d));
    const hand = side > 0 ? "l" : "r";
    const pull = ramp(-0.03, 0.135, age);
    const x = target.x,
      z = target.z,
      y = target.y;
    bend("spine_02", w, 0.15, side * (0.36 - 0.5 * pull), -0.14 * side);
    bend("lowerarm_" + hand, w, 0.33 + 1.02 * pull);
    bend("hand_" + hand, w, -0.19, side * 0.34, 0.12);
    remember("upperarm_" + hand);
    reachGlove(
      hand,
      x * (1 - 0.14 / Math.max(0.3, d)),
      y + 0.05,
      z * (1 - 0.14 / Math.max(0.3, d)) - 0.085 * pull,
      w,
    );
  }
  function run(
    speed: number,
    acceleration: number,
    bank: number,
    stride: number,
    gaze: number,
    forward: number,
    fatigue = 0,
    carrying = 0,
    style?: ReturnType<typeof runningStyle>,
    cut = 0,
    braking = 0,
    breath = 0,
    elevation = 0,
    nativeCadence = 0,
    launch = 0,
  ) {
    const moving = Math.max(ramp(0.4, 2.6, speed), braking, launch * 0.85) * forward;
    function add(name: string, x: number, y: number, z: number) {
      const j = joints.get(name);
      if (!j) return;
      remember(name);
      j.bone.quaternion.multiply(target.setFromEuler(rot.set(x, y, z, "ZXY")));
    }
    // Beklerken destek ayağını kaydırmadan göğüs ve omuzlar nefesle hareket eder.
    const idle = (1 - moving) * forward;
    const watch = THREE.MathUtils.clamp(gaze, -0.58, 0.58);
    const chestTurn = watch * (0.34 * idle + 0.18 * moving);
    const inhale = idle * breath * (0.023 + 0.018 * fatigue);
    add("spine_02", -inhale, chestTurn, 0);
    add("neck_01", inhale - elevation * forward, watch * idle - chestTurn, 0);
    if (!moving) {
      feet.release();
      return;
    }
    const sprint = ramp(3.5, 7, speed);
    const drive = Math.max(launch, ramp(0.45, 5, acceleration));
    const brake = Math.max(braking, ramp(0.45, 5, -acceleration), Math.abs(cut) * 0.72);
    const character = moving * (0.62 + 0.38 * sprint);
    const beat = stride * 2 * Math.PI;
    const lean =
      character * (style?.lean ?? 0) +
      moving * (0.125 * sprint + 0.29 * drive - 0.23 * brake + fatigue * 0.11 + carrying * 0.078);
    const tilt = THREE.MathUtils.clamp(bank + cut * 0.38, -0.51, 0.51) * moving;
    const twist =
      Math.sin(beat) * moving * (0.06 + 0.08 * sprint - fatigue * 0.025) * (style?.shoulder ?? 1);
    body.rotation.z = -tilt * 0.69;
    const plant = Math.abs(cut) * moving;
    const push = launch * (1 - brake) * forward;
    // Omuz ve kalça zıt yönde çalışır. Fren ve top sürüşünde kollar denge için açılır.
    const swing = character * (style?.arm ?? 0) + moving * (0.055 + 0.073 * sprint + 0.105 * drive);
    const spread =
      character * (style?.width ?? 0) +
      moving * (0.016 + 0.22 * brake + 0.052 * carrying + Math.abs(tilt) * 0.4);
    for (const sign of [1, -1]) {
      const end = sign === 1 ? "_l" : "_r";
      const pump = sign * Math.cos(beat);
      // Öndeki dizin karşı kolu göğse yaklaşır. Dirsek omuzdan sonra açılır.
      const armBeat = sign * Math.cos(beat - 0.22);
      const strideDrive = moving * sprint * (1 - brake);
      const forwardArm = 0.5 - 0.5 * armBeat;
      // İtişten sonra topuk kalçaya toplanır. Diz öne geçerken
      // baldır tekrar açılır. Basış ve top dokunuşunda ek katman yok.
      const recover =
        moving *
        sprint *
        (1 - brake) *
        (1 - carrying) *
        ramp(0.08, 0.95, -sign * Math.cos(beat - 0.52));
      if (recover > 0) {
        add("thigh" + end, -0.08 * recover, 0, 0);
        add("calf" + end, 0.21 * recover, 0, 0);
        add("foot" + end, -0.09 * recover, 0, 0);
      }
      // Hızlanırken serbest diz yukarı çıkar. Frenlemede ön ayak
      // uzanır, yükü alan bacak bükülür ve ağırlık merkezi alçalır.
      const front = (1 + pump) * 0.5;
      const lift = character * front ** 2 * (style?.knee ?? 0);
      // Serbest diz yükselir, incik gecikerek öne açılır.
      const swingKnee = strideDrive * (1 - carrying) * ramp(0.05, 1, sign * Math.cos(beat + 0.97));
      add("thigh" + end, -0.145 * swingKnee, 0, 0);
      add("calf" + end, 0.18 * swingKnee, 0, 0);
      add("foot" + end, -0.065 * swingKnee, 0, 0);
      const knee = lift + moving * (drive * 0.23 * front + brake * (0.14 + 0.23 * front));
      const hip =
        lift * 0.88 + moving * (drive * (0.33 * front - 0.12) + brake * (0.09 + 0.21 * front));
      if (knee > 0.001) {
        add("thigh" + end, -hip, 0, -sign * brake * 0.08 * moving);
        add("calf" + end, knee, 0, 0);
        add("foot" + end, hip - knee, 0, 0);
      }
      // Topu süren diz, savrulan koşu bacağına göre daha erken açılır.
      // Bileği içeri çevirip ayağın üstüyle topa dokun.
      const tap =
        carrying * moving * ramp(0.46, 0.98, sign * Math.cos(beat + 0.38)) * (1 - 0.7 * braking);
      if (tap > 0) {
        bend("thigh" + end, tap, -0.89 - 0.13 * sprint, 0, sign * 0.035);
        bend("calf" + end, tap, 0.29);
        bend("foot" + end, tap, 0.57 + 0.16 * sprint, -sign * 0.19 + 0.15 * cut);
      }
      // Son iki adımda ön bacak topuğuyla karşılar, arka bacak
      // gövdenin altına gelir. Aynı anda iki dizi birden kilitleme.
      const brace = braking * forward;
      if (brace > 0.001) {
        const fold = 1.53 - 0.64 * front;
        const thigh = 0.51 + 0.36 * front;
        bend("thigh" + end, brace, -thigh, 0, -sign * 0.23);
        bend("calf" + end, brace, fold);
        bend("foot" + end, brace, thigh - fold - 0.17 * front, sign * 0.09);
      }
      add(
        "upperarm" + end,
        -armBeat * swing,
        -sign * (spread * 0.3 + forwardArm * 0.12 * strideDrive),
        sign * (spread + moving * 0.32 * Math.max(0, -sign * cut)),
      );
      add(
        "lowerarm" + end,
        swing * (0.6 + 0.4 * sign * Math.cos(beat - 0.38)) - strideDrive * 0.13 * forwardArm,
        0,
        0,
      );
      // Dirsek geride açılır, el göğse yükselirken kapanır. Dönüşte
      // denge için yana açılan özgün kol hareketini serbest bırak.
      const pumpWeight =
        (0.26 * moving + 0.39 * strideDrive) * (1 - Math.abs(tilt)) * (1 - 0.55 * brake);
      bend(
        "upperarm" + end,
        pumpWeight,
        -0.17 - (0.46 + 0.32 * sprint) * armBeat,
        0,
        -sign * (1.34 - spread * 0.48),
      );
      bend("lowerarm" + end, pumpWeight, 0.85 + 0.32 * sprint + 0.49 * forwardArm);
      // Parmakları avuç içine doğru gevşekçe topla. Serçe daha çok kıvrılır.
      const curl = moving * (0.5 + 0.43 * sprint) * (1 - 0.55 * brake);
      if (detailed)
        for (const digit of ["index", "middle", "ring", "pinky"]) {
          const flex = digit === "index" ? 0.8 : digit === "pinky" ? 1.18 : 1;
          bend(digit + "_01" + end, curl, 0.38 * flex);
          bend(digit + "_02" + end, curl, 0.62 * flex);
          bend(digit + "_03" + end, curl, 0.3 * flex);
        }
    }
    add(
      "spine_01",
      lean,
      twist + cut * 0.24 * moving,
      -tilt * 0.32 + 0.058 * moving * Math.cos(beat - 0.67),
    );
    add("spine_02", -lean * 0.12, twist * 0.36, 0.032 * moving * Math.cos(beat));
    body.position.y = -moving * (0.086 * brake + 0.018 * carrying);
    // Basışla kalça destek tarafına taşınır, göğüs karşı yönde dengeler.
    // Keskin dönüşte yük dış bacağa geçer. Göğüs dönüşü kalçayı izler.
    const load = moving * Math.cos(beat - 0.67);
    const support = moving * Math.sin(beat - 0.32);
    const counterLean = brake * 0.095 + Math.abs(cut) * 0.062;
    add("spine_02", counterLean * moving, -support * counterLean, -cut * brake * 0.075);
    add("pelvis", 0.055 * drive * moving, 0.11 * support * (drive + brake), -load * counterLean);
    body.position.z += moving * (0.055 * drive - 0.065 * brake);
    body.position.y -= moving * (0.028 * plant + 0.032 * brake);
    body.position.x = 0.058 * moving * cut + load * (0.047 - 0.019 * sprint);
    body.position.y -= moving * (0.019 + 0.032 * brake) * Math.cos(beat - 0.72) ** 2;
    const counter = twist * 0.38;
    add("pelvis", 0, -counter, -0.043 * load);
    add("spine_01", 0, counter, 0);
    // Kalça dönerken basan kramponun yönünü koru.
    add("thigh_l", 0, counter, 0);
    add("thigh_r", 0, counter, 0);
    body.position.z -= 0.115 * braking * forward;
    if (braking > 0.001) {
      add("spine_02", 0.24 * braking * forward, 0, 0);
      const base = body.position.y;
      ground(true);
      body.position.y = THREE.MathUtils.lerp(base, body.position.y, braking * forward);
    }
    const natural = nativeCadence
      ? ramp(1.18, 2.65, speed) *
        forward *
        (1 - 0.21 * braking) *
        (1 - 0.19 * carrying) *
        (1 - 0.12 * Math.abs(cut))
      : 0;
    if (natural > 0.001 && pelvisBone && body.parent) {
      const phase = (stride + 0.97) % 1;
      const length =
        (strideLength(speed) / nativeCadence) *
        (1 -
          0.14 * launch -
          0.095 * braking -
          0.15 * Math.abs(cut) -
          0.075 * fatigue -
          0.06 * carrying);
      const support = (0.77 + 0.04 * sprint) / length;
      const cycle = (phase * 2) % 1;
      const bounce = 0.5 - 0.5 * Math.cos((cycle - support) * Math.PI * 2);
      const transfer = Math.cos(2 * Math.PI * (phase - support * 0.5));
      const targetY =
        0.884 -
        0.02 * sprint +
        (0.077 + 0.024 * sprint) * bounce * (1 - 0.5 * brake) -
        0.145 * braking -
        0.093 * plant -
        0.054 * push;
      const hip = body.worldToLocal(pelvisBone.getWorldPosition(world));
      body.position.y += natural * (targetY - (body.position.y + hip.y));
      body.position.z +=
        natural * (-0.035 - 0.035 * drive - 0.105 * brake - hip.z - body.position.z);
      body.position.x += natural * (0.049 * transfer + 0.093 * cut - hip.x - body.position.x);
      // Diz ilerlediğinde karşı omuz gelir. Dirsek dönüşü, omuzdan gecikmeli.
      const angle = 2 * Math.PI * phase;
      const reach = Math.cos(angle + 0.64);
      const torso =
        0.06 +
        0.07 * sprint +
        0.23 * drive +
        0.24 * push -
        0.3 * brake +
        0.07 * fatigue +
        (style?.lean ?? 0);
      bend("spine_01", natural, torso, 0.18 * reach + cut * 0.29, 0.085 * transfer - 0.12 * cut);
      bend("spine_02", natural, 0.036, 0.09 * reach, -0.041 * transfer);
      bend("spine_03", natural, 0.025, -0.04 * reach, 0);
      bend("neck_01", natural, -0.74 * torso, gaze * 0.4 - 0.26 * reach, 0);
      for (const sign of [1, -1]) {
        const arm = armBones[sign === 1 ? 0 : 1];
        if (!arm) continue;
        const back = reach * sign;
        const power = 0.79 + 0.3 * sprint + (style?.arm ?? 0);
        const sweep = 0.39 + (power + 0.21 * push) * back * (1 - 0.32 * brake);
        const follow = sign * Math.cos(angle + 0.34);
        const spread =
          0.21 +
          0.43 * brake +
          0.36 * Math.abs(tilt) +
          0.22 * Math.max(0, sign * cut) +
          (style?.width ?? 0);
        aimArm(
          arm.shoulder,
          arm.elbow,
          body.parent,
          sign * spread,
          -Math.cos(sweep),
          -Math.sin(sweep),
          natural,
        );
        const forearm = 0.27 + 1.05 * follow - 0.085 * sprint;
        aimArm(
          arm.elbow,
          arm.hand,
          body.parent,
          -sign * (0.17 - 0.16 * back),
          -Math.sin(forearm),
          Math.cos(forearm),
          natural,
        );
      }
      feet.cycle(
        body.parent,
        phase,
        0.105 + 0.09 * brake + 0.044 * plant,
        length,
        sprint,
        natural,
        cut,
        braking,
        push,
      );
    }
    // Viraj ve frende gövdenin dönüşü basan ayağı da döndürmesin.
    const traction = Math.max(1 - natural, 0.85 * plant, 0.84 * braking, 0.48 * launch);
    if (traction > 0.02)
      feet.plant(traction * Math.max(braking, ramp(0.35, 1.4, speed)) * forward, speed);
    else feet.release();
    add(
      "neck_01",
      -0.65 * lean + fatigue * moving * 0.1,
      moving * THREE.MathUtils.clamp(gaze, -0.58, 0.58) - 1.36 * twist + moving * cut * 0.17,
      tilt * 0.52,
    );
  }
  // Topu karşılayan savunmacı kısa, çapraz adımlarla geriler. Basan ayağın
  // gövdeye göre hızı koşu yönünün tersine, öteki diz yerden kalkar.
  function jockey(phase: number, speed: number, relative: number, weight: number) {
    if (weight <= 0.001) return;
    feet.release();
    const beat = phase * Math.PI * 2;
    const amplitude = 0.32 * ramp(0, 2.5, speed);
    for (const sign of [1, -1]) {
      const foot = sign === 1 ? "_l" : "_r";
      const lift = Math.max(0, sign * Math.sin(beat)) * ramp(0, 1, speed);
      const sweep = -sign * amplitude * Math.cos(beat);
      const bendKnee = 0.56 + 0.39 * lift;
      const hip = 0.5 * bendKnee + sweep * Math.cos(relative);
      const side = 0.21 + sign * sweep * 0.5 * Math.sin(relative);
      bend("thigh" + foot, weight, -hip, 0, -sign * side);
      bend("calf" + foot, weight, bendKnee);
      bend("foot" + foot, weight, hip - bendKnee, sign * 0.12);
    }
    const previousHeight = body.position.y;
    ground(true);
    body.position.y = THREE.MathUtils.lerp(previousHeight, body.position.y, weight);
  }
  function shuffle(phase: number, speed: number, lateral: number, ready: number) {
    const w = ready * ramp(0.08, 1, speed) * Math.abs(lateral);
    if (!w) return;
    for (const sign of [1, -1]) {
      const beat = phase * 2 * Math.PI;
      const foot = sign === 1 ? "l" : "r";
      const step = Math.max(0, sign * Math.sin(beat));
      bend(
        "thigh_" + foot,
        w,
        -0.45 - 0.18 * step,
        0,
        -sign * (0.17 + 0.16 * Math.cos(beat) * lateral),
      );
      bend("calf_" + foot, w, 0.9 + 0.31 * step);
      bend("foot_" + foot, w, -0.45 - 0.13 * step);
    }
    ground(true);
  }
  // Son adım, gerilme, kalçanın çözülmesi, dizin açılması ve vuruşun devamı.
  // Tüm açılar eklemin bağlanma pozuna göre radyan, saat top temasına göre.
  function drive(
    a: ClipAction,
    phase: number,
    style?: ReturnType<typeof runningStyle>,
    fatigue = 0,
  ) {
    const plan = a.technique;
    const hurry = plan?.hurry ?? 0,
      run = plan?.run ?? 0;
    const inside = plan?.inside ?? 0;
    const low = plan?.kind === "low" ? 1 : 0;
    const outside = plan?.kind === "outside" || plan?.kind === "trivela" ? 1 : 0;
    const reach = plan ? plan.back * (style?.cadence ?? 1) * (1 - 0.07 * fatigue) : 1;
    const carry = plan?.follow ?? 1;
    const foot = a.kick?.foot ?? -1;
    const power = a.kick?.power ?? 0.78;
    const sharp = ramp(0.55, 1, power);
    const elevation = THREE.MathUtils.clamp(a.drive?.angle ?? 0.15, 0, 0.46);
    const lead = Math.max(0.56, ACTION_LEAD[a.kind]);
    const w = ramp(-lead, -lead * 0.48, phase) * (1 - ramp(0.18, 0.48, phase));
    const coil = ramp(-0.49 + 0.105 * hurry, -0.195 + 0.03 * hurry, phase);
    const step = Math.sin(coil * Math.PI);
    const recover = ramp(0.11, 0.34, phase);
    const hips = ramp(-0.235 + 0.042 * hurry, 0.09, phase);
    const swing = ramp(-0.175 - 0.025 * (1 - sharp) + 0.024 * hurry, 0.049, phase);
    // Leğen kemiği döndükten sonra alt bacak kamçı gibi açılır.
    const whip = ramp(-0.108 + 0.018 * sharp, 0.023, phase);
    const follow = ramp(0.014, 0.143, phase);
    const finish = ramp(0.13, 0.37, phase);
    const chest = ramp(-0.16 + 0.03 * hurry, 0.145, phase);
    const wind = (0.18 + 0.14 * sharp) * coil * reach;
    const open = ramp(-0.225, -0.035, phase) * (1 - ramp(0.075, 0.28, phase));
    const load = ramp(-0.35, -0.11, phase) * (1 - ramp(-0.04, 0.19, phase));
    // Basışta yükü alan diz, ayak hızlanırken açılır. Vuran taraftaki
    // kalça hafifçe yükselir, diz temas boyunca topun üzerinde kalır.
    const plant = plan ? ramp(-0.38, -0.19, phase) * (1 - ramp(0.06, 0.29, phase)) : 0;
    const extend = plan ? ramp(-0.145, -0.014, phase) * (1 - ramp(0.095, 0.28, phase)) : 0;
    const twist =
      foot * (wind - (wind + 0.3 * carry) * hips + (0.205 * inside - 0.07 * outside) * open);
    bend(
      "pelvis",
      w,
      0.035 * coil,
      twist,
      foot * (plant * 0.07 + extend * (0.159 - 0.08 * inside) - 0.045 - 0.042 * hips),
    );
    // En geride kalça açılır, topuk kalçaya yaklaşır. Temasta ayak
    // bileği kilitli, vuruşu izleyen adımda diz yeniden bükülür.
    const thigh =
      THREE.MathUtils.lerp(
        0.24 - (0.76 + 0.24 * sharp) * coil * reach,
        0.79 + 0.12 * sharp - 0.12 * inside,
        swing,
      ) +
      (0.27 + 0.26 * sharp + 0.42 * elevation) * follow * carry -
      (0.46 + 0.46 * carry) * finish;
    const knee =
      THREE.MathUtils.lerp(
        0.46 + (1.0 + 0.35 * sharp) * coil * reach,
        0.135 + 0.12 * inside,
        whip,
      ) +
      (0.32 + 0.32 * (1 - carry)) * follow +
      0.26 * finish;
    for (const sign of [1, -1]) {
      const end = sign === 1 ? "_l" : "_r";
      const hit = sign === foot;

      const sink = plan ? (0.06 + 0.045 * run + 0.05 * hurry) * load : 0;
      const support =
        0.56 + sink + 0.2 * step - 0.115 * plant - 0.06 * extend - 0.18 * hips - 0.43 * recover;
      const flex =
        0.78 +
        1.7 * sink +
        0.38 * step -
        0.225 * plant -
        0.109 * extend -
        0.22 * hips +
        0.29 * recover;
      bend(
        "thigh" + end,
        w,
        hit ? -thigh : -support,
        hit ? -foot * (0.46 * inside - 0.16 * outside) * open : foot * 0.09,
        hit
          ? foot *
              (plan
                ? -0.21 -
                  0.16 * inside * open -
                  0.18 * coil * (1 - swing) +
                  (0.26 + 0.12 * inside - 0.16 * outside) * follow
                : 0.21 - 0.3 * follow)
          : -sign * (0.16 - 0.075 * plant),
      );
      bend("calf" + end, w, hit ? knee : flex);
      bend(
        "foot" + end,
        w,
        hit
          ? 0.25 + 0.43 * swing - 0.32 * follow - 0.28 * elevation - 0.39 * finish
          : support - flex + 0.63 * recover,
        hit ? (plan ? -foot * plan.opening * 0.4 * open : -sign * 0.16) : sign * 0.06,
      );
      const spread = plan ? (1.08 + 0.28 * (style?.arm ?? 0) + 0.16 * run) * reach : 1;
      const counter =
        (0.53 + 0.37 * sharp) * coil * spread - (0.71 + 0.65 * carry) * chest + 0.29 * finish;
      const balance = plant * (1 - chest);
      bend(
        "upperarm" + end,
        w,
        (hit ? -counter : counter) + 0.12 + (hit ? 0.21 : -0.6) * balance,
        0,
        -sign *
          (hit
            ? 1.05 - (plan ? 0.52 : 0.33) * follow * (1 - finish) - 0.2 * balance
            : 0.9 -
              0.88 * coil * spread +
              0.77 * chest -
              (plan ? 0.21 * load + 0.12 * balance : 0)),
      );
      bend("lowerarm" + end, w, hit ? 0.5 + 0.36 * chest : 0.39 + 0.29 * coil - 0.35 * balance);
    }
    // Yerden şutta göğüs topun üzerine kapanır, yükselen şutta biraz daha dik kalır.
    const lean =
      0.19 -
      0.14 * coil * reach +
      0.09 * plant +
      (0.3 + 0.2 * carry) * chest -
      0.43 * elevation -
      0.23 * finish +
      (0.12 * low + 0.065 * run) * load +
      (plan?.lean ?? 0) * plant;
    // Karşı omuz gerilme sırasında vuran kalçadan uzaklaşır. Göğüs
    // kalçayı izlerken denge kolu geriye, diğer kol öne gelir.
    const coilAngle = plan ? (0.69 + 0.11 * (style?.shoulder ?? 1)) * reach : 0.64;
    const shoulders = plan
      ? foot * (0.22 * coilAngle * coil - (0.22 * coilAngle + 0.56 * carry) * chest + 0.18 * finish)
      : foot * (-coilAngle * coil + (coilAngle + 0.44 * carry) * chest - 0.16 * finish);
    bend(
      "spine_01",
      w,
      lean,
      shoulders * 0.71,
      foot *
        ((plan ? 0.08 : 0.2) * coil +
          0.115 * plant -
          (plan ? 0.16 : 0.31) * chest +
          0.1 * (plan?.bank ?? 0) * load +
          (plan?.tilt ?? 0) * plant -
          0.085 * extend),
    );
    bend("spine_02", w, 0.06, shoulders * 0.29, -foot * 0.045);
    bend("neck_01", w, 0.31 - lean * 0.72 - 0.39 * chest, -twist - shoulders, 0);
    // Destek tarafındaki el açılır, savuruş bitince gövdeye döner.
    const balanceHand = foot === 1 ? "_r" : "_l";
    bend(
      "hand" + balanceHand,
      w,
      0.28 * coil - 0.42 * follow,
      foot * 0.34 * coil,
      -foot * 0.26 * chest,
    );
    bend("lowerarm" + balanceHand, w * 0.54, 0.32 + 0.72 * chest - 0.28 * finish);
    if (plan && a.stance && !a.approachPlan)
      feet.support(
        foot,
        a.stance.yaw - foot * (0.095 + 0.14 * Math.abs(a.stance.approach)),
        w * ramp(-0.34, -0.19, phase) * (1 - ramp(0.1, 0.26, phase)),
      );
    if (!a.approachPlan) ground(true);
  }

  // Oyuncunun konumu destek ayak parmağına göre düzeltildikten sonra
  // diz ve bileği topa çöz. Temasta topu çekmek yerine krampon yetişir.
  function meetBall(a: ClipAction, phase: number, planted = false) {
    const stance = a.stance;
    if (!stance) return;
    const { height: rise, hold } = a.technique ? followArc(a.technique) : { height: 0, hold: 0 };
    const w = a.technique
      ? ramp(-0.153, -0.075, phase) * (1 - ramp(0.053 + hold, 0.152 + hold, phase))
      : ramp(-0.105, -0.052, phase) * (1 - ramp(0.049, 0.122, phase));
    if (!w && !a.technique) return;
    const foot = a.kick?.foot ?? -1;
    if (a.pass && passes.leg(a, phase)) return;
    const pass = a.kind === "kick";
    const power = a.kick?.power ?? 0.78;
    const base = joints.get(foot === 1 ? "ball_r" : "ball_l")?.bone;
    if (base && !planted) body.position.y += (0.026 - base.getWorldPosition(world).y) * w;
    // Kramponun burnu ayak parmağı kemiğinden yaklaşık 8,5 cm
    // ileridedir. Gelen bacağı topa kadar çöz, top ayrılınca hızını
    // topun çıkış hızıyla sınırla. Kısa şutta ayak topun içinden geçmesin.
    const path = a.drive;
    const speed = path ? Math.hypot(path.dx, path.dz) / (path.end - path.release) : 15;
    const back = Math.min(0, phase + IMPACT);
    const through = Math.max(0, phase - IMPACT);
    const contact = THREE.MathUtils.clamp(phase / IMPACT, -1, 1);
    const plan = a.technique;
    if (plan) {
      const wind = ramp(-0.34, -0.192, phase) * (1 - ramp(-0.146, -0.078, phase));
      feet.chamber(
        foot,
        stance.yaw,
        stance.x,
        stance.z,
        0.132 + 0.118 * plan.back,
        0.48 + 0.4 * power * plan.back,
        0.65 + (planted ? 0.22 : 0.18) * plan.back,
        wind,
      );
      const lock = ramp(-0.18, -0.06, phase) * (1 - ramp(0.055 + hold, 0.18 + hold, phase));
      // Dairesel salınımın en gerisinde yatay hareket yavaşlar.
      const arc = Math.sin(Math.min(1.52, -back * 19));
      const exit = Math.sin(Math.min(1.52, through * (16.5 - 60 * hold)));
      const travel =
        -arc * (0.51 + 0.19 * power) * plan.back +
        exit * Math.min(0.79 * plan.follow, 0.052 * speed);
      if (
        lock <= 0 ||
        feet.impact(
          foot,
          plan,
          stance.yaw,
          stance.x,
          stance.z,
          foot * plan.wrap * (arc * 0.046 - exit * 0.037),
          0.53 * arc ** 2 * plan.back + (0.87 * exit ** 2 + 0.13 * exit) * rise,
          travel + 0.002 * contact,
          w,
          lock,
        )
      )
        return;
    }
    if (a.kind === "kickLong" && !a.target) {
      const wind = Math.sin(Math.min(1.45, -back * 17));
      const follow = Math.sin(Math.min(1.45, through * 13));
      if (
        feet.impact(
          foot,
          laces,
          stance.yaw,
          stance.x,
          stance.z,
          foot * 0.06 * (wind - follow),
          0.42 * wind * wind + 0.38 * follow * follow,
          -0.56 * wind + 0.48 * follow,
          w,
          w,
        )
      )
        return;
    }
    if (pass && (a.kick?.pass || a.passTarget !== undefined)) {
      // İç yüzü pas hattına aç. Tek dokunuşta ayak geriye az gider,
      // duvar pasında top çıktıktan sonra diz daha erken toparlanır.
      const quick = a.kick?.pass === "first";
      const compact = quick || a.kick?.pass === "return";
      const travel =
        back * (quick ? 4 : 6.3) + through * Math.min(compact ? 4.5 : 6.5, 0.65 * speed);
      if (
        feet.impact(
          foot,
          { kind: "placed", opening: 1.024, pitch: 0.18 },
          stance.yaw,
          stance.x,
          stance.z,
          -foot * 0.5 * (back + through),
          (quick ? 24 : 42) * back ** 2 + 16 * through ** 2,
          travel + 0.002 * contact,
          w,
          w,
        )
      )
        return;
    }
    const swing =
      back * (pass ? 8 : 13 + 5 * power) + through * Math.min(pass ? 7 : 13, 0.7 * speed);
    const dz = -0.196 + swing + 0.002 * contact;
    const dx = foot * (0.018 - 1.15 * (back + through) - 0.006 * contact);
    const y = 0.094 + 129 * back ** 2 + 96 * through ** 2 + 0.44 * through + 0.003 * contact;
    const sin = Math.sin(stance.yaw),
      cos = Math.cos(stance.yaw);
    feet.strike(foot, stance.x + dz * sin + dx * cos, y, stance.z + dz * cos - dx * sin, w);
  }
  function kick(kind: ActionKind, elapsed: number, duration: number, contact?: ClipAction["kick"]) {
    const lead = ACTION_LEAD[kind];
    const p = elapsed - lead;
    const foot = contact?.foot ?? -1;
    const short = kind === "kick" || kind === "keeperPass";
    const quick = contact?.pass === "first";
    const power =
      (quick ? 0.34 : contact?.pass === "return" ? 0.44 : short ? 0.56 : 1) * (contact?.power ?? 1);
    const volley = kind === "volley" ? Math.min(1, Math.max(0.38, contact?.height ?? 0.65)) : 0;
    // Destek bacağı önce yük alır. Kalça öne döndükten sonra diz açılır.
    const weight = ramp(0, lead * 0.64, elapsed) * (1 - ramp(0.11, duration - lead, p));
    const load = ramp(0, lead * 0.54, elapsed);
    const hard = kind === "strike" || kind === "penaltyKick" ? ramp(0.72, 1, power) : 0;
    const swing = ramp(-lead * (0.48 - 0.1 * hard), 0.025, p);
    const snap = ramp(-lead * (0.28 - 0.07 * hard), 0.012, p);
    const follow = ramp(0, 0.14, p);
    const drive = kind === "strike" || kind === "penaltyKick" ? power : 0;
    // Önce kalça döner, omuzlar ve denge kolu vuruşun ardından kapanır.
    const pelvis = ramp(-0.19, 0.055, p);
    const finish = ramp(-0.02, 0.16, p);
    bend("pelvis", weight * drive, 0, foot * (0.18 - 0.46 * pelvis), -foot * 0.052);
    const hip =
      THREE.MathUtils.lerp(
        -(quick ? 0.23 : 0.54 + 0.16 * hard) * load,
        0.51 + 0.26 * power + 0.67 * volley,
        swing,
      ) +
      (0.36 + 0.17 * hard) * follow * power;
    const knee = (1 - snap) * (1.29 + 0.19 * hard) * power + 0.14 + 0.27 * follow;
    const twist = foot * (1 - 2 * swing) * power;
    for (const sign of [1, -1]) {
      const suffix = sign === 1 ? "_l" : "_r";
      const active = sign === foot;
      bend(
        "thigh" + suffix,
        weight,
        active ? -hip : -0.2 - 0.14 * (1 - swing),
        0,
        -sign * (active ? 0.08 + 0.16 * volley : 0.06),
      );
      bend("calf" + suffix, weight, active ? knee : 0.32 + 0.3 * (1 - swing) + 0.15 * follow);
      bend(
        "foot" + suffix,
        weight,
        active ? 0.36 * power + 0.22 * volley : -0.18,
        active ? sign * (contact?.pass ? 0.58 : 0.2 * (1 - power)) : 0,
      );
      bend(
        "upperarm" + suffix,
        weight,
        sign * twist * 0.52 + drive * (active ? 0.26 : -0.23) * (1 - 2 * finish),
        0,
        -sign * (active ? 1.03 : 0.93 - 0.46 * power),
      );
      bend("lowerarm" + suffix, weight, 0.34 + 0.25 * power);
    }
    bend(
      "spine_01",
      weight,
      0.12 + 0.12 * hard * swing + 0.16 * follow * power - 0.23 * volley,
      0.36 * twist + drive * foot * 0.14 * (1 - finish),
      foot * (0.09 + 0.21 * volley),
    );
    // Gözler temas öncesi topu arar, vuruştan sonra hedefe geri döner.
    bend("neck_01", weight, -0.1 + 0.34 * load * (1 - finish), -0.2 * twist);
    bend(
      "spine_02",
      weight,
      0.12 * load * (1 - finish),
      -0.23 * twist,
      foot * 0.095 * (1 - follow),
    );
    bend(foot === 1 ? "hand_r" : "hand_l", weight, -0.28, 0.18 * foot, 0.22 * foot);
    body.position.x = -foot * (0.08 + 0.045 * drive) * weight * (1 - 0.65 * follow);
    body.position.z = drive * weight * ((0.18 + 0.15 * hard) * finish - 0.07 * (1 - pelvis));
    ground(true);
  }

  // Top ayaktayken geniş ve alçak bekle. Küçük bir son adımla
  // ağırlığı iki tabana dağıt, vuruş yönünü önceden ele verme.
  function closeDown(weight: number, step: number, approach = true) {
    for (const sign of [1, -1]) {
      const suffix = sign === 1 ? "_l" : "_r";
      const load = approach ? weight * (1 - weight) * 4 : 0;
      const lift = Math.max(0, sign * Math.sin(2 * Math.PI * weight)) * load;
      bend("thigh" + suffix, weight, -0.66 - 0.16 * load - 0.3 * lift, 0, -sign * 0.32);
      bend("calf" + suffix, weight, 1.22 + 0.18 * load + 0.36 * lift);
      bend("foot" + suffix, weight, -0.56, sign * 0.1);
      bend("upperarm" + suffix, weight, 0.51, 0, -sign * 0.46);
      bend("lowerarm" + suffix, weight, 0.67);
    }
    bend("spine_01", weight, 0.42);
    bend("neck_01", weight, -0.28);
    body.position.z = step * weight;
    ground(true);
    body.position.y *= weight;
  }
  // Omuzdan ele giden doğrultuyu hedefe çevir. Dirsek açısı ve kol boyu
  // korunur. Her iki vektör de omuzun üst ekleminin yerel uzayındadır.
  const aim = new THREE.Vector3(),
    arm = new THREE.Vector3();
  function reachGlove(suffix: string, lateral: number, height: number, depth: number, w: number) {
    const shoulder = joints.get("upperarm_" + suffix)?.bone;
    const wrist = joints.get("hand_" + suffix)?.bone;
    if (!shoulder?.parent || !wrist || !body.parent || w <= 0) return;
    wrist.getWorldPosition(arm);
    body.parent.localToWorld(aim.set(lateral, height, depth));
    shoulder.parent.worldToLocal(arm).sub(shoulder.position);
    shoulder.parent.worldToLocal(aim).sub(shoulder.position);
    if (aim.lengthSq() < 0.01 || arm.lengthSq() < 0.01) return;
    target.setFromUnitVectors(arm.normalize(), aim.normalize()).multiply(shoulder.quaternion);
    shoulder.quaternion.slerp(target, w);
  }
  // İki kurtarış üst üste geldiğinde sadece ilk pozun etkilediği
  // eklemleri sakla. Ara karede iki hedef arasında en kısa dönüşü kullan.
  const saved: string[] = [];
  const origin = new THREE.Vector3();
  let roll = 0;
  // Vuruşa girerken küçük çift ayak sıçraması. Topun gideceği köşeyi
  // kullanmadan iki ayağı aç, temas anında yere basıp kalçayı yükle.
  function splitStep(age: number, penalty: boolean, weight: number) {
    if (weight < 0.001) return;
    const load = ramp(-0.19, 0.015, age);
    const hop = Math.max(0, 1 - ((age + 0.145) / 0.118) ** 2);
    // Penaltıda tek ayak sırayla boşalır. Topun seçilmiş yönü kullanılmaz.
    const beat = Math.sin((age + 0.23) * 7.4);
    const shift = penalty ? 0.39 * beat * (1 - load) : 0;
    for (const sign of [-1, 1]) {
      const suffix = sign > 0 ? "_l" : "_r";
      const bendKnee =
        0.29 +
        0.41 * load -
        0.11 * hop +
        0.38 * shift * sign +
        (penalty ? 0.14 * Math.max(0, -beat * sign) * (1 - load) : 0);
      bend("thigh" + suffix, weight, -bendKnee, 0, -sign * (0.16 + 0.24 * load));
      bend("calf" + suffix, weight, 1.83 * bendKnee);
      bend("foot" + suffix, weight, -0.8 * bendKnee, sign * 0.2);
      const arm = armBones[sign > 0 ? 0 : 1];
      if (arm && body.parent) {
        aimArm(
          arm.shoulder,
          arm.elbow,
          body.parent,
          sign * (penalty ? 1.23 : 0.78),
          (penalty ? 0.42 + 0.42 * Math.cos(age * 8.2 + sign * 0.7) : -0.32) - 0.69 * load,
          0.19,
          weight,
        );
        aimArm(
          arm.elbow,
          arm.hand,
          body.parent,
          sign * 0.33,
          (penalty ? 0.95 : 0.24) + 0.38 * load,
          0.86,
          weight,
        );
      }
    }
    bend("spine_01", weight, 0.18 + 0.26 * load, 0, shift);
    bend("neck_01", weight, -0.24 - 0.18 * load);
    const baseline = body.position.y;
    ground(true);
    body.position.y = THREE.MathUtils.lerp(baseline, body.position.y + hop * 0.053, weight);
    body.position.x += weight * shift;
  }
  // Aynı gol, canlı yayında ve tekrarında aynı tepkiye yol açar.
  function followNet(age: number, side: number) {
    // Yerdeki kaleci de topun gidişini izler. El ve bacak IK hedeflerine dokunma.
    const w = ramp(0.1, 0.45, age) * (1 - ramp(0.78, 1.31, age));
    bend("neck_01", w, -0.09, 0.43 * side, -0.07 * side);
  }
  function afterGoal(age: number, variant: number, side: number) {
    const g = body.parent;
    const w = ramp(0.78, 1.32, age) * (1 - ramp(2.43, 3.18, age));
    if (!g || !w) return;
    if (variant === 3) {
      bend("spine_01", w, 0.2, -0.11 * side);
      bend("neck_01", w, 0.32, side * (0.12 + 0.19 * Math.sin(7 * age)));
      return;
    }
    const bow = variant === 0,
      handsOnHead = variant === 1;
    bend("spine_01", w, bow ? 0.85 : handsOnHead ? -0.19 : 0.03, side * (bow ? 0.06 : 0.36));
    bend("neck_01", w, bow ? 0.36 : handsOnHead ? -0.32 : 0.02, side * (bow ? 0.1 : 0.5));
    for (const sign of [-1, 1]) {
      const arm = armBones[sign > 0 ? 0 : 1];
      if (!arm) continue;
      const end = sign > 0 ? "_l" : "_r";
      if (bow) {
        bend("thigh" + end, w, -0.56, 0, -sign * 0.38);
        bend("calf" + end, w, 0.93);
        bend("foot" + end, w, -0.37);
      }
      const lift = 0.2 * Math.sin(age * 6 + sign);
      aimArm(
        arm.shoulder,
        arm.elbow,
        g,
        sign * (bow ? 0.25 : 0.92),
        bow ? -1 : handsOnHead ? 0.68 : -0.14 + lift,
        bow ? 0.16 : 0.52,
        w,
      );
      aimArm(
        arm.elbow,
        arm.hand,
        g,
        sign * (bow ? -0.17 : handsOnHead ? -0.87 : 0.7),
        bow ? -1 : handsOnHead ? 0.37 : 0.48 + lift,
        handsOnHead ? -0.46 : 0.46,
        w,
      );
      bend("hand" + end, w, handsOnHead ? -0.4 : 0.23, sign * 0.44);
    }
    const before = body.position.y;
    ground(true);
    body.position.y = THREE.MathUtils.lerp(before, body.position.y, w);
  }

  function captureSave() {
    saved.length = 0;
    for (const name of active) {
      const j = joints.get(name)!;
      (j.saved ??= new THREE.Quaternion()).copy(j.bone.quaternion);
      saved.push(name);
    }
    origin.copy(body.position);
    roll = body.rotation.z;
    clear();
  }
  function blendSave(weight: number) {
    for (const name of saved) {
      remember(name);
      const j = joints.get(name)!;
      j.bone.quaternion.slerp(j.saved!, 1 - weight);
    }
    body.position.lerp(origin, 1 - weight);
    body.rotation.z = THREE.MathUtils.lerp(roll, body.rotation.z, weight);
    ground(false);
  }
  function trackShot(read: NonNullable<ClipAction["read"]>, side: number, weight: number) {
    // Uzak şutta kaleci ilk adımı topun çıkış yönüne atar. Sert
    // falsoda bu yüklenme uçuşun sonundaki düzeltmeye yer bırakır.
    const w = weight * read.preload;
    if (w <= 0) return;
    const shift = side * (0.65 + 0.5 * read.adjust);
    for (const sign of [1, -1]) {
      const end = sign === 1 ? "_l" : "_r";
      bend("thigh" + end, w, -0.46 - 0.08 * read.angle, 0, -sign * 0.31 + 0.09 * shift);
      bend("calf" + end, w, 0.94 + 0.13 * read.angle - 0.1 * shift * sign);
      bend("foot" + end, w, -0.48, sign * 0.09);
      bend("upperarm" + end, w, 0.39, 0, -sign * 0.59);
      bend("lowerarm" + end, w, 0.6);
    }
    bend("spine_01", w, 0.35, 0, -shift * 0.11);
    bend("neck_01", w, -0.25);
    body.position.x += w * 0.105 * shift;
    const previous = body.position.y;
    ground(true);
    body.position.y = THREE.MathUtils.lerp(previous, body.position.y, w);
  }

  // Gövde koridorunda yana uçma. Alçak şutta açık tabanlar
  // arasındaki boşluğu dizleriyle kapatmaya çalışır. Göğüs ve üstünde
  // eldivenler top geçtikten sonra kapanır, top ele bağlanmaz.
  function lateBlock(
    elapsed: number,
    duration: number,
    side: number,
    offset: number,
    height: number,
  ) {
    const lead = ACTION_LEAD.concede;
    const age = elapsed - lead;
    const recover = 1 - ramp(0.36, duration - lead, age);
    const ready = ramp(0, 0.135, elapsed) * recover;
    const low = 1 - ramp(0.46, 1.06, height);
    const top = ramp(1.38, 2.08, height);
    const close = ramp(-0.105, 0.18, age);
    const drop = ramp(-0.16, 0.2, age) * recover;
    const shift = side * Math.min(offset, 0.74);
    const reach = ramp(-0.2, 0.09, age) * recover;
    const dip = (0.27 + 0.29 * low - 0.21 * top) * drop;
    body.position.x = shift * (0.14 * reach + 0.17 * close * recover);
    body.position.z = 0.11 * drop;
    body.rotation.z = -shift * 0.29 * reach;
    for (const sign of [1, -1]) {
      const end = sign === 1 ? "_l" : "_r";
      const near = sign * shift;
      const knee = 0.82 + dip * 1.9 + low * 0.38 * close - 0.19 * near * reach;
      bend(
        "thigh" + end,
        ready,
        -knee * 0.54,
        sign * 0.14,
        -sign * (0.32 + 0.28 * low + 0.11 * near),
      );
      bend("calf" + end, ready, knee);
      bend("foot" + end, ready, -0.46 * knee, sign * 0.22);
      bend(
        "upperarm" + end,
        ready,
        0.68 + 0.52 * top - 0.45 * low,
        0,
        -sign * (0.55 + 0.35 * close),
      );
      bend("lowerarm" + end, ready, 0.33 + 0.34 * top - 0.16 * low);
    }
    bend("spine_01", ready, 0.2 + dip * 0.61 - 0.19 * top, shift * 0.25, -shift * 0.18);
    bend("neck_01", ready, -0.14 - dip * 0.33, shift * 0.28, shift * 0.18);
    ground(true);
    const width = 0.41 - 0.29 * close;
    const follow = ramp(0.13, 0.37, age);
    for (const sign of [1, -1])
      reachGlove(
        sign === 1 ? "l" : "r",
        shift * 0.86 + sign * width,
        Math.max(0.17, height + 0.37 * low * (1 - close) - 0.42 * follow),
        0.57 - 0.23 * follow,
        reach,
      );
    ground(false);
  }

  function save(
    kind: ActionKind,
    elapsed: number,
    duration: number,
    side: number,
    offset: number,
    height: number,
    fingertips = false,
    closing = 0,
    regrip = false,
    read?: ClipAction["read"],
    followUp = false,
    plan?: ClipAction["keeperPlan"],
    /** Topun temas anındaki yeri, kalecinin kendi ekseninde (m). */
    ball?: THREE.Vector3,
    miss?: ClipAction["missMove"],
  ) {
    const lead = ACTION_LEAD[kind];
    if (closing && elapsed < 0.15) closeDown(1 - ramp(0, 0.15, elapsed), 0, false);
    const track = read && !closing ? 1 - ramp(0, 0.14, elapsed) : 0;
    if (read && track) trackShot(read, side, track);
    const trackedShift = track ? body.position.x : 0;
    const style = plan?.style;
    const single =
      miss === "reach" ||
      (miss === "stretch" && offset > 1.8) ||
      style === "palm" ||
      style === "tip";
    const floorSave = style === "smother" || style === "collapse";
    const split = style === "split";
    const reflex = style === "reflex";
    if (plan) {
      side = plan.side;
      offset = plan.span;
      height += 0.11;
    }
    const failed = kind === "concede";
    if (failed && (offset < 0.82 || !side)) {
      lateBlock(elapsed, duration, side, offset, height);
      return;
    }
    const dive =
      failed ||
      single ||
      style === "collapse" ||
      (!plan && kind === "dive" && offset >= 0.65) ||
      (followUp && offset > 0.8);
    const load = ramp(0, 0.1, elapsed) * (1 - ramp(0.1, dive ? 0.275 : 0.2, elapsed));
    const correction = (read?.adjust ?? 0) * load;
    const reach =
      reflex || followUp
        ? ramp(0.025, lead - 0.04, elapsed)
        : ramp(0.08 + 0.032 * (read?.uncertainty ?? 0), lead, elapsed);
    const flight = THREE.MathUtils.clamp((elapsed - 0.09) / (lead - 0.09), 0, 1);
    // İkinci şutta uzun bir hazırlık yerine yere yakın, kısa itiş.
    const pushOff = flight * flight * (2.63 - 1.63 * flight);
    const second = followUp ? ramp(0, 0.09, elapsed) * (1 - ramp(lead, lead + 0.19, elapsed)) : 0;
    const high = THREE.MathUtils.clamp((height - 0.4) / 1.7, 0, 1);
    const lateralMiss = failed ? ramp(0.82, 1.8, offset) : 1;
    // Kalçanın uçuşu, eldivenin hedefe ulaşacağı anda kesintisiz devam eder.
    // İtişten sonra y(t) = y0 + v0*t - g*t²/2. Yerde yükü kalça ve önkol alır.
    const arc = diveArc(kind, offset, height, floorSave, miss);
    const airTime = elapsed - TAKEOFF;
    const hipHeight = 0.87 + arc.v0 * airTime - 4.905 * airTime * airTime;
    const hit = arc.hit;
    const age = elapsed - hit;
    const fall = THREE.MathUtils.clamp(
      (elapsed - lead) / (dive ? hit - lead : 0.28 + 0.16 * high),
      0,
      1,
    );
    const land = fall * fall * (1.65 - 0.65 * fall);
    const compression = dive ? ramp(-0.055, 0.07, age) * (1 - ramp(0.07, 0.26, age)) : 0;
    const up = ramp(dive ? hit + 0.115 : lead + 0.49, duration, elapsed);
    // Önce üst bacak katlanır, el destek alınca kalça öne döner.
    // Yerde kalan kaleci yan yatar: dizleri az çekilir, göğsü sahaya dönük kalır.
    const calm = Number.isFinite(duration) ? 1 : 0.4;
    const tuck = dive
      ? calm * ramp(-0.01, 0.33, age) * (1 - ramp(hit + 0.34, duration, elapsed))
      : 0;
    const brace = dive ? ramp(-0.22, 0.075, age) * (1 - up) : 0;
    const rollOver = dive ? calm * ramp(0.02, 0.3, age) * (1 - up) : 0;
    const weight = ramp(0, 0.1, elapsed) * (1 - up);
    const extend = reach * (1 - up);

    const block = split || (!plan && kind === "keeperBlock");
    const jump = !block && !dive && height > 1.4;
    const collect = !block && !dive;
    // Yerden gelen topu kepçelerken bir diz ikinci bariyeri kurar.
    const phase = elapsed - lead;
    const trap = regrip ? ramp(0.015, 0.19, phase) * (1 - ramp(0.22, 0.44, phase)) : 0;
    const low = collect ? 1 - ramp(0.16, 1.28, height) : 0;
    const scoop = 0.44 * trap + low * (1 - ramp(lead + 0.07, lead + 0.45, elapsed));
    const spring = collect ? ramp(1.4, 1.8, height) : 0;
    // Önce ağırlık itiş ayağına geçer, gövde uçuşta döner ve kalça yere iner.
    const tip =
      fingertips && dive
        ? ramp(0.08, lead, elapsed) * (1 - ramp(lead + 0.02, lead + 0.25, elapsed))
        : 0;
    // Dirsekten avuç içine, ardından ters taraftaki tabana yük aktar.
    // Dizler henüz bükülüyken omuzlar dikilmeye başlar.
    // `duration` sonsuzsa kaleci yerde kalır, kalkışı `standUp` çizer.
    const stays = !Number.isFinite(duration);
    const rise =
      dive && !failed && !stays ? ramp(0.245, 0.45, age) * (1 - ramp(0.46, 0.69, age)) : 0;
    const roll = dive
      ? -side *
        extend *
        (1 - 0.48 * rise) *
        THREE.MathUtils.lerp(
          (1.6 - 0.94 * high) * (0.64 + 0.36 * lateralMiss),
          1.5 + 0.08 * compression - 0.26 * rollOver,
          land,
        )
      : 0;
    // Kaleci direğe giden top için dış ayağından kuvvet alıp uzanır.
    // Gövde topa kadar gitmez. Kalan farkı omuz ve kollar kapatır.
    const push = dive ? arc.push : 0;
    // Yatay hız temasta kesilmez. Çimde sürtünmeyle kademeli olarak durur.
    const slideTime = Math.max(0, Math.min(elapsed, hit) - lead);
    const slide = slideTime + 0.092 * (1 - Math.exp(-Math.max(0, age) / 0.092));
    // İtişten sonra sıçrama tepeye yaklaşırken yavaşlar, inişte hızlanır.
    const jumpTime = (elapsed - lead) / (elapsed < lead ? lead - 0.1 : 0.26 + 0.08 * high);
    const airborne = Math.max(0, 1 - jumpTime ** 2);
    body.rotation.z = roll - 0.085 * side * correction;
    body.position.set(
      side * (push * (pushOff + 0.94 * slide) * (1 - up) + (dive ? 0.075 * load : 0)) +
        0.86 * Math.sin(roll) -
        side * 0.1 * tip,
      0,
      0.18 * extend + (dive ? (0.12 * land + 0.13 * rollOver) * (1 - up) : 0),
    );
    // Tutuşta dirsekler darbeyi emer, kaleci ağırlığını topun üstüne taşır.
    const gather = collect ? ramp(0, 0.24, phase - (regrip ? 0.19 : 0)) : 0;
    const absorb = gather * (1 - up);
    body.position.z += closing * (1 - ramp(0, lead, elapsed)) - 0.09 * absorb;
    // Yüksek top dönüşünde önce yakın taban, ardından denge ayağı yere gelir.
    const landing = jump ? spring * ramp(0.19, 0.4, phase) * (1 - ramp(0.47, 0.78, phase)) : 0;
    body.position.x += trackedShift + side * (landing * 0.073 + 0.095 * correction);
    body.position.z += (read?.angle ?? 0) * 0.11 * load;
    const bendKnee =
      0.25 * trap +
      ((dive ? 0.32 : 0.45) + 0.1 * (read?.angle ?? 0)) * load +
      0.12 * absorb +
      (jump ? 0.3 * land * (1 - up) : 0);
    for (const sign of [1, -1]) {
      const suffix = sign === 1 ? "l" : "r";
      const near = side === sign;
      const angle = dive
        ? near
          ? 1.43 + 0.12 * tip - 0.02 * brace - 0.86 * tuck
          : 1.49 - 1.33 * brace
        : block
          ? -0.44
          : -0.25 + 0.03 * spring + 0.12 * scoop;
      if (near && tip > 0) {
        bend("hand_" + suffix, tip, -0.19, 0, -sign * 0.11);
        for (const digit of ["index", "middle", "ring", "pinky"]) {
          for (const n of ["01", "02", "03"]) bend(digit + "_" + n + "_" + suffix, tip, 0, 0, 0);
        }
      }
      bend(
        "upperarm_" + suffix,
        dive && !near ? ramp(0.14, lead + 0.04, elapsed) * (1 - up) : extend,
        dive
          ? (near ? 0.24 - 0.14 * tip : 0.67) +
              (near ? 0.56 : 0.74) * brace +
              (near ? 0.38 : 0.18) * tuck
          : block
            ? 0.5
            : THREE.MathUtils.lerp(1.38 + 0.32 * spring - 0.58 * scoop, 1, gather),
        0,
        sign * angle,
      );
      bend(
        "lowerarm_" + suffix,
        extend,
        dive
          ? (near ? 0.12 : 0.39) + (near ? 0.84 : 0.55) * brace + 0.34 * compression
          : block
            ? 0.27
            : 0.68 - 0.44 * spring - 0.47 * scoop + 0.86 * gather,
      );
      bend(
        "thigh_" + suffix,
        weight,
        THREE.MathUtils.lerp(
          -0.48,
          dive
            ? near
              ? -0.06 - 0.27 * land
              : -0.94 - 0.27 * land - 0.26 * (1 - flight)
            : block
              ? -0.82
              : -0.45 + 0.31 * spring - (near ? 0.41 : 1.08) * low,
          reach,
        ) -
          bendKnee -
          tuck * (near ? 0.97 : 0.93) -
          landing * (near ? 0.19 : 0.42),
        0,
        -sign * (block ? 0.4 : 0.13) + (dive ? sign * (near ? 0.22 : 0.48) * land : 0),
      );
      bend(
        "calf_" + suffix,
        weight,
        THREE.MathUtils.lerp(
          0.9,
          dive
            ? near
              ? 0.19 + 0.48 * land
              : 1.49 - 0.48 * land + 0.63 * compression
            : block
              ? 1.5
              : 0.9 - 0.58 * spring + (near ? 1.64 : 1.56) * low,
          reach,
        ) +
          1.8 * bendKnee +
          tuck * (near ? 1.39 : 1.1) +
          landing * (near ? 0.24 : 0.55),
      );
    }
    bend(
      "spine_01",
      weight,
      dive
        ? 0.12 + 0.16 * land + 0.7 * tuck + 0.18 * compression
        : block
          ? 0.24
          : 0.29 - 0.34 * spring + 0.83 * scoop + 0.13 * absorb,
      dive ? side * (land * 0.27 + 0.43 * rollOver) : 0,
    );
    bend(
      "spine_02",
      weight * (scoop + compression + 0.4 * rollOver),
      0.22,
      dive ? -side * 0.22 : 0,
    );
    bend("neck_01", weight, -0.22 - 0.26 * scoop, 0, dive ? side * 0.28 * extend : 0);
    if (landing > 0) bend("spine_02", landing, 0.18, 0, side * 0.09);
    if (rise > 0) {
      bend("spine_01", rise, 0.66, -side * 0.27, side * 0.16);
      bend("neck_01", rise, -0.5, side * 0.19);
      for (const sign of [1, -1]) {
        const end = sign === 1 ? "_l" : "_r";
        const support = sign === side;
        const thigh = support ? 0.91 : 1.31;
        const knee = support ? 2.4 : 1.66;
        bend("thigh" + end, rise, -thigh, 0, -sign * 0.31);
        bend("calf" + end, rise, knee);
        bend("foot" + end, rise, thigh - knee + (support ? 0.44 : 0));
        bend("upperarm" + end, rise, support ? 0.82 : 0.31, 0, -sign * 0.52);
        bend("lowerarm" + end, rise, support ? 0.36 : 0.95);
      }
    }
    ground(true);
    if (dive) {
      const hip = joints.get("pelvis");
      if (hip) {
        const floor = hip.bone.getWorldPosition(world).y;
        const release = ramp(0.14, 0.21, elapsed) * (1 - ramp(hit + 0.1, hit + 0.32, elapsed));
        body.position.y +=
          Math.max(0, Math.max(0.285 - 0.059 * compression, hipHeight) - floor) * release;
      }
    }
    if (dive) {
      // Yük eldivenden dirseğe geçerken omuz, diz ve baş çimin altına inmesin.
      let lift = 0;
      for (const name of [
        "Head",
        "lowerarm_l",
        "lowerarm_r",
        "upperarm_l",
        "upperarm_r",
        "calf_l",
        "calf_r",
      ]) {
        const joint = joints.get(name);
        if (joint)
          lift = Math.max(
            lift,
            (name === "Head" ? 0.14 : 0.067) - joint.bone.getWorldPosition(world).y,
          );
      }
      body.position.y += lift;
    }
    if (block) {
      // Karşı karşıya kalınca top tarafındaki taban dışarı, ters diz
      // içeri kapanır. Göğüs topun arkasında, eller iki yanda kalır.
      const spread =
        extend * (1 - ramp(0.38, 1.02, height)) * (split ? 1 - ramp(0.09, 0.53, phase) : 1);
      const foot = side || 1;
      const near = foot > 0 ? "_l" : "_r",
        far = foot > 0 ? "_r" : "_l";
      bend("thigh" + near, spread, -1.06, 0.29 * foot, -1.01 * foot);
      bend("calf" + near, spread, 0.41);
      bend("foot" + near, spread, 0.31, 0.21 * foot);
      bend("thigh" + far, spread, -0.85, -0.31 * foot, 0.43 * foot);
      bend("calf" + far, spread, 2.32);
      bend("spine_01", spread, 0.45, foot * 0.16, -foot * 0.15);
      body.position.x += foot * spread * Math.min(0.23, offset * 0.41);
      body.position.z += spread * 0.16;
      ground(true);
    }
    if (split && body.parent) {
      // Kapanan ters diz bacak arasını, uzatılan taban kısa köşeyi örter.
      const w = extend * (1 - ramp(0.06, 0.37, phase));
      const leg = side > 0 ? "_l" : "_r";
      bend("thigh" + leg, w, -0.59, 0.28 * side, -side * (0.72 + 0.54 * Math.min(1, offset)));
      bend("calf" + leg, w, 0.19);
      bend("foot" + leg, w, 0.17, side * 0.27);
      bend("thigh" + (side > 0 ? "_r" : "_l"), w, -1.16, -0.18 * side, 0.5 * side);
      bend("calf" + (side > 0 ? "_r" : "_l"), w, 2.51);
      for (const sign of [1, -1]) {
        const arm = armBones[sign > 0 ? 0 : 1];
        if (!arm) continue;
        aimArm(arm.shoulder, arm.elbow, body.parent, sign, 0.24, 0.28, w);
        aimArm(arm.elbow, arm.hand, body.parent, sign, 0.48, 0.49, w);
      }
      ground(true);
    }
    if (dive && failed) {
      // Kısa kalan eldiven de vuruş yönünü izler. Top geçtikten sonra
      // yük inişte tekrar önkola aktarılır.
      const w = ramp(0.12, lead, elapsed) * (1 - ramp(lead + 0.05, lead + 0.26, elapsed));
      reachGlove(side === 1 ? "l" : "r", side * (offset - 0.11), height - 0.05, 0.38, w);
      // Uzak üst köşede ters kol geride kalarak gövdeyi dengeler.
      const trailing = armBones[side > 0 ? 1 : 0];
      const stretch = ramp(1.84, 2.49, offset) * ramp(0.42, 1.35, height);
      reachGlove(
        side === 1 ? "r" : "l",
        side * (offset - 0.37),
        height + 0.04,
        0.34,
        w * 0.9 * (1 - stretch),
      );
      if (trailing && body.parent && stretch) {
        aimArm(trailing.shoulder, trailing.elbow, body.parent, -side, -0.52, 0.1, w * stretch);
        aimArm(trailing.elbow, trailing.hand, body.parent, -side * 0.61, -0.37, 0.81, w * stretch);
      }
      ground(false);
    }
    if (dive && !failed) {
      const lock = ramp(0.15, lead, elapsed) * (1 - ramp(lead, lead + 0.21, elapsed));
      reachGlove(side === 1 ? "l" : "r", side * (offset - 0.08), height, 0.33, lock);
      reachGlove(
        side === 1 ? "r" : "l",
        side * (offset - 0.19),
        height + 0.11,
        0.44,
        lock * (single ? 0 : fingertips ? 0.84 : 1),
      );
      if (rise > 0) reachGlove(side === 1 ? "l" : "r", side * 0.49, 0.08, 0.56, rise);
      ground(false);
    }
    if (single && body.parent) {
      // Öndeki el topa giderken arka kol itişten geride kalır. Avuç
      // müdahalesinde bilek dışa döner, parmak ucunda kol düz kalır.
      const rear = armBones[side > 0 ? 1 : 0];
      const w = ramp(0.09, lead, elapsed) * (1 - ramp(0.02, 0.24, phase));
      if (rear) {
        aimArm(rear.shoulder, rear.elbow, body.parent, -side, -0.45, 0.21, w);
        aimArm(rear.elbow, rear.hand, body.parent, -side * 0.44, -0.28, 0.86, w);
      }
      const hitArm = armBones[side > 0 ? 0 : 1];
      if (hitArm) {
        const flick = ramp(-0.04, 0.09, phase);
        bend(
          hitArm.hand.name,
          w,
          style === "tip" ? -0.16 : 0.34 - 0.82 * flick,
          side * 0.36,
          -side * 0.24,
        );
        reachGlove(
          side > 0 ? "l" : "r",
          side * (offset - (fingertips ? 0.21 : 0.045) + 0.21 * flick),
          height + 0.31 * flick,
          0.33,
          w,
        );
      }
      ground(false);
    }
    // Tek elle çelmede arka el ön kolun yanına inip düşüşü karşılar.
    if ((fingertips || single) && dive && body.parent) {
      const rear = armBones[side > 0 ? 1 : 0];
      const brace =
        ramp(lead + 0.015, lead + 0.17, elapsed) * (1 - ramp(lead + 0.24, lead + 0.49, elapsed));
      if (rear && brace) {
        aimArm(rear.shoulder, rear.elbow, body.parent, side * 0.32, -0.61, 0.68, brace);
        aimArm(rear.elbow, rear.hand, body.parent, side * 0.54, -0.48, 0.6, brace);
        ground(false);
      }
    }
    if (second) {
      // Kalkışı bitirmeden, alttaki elden ve tek dizden yeniden it.
      const spring = second * (1 - ramp(-0.21, -0.015, elapsed - lead));
      const ankle = side > 0 ? "_r" : "_l";
      bend("thigh" + ankle, spring, -1.34, side * 0.29, side * 0.42);
      bend("calf" + ankle, spring, 2.31);
      reachGlove(side > 0 ? "r" : "l", -side * 0.44, 0.085, 0.5, spring);
      bend("spine_01", second * 0.75, 0.41, side * 0.16, 0);
      bend("neck_01", second, -0.34, side * 0.24);
      body.position.z += 0.16 * second;
      ground(false);
    }
    if (jump) {
      body.position.y +=
        spring * airborne * THREE.MathUtils.clamp(height - 1.45, 0, miss === "jump" ? 0.69 : 0.56);
      if (miss === "jump") {
        body.position.x += side * offset * 0.5 * airborne;
        bend("spine_02", airborne, -0.16, 0, -side * 0.07);
      }
    }
    if (collect) {
      const lock = ramp(0.14, lead, elapsed) * (1 - ramp(0, 0.25, phase - (regrip ? 0.19 : 0)));
      const depth = 0.7 + 0.11 * scoop - 0.14 * spring;
      for (const s of [-1, 1])
        reachGlove(
          s === 1 ? "l" : "r",
          s * 0.118 + side * Math.min(0.19, offset),
          height - trap * 0.39,
          depth - (regrip ? 0.14 * ramp(0, 0.06, phase) * (1 - ramp(0.06, 0.18, phase)) : 0),
          lock,
        );
      ground(false);
    }
    // İlk temastan sonra topu boşluğa bırakma. Önce elleri topun
    // etrafında kapat, dirsekleri kaburgalara doğru çek, sonra doğrul.
    if (plan && !single) {
      const tuck = ramp(0.015, 0.33, phase);
      const fold = ramp(-0.14, 0, phase) * (stays ? 1 : 1 - ramp(0.38, 0.66, phase));
      if (floorSave && fold) {
        bend("spine_02", fold, 0.38, side * 0.13);
        bend("neck_01", fold, -0.24, side * 0.16);
        if (style === "smother") {
          bend("thigh_" + (side > 0 ? "r" : "l"), fold, -1.38, 0, 0.27 * side);
          bend("calf_" + (side > 0 ? "r" : "l"), fold, 2.43);
          bend("spine_01", fold, 1.14 - 0.23 * tuck);
          ground(true);
        }
      }
      if (reflex) {
        bend("spine_02", fold, 0.05 + 0.33 * trap, side * 0.32, -side * 0.16);
        body.position.x += side * fold * Math.min(0.24, offset * 0.55);
        body.position.z -= fold * 0.19 * ramp(-0.01, 0.13, phase);
      }
      const lock = split ? ramp(0.09, 0.31, phase) * (1 - ramp(0.4, 0.65, phase)) : fold;
      const targetX = side * offset * (1 - (dive ? 0.19 : 0.72) * tuck);
      const targetY = THREE.MathUtils.lerp(height, floorSave ? 0.31 : split ? 0.48 : 0.89, tuck);
      if (lock)
        for (const sign of [-1, 1]) {
          const suffix = sign === 1 ? "l" : "r";
          bend("lowerarm_" + suffix, lock, 0.19 + 1.12 * tuck);
          reachGlove(
            suffix,
            targetX + sign * 0.124,
            targetY,
            (floorSave ? 0.78 : 0.61) - 0.27 * tuck,
            lock,
          );
        }
      ground(false);
    }
    if (dive && ball && body.parent) {
      // Eldiven tam topa gider: kolun yetmediği farkı bütün gövde kapatır. Golde parmak ucu
      // topun hemen gerisinde kalır.
      const w = ramp(0.12, lead, elapsed) * (1 - ramp(lead + 0.03, lead + 0.3, elapsed));
      const palm = joints.get(`middle_0${style === "tip" ? 3 : 1}_${side > 0 ? "l" : "r"}`)?.bone;
      if (palm && w) {
        const goal = new THREE.Vector3(
          failed ? side * Math.max(0.6, Math.abs(ball.x) - 0.4) : ball.x - side * 0.05,
          failed ? ball.y - 0.06 : ball.y,
          ball.z - (failed ? 0.2 : 0.09),
        );
        body.parent.updateWorldMatrix(true, true);
        const short = goal.sub(
          body.parent.worldToLocal(palm.getWorldPosition(new THREE.Vector3())),
        );
        short.clampLength(0, 0.75).multiplyScalar(w);
        body.position.add(short);
        ground(false);
      }
    }
  }

  /**
   * Yerden doğrulma: yan yatıştan elin üstünde oturuşa, tek diz üstüne, sonra ayağa. Gövde hep
   * sahaya dönüktür. `captureSave` ile saklanan yatış pozundan başlar, alttaki klibin hazır
   * duruşunda biter. `x`, `z`: düşülen yer; `held`: top iki kolun arasında.
   */
  function standUp(u: number, side: number, x: number, z: number, held: boolean) {
    const sit = ramp(0, 0.42, u);
    const kneel = ramp(0.26, 0.62, u);
    const stand = ramp(0.6, 1, u);
    const near = side > 0 ? "_l" : "_r";
    const far = side > 0 ? "_r" : "_l";
    const keys: [string, [number, number, number], [number, number, number]][] = [
      ["thigh" + near, [-1.2, 0, -side * 0.2], [-0.12, 0, -side * 0.16]],
      ["calf" + near, [2.05, 0, 0], [1.72, 0, 0]],
      ["foot" + near, [0.35, 0, 0], [0.55, 0, 0]],
      ["thigh" + far, [-1.3, 0, side * 0.24], [-1.5, 0, side * 0.2]],
      ["calf" + far, [1.75, 0, 0], [1.56, 0, 0]],
      ["foot" + far, [-0.2, 0, 0], [-0.08, 0, 0]],
      ["spine_01", [0.34, 0, side * 0.26], [0.44, 0, side * 0.04]],
      ["spine_02", [0.12, 0, side * 0.16], [0.12, 0, 0]],
      ["neck_01", [-0.3, 0, side * 0.2], [-0.42, 0, 0]],
      [
        "upperarm" + near,
        held ? [0.62, 0, -side * 0.82] : [0.12, 0, -side * 0.62],
        held ? [0.6, 0, -side * 0.85] : [0.4, 0, -side * 0.98],
      ],
      ["lowerarm" + near, [held ? 1.55 : 0.12, 0, 0], [held ? 1.55 : 0.4, 0, 0]],
      ["hand" + near, [held ? 0 : -0.55, 0, 0], [0, 0, 0]],
      [
        "upperarm" + far,
        [held ? 0.62 : 0.75, 0, side * 0.85],
        [held ? 0.6 : 0.62, 0, side * (held ? 0.85 : 0.95)],
      ],
      ["lowerarm" + far, [held ? 1.55 : 0.85, 0, 0], [held ? 1.55 : 0.62, 0, 0]],
    ];
    const known = new Set(keys.map(([name]) => name));
    const move = (name: string, a?: [number, number, number], b?: [number, number, number]) => {
      const j = joints.get(name);
      if (!j) return;
      remember(name);
      const q = saved.includes(name) ? j.bone.quaternion.copy(j.saved!) : j.bone.quaternion;
      const to = (e: [number, number, number] | undefined, w: number) => {
        if (e) target.setFromEuler(rot.set(...e, "ZXY")).premultiply(j.rest);
        else target.copy(j.old);
        q.slerp(target, w);
      };
      to(a, sit);
      to(b, kneel);
      to(undefined, stand);
    };
    for (const [name, a, b] of keys) move(name, a, b);
    for (const name of saved) if (!known.has(name)) move(name);
    const lerp = THREE.MathUtils.lerp;
    const lean = lerp(lerp(lerp(roll, -side * 0.6, sit), -side * 0.05, kneel), 0, stand);
    body.rotation.z = lean;
    // Kalça düştüğü yerin üstünde kalır: doğrulurken yana kaymaz.
    const moved = ramp(0, 0.3, u);
    body.position.set(
      lerp(origin.x - 0.86 * Math.sin(roll), x, moved) + 0.86 * Math.sin(lean),
      0,
      lerp(origin.z, z, moved),
    );
    let lift = -Infinity;
    for (const [name, r] of FLOOR) {
      const bone = joints.get(name)?.bone;
      if (bone) lift = Math.max(lift, r - bone.getWorldPosition(world).y);
    }
    // İlk karede yatış pozunun kendi yüksekliğinden başlar.
    body.position.y = lerp(origin.y, lift, ramp(0, 0.12, u));
  }
  // Yan dalıştan sonra iki kısa denge adımı. İlk adımda göğüs
  // önde kalır, ikinci taban yere geldiğinde eller yeniden açılır.
  function recover(age: number, side: number) {
    const w = ramp(0.77, 1.04, age) * (1 - ramp(1.33, 1.67, age));
    if (!w) return;
    const beat = ((age - 0.91) * Math.PI) / 0.28;
    const shift = Math.sin(beat) * side;
    const squat = 1 - ramp(0.9, 1.35, age);
    body.position.x += w * 0.105 * shift;
    body.position.z += w * 0.065 * squat;
    for (const sign of [1, -1]) {
      const end = sign === 1 ? "_l" : "_r";
      const lift = Math.max(0, -sign * shift);
      const thigh = 0.58 + 0.36 * squat + 0.23 * lift;
      const knee = 1.04 + 0.65 * squat + 0.31 * lift;
      bend("thigh" + end, w, -thigh, 0, -sign * (0.26 + 0.12 * Math.cos(beat) * side * sign));
      bend("calf" + end, w, knee);
      bend("foot" + end, w, thigh - knee);
      bend("upperarm" + end, w, 0.5 - 0.28 * lift, 0, -sign * (0.6 + 0.16 * lift));
      bend("lowerarm" + end, w, 0.59 + 0.24 * lift);
    }
    bend("spine_01", w, 0.43 + 0.18 * squat, 0, -0.1 * shift);
    bend("neck_01", w, -0.3 - 0.18 * squat);
    const y = body.position.y;
    ground(true);
    body.position.y = THREE.MathUtils.lerp(y, body.position.y, w);
  }
  function slide(foot: number, w: number, t: number) {
    // Kalça destek tarafına iner. Öndeki bacak uzarken öteki diz katlanır.
    const extend = ramp(-0.23, 0.02, t) * (1 - ramp(0.22, 0.57, t));
    const recover = ramp(0.25, 0.68, t);
    const brace = ramp(0.085, 0.32, t) * (1 - ramp(0.32, 0.65, t));
    body.rotation.z = foot * w * (0.36 + 0.13 * brace - 0.18 * recover);
    body.position.x = foot * w * 0.13;
    for (const side of [1, -1]) {
      const suffix = side === 1 ? "_l" : "_r";
      const active = side === foot;
      // Paket modelin sağ ve sol kalçası simetrik değil. İki kramponu da çime indir.
      const hip = active ? 1.12 + (foot === 1 ? 0.19 : 0.1) * extend : 1.87;
      const knee = active ? 1.06 - 0.91 * extend : 2.66;
      bend("thigh" + suffix, w, -hip, 0, -side * (active ? 0.09 : 0.53));
      bend("calf" + suffix, w, knee);
      bend("foot" + suffix, w, hip - knee - 0.17 * extend, side * 0.18);
      bend("upperarm" + suffix, w, active ? -0.53 : 0.12, 0, -side * (active ? 0.6 : 1.35));
      bend("lowerarm" + suffix, w, active ? 0.62 : 0.19);
    }
    bend("spine_01", w, -0.34 + 0.7 * recover, -foot * 0.22, foot * 0.17);
    bend("neck_01", w, 0.25 - 0.42 * recover);
    const support = foot === 1 ? "_r" : "_l";
    bend("upperarm" + support, w * brace, 0.13, 0, foot * 1.57);
    bend("lowerarm" + support, w * brace, 0.27);
    bend("spine_02", w * brace, 0.15, -foot * 0.25, -foot * 0.08);
    ground(true);
  }
  function pressure(
    { x, z, load, impact, shield, release = 0 }: NonNullable<DuelCue["pressure"]>,
    yaw: number,
  ) {
    const across = x * Math.cos(yaw) - z * Math.sin(yaw);
    const forward = x * Math.sin(yaw) + z * Math.cos(yaw);
    const force = load * (0.62 + 0.38 * impact);
    // Topu saklayan kalçayı rakibin önüne alır, baskıya gelen dış
    // dizini büker. Ayrılırken serbest kol ve karşı adım dengeyi toplar.
    const contact = load * (1 - 0.75 * release);
    const resist = shield ? 0.162 : 0.104;
    body.position.x += across * (resist * contact - 0.095 * force * impact - 0.12 * release * load);
    body.position.z += forward * (0.056 * contact - 0.095 * force * impact);
    bend("pelvis", contact * 0.54, 0.03, across * (shield ? -0.43 : 0.22), -across * 0.09);
    const outside = across > 0 ? "_r" : "_l";
    const insideLeg = across > 0 ? "_l" : "_r";
    bend("thigh" + outside, contact * 0.54, -0.56 - 0.31 * impact, 0, across * 0.39);
    bend("calf" + outside, contact * 0.54, 1.1 + 0.43 * impact);
    bend("foot" + outside, contact * 0.54, -0.53 - 0.13 * impact);
    const regain = load * release;
    bend("spine_02", contact, impact * 0.16, across * (shield ? -0.24 : 0.14), across * 0.16);
    bend("upperarm" + outside, regain, -0.58, 0, across * 1.18);
    bend("thigh" + insideLeg, regain * 0.71, -0.88, 0, -across * 0.28);
    bend("calf" + insideLeg, regain * 0.71, 1.37);
    // Omuz içeri girer, dirsek kapanır. Serbest kol dengeyi korur.
    const shoulder = across * (shield ? 0.31 : 0.24) * (1 - 1.6 * release);
    bend(
      "spine_01",
      load,
      0.18 + impact * 0.12 + forward * 0.12,
      across * (shield ? -0.52 : 0.27),
      -shoulder,
    );
    bend("spine_02", force, 0.09, -across * 0.13, -shoulder * 0.56);
    bend("neck_01", force, -0.23, across * 0.18, shoulder * 0.6);
    // Omuz temasını göğüsten em, destek ayağını oynatma.
    body.rotation.z = THREE.MathUtils.clamp(
      body.rotation.z + across * impact * force * 0.115,
      -0.42,
      0.42,
    );
    bend("hand" + (across > 0 ? "_l" : "_r"), force, 0.42, -0.35 * across, 0.25 * impact);
    for (const sign of [1, -1]) {
      const end = sign === 1 ? "_l" : "_r";
      const inside = (1 + sign * across) / 2;
      bend(
        "upperarm" + end,
        load,
        0.23 - inside * (shield ? 0.64 : 0.39),
        0,
        -sign * (0.93 - 0.69 * inside + 0.13 * impact),
      );
      bend("lowerarm" + end, load, 0.65 + 0.57 * inside);
      bend("upperarm" + end, regain * (1 - inside), 0.18, 0, -sign * 0.24);
    }
    // Dış kol dengeyi sağlar. İç önkol temasın ardından rakipten ayrılır.
    if (body.parent && Math.abs(across) > 0.08) {
      const side = across > 0 ? 1 : -1;
      const outer = armBones[side > 0 ? 1 : 0],
        inner = armBones[side > 0 ? 0 : 1];
      if (outer) {
        aimArm(
          outer.shoulder,
          outer.elbow,
          body.parent,
          -side * 0.95,
          -0.37 + 0.52 * impact,
          0.38,
          load,
        );
        aimArm(outer.elbow, outer.hand, body.parent, -side * 0.42, 0.18, 0.62, load);
      }
      if (inner) {
        aimArm(
          inner.shoulder,
          inner.elbow,
          body.parent,
          side * (shield ? 0.37 : 0.5),
          -0.58,
          shield ? -0.26 : 0.49,
          contact,
        );
        aimArm(
          inner.elbow,
          inner.hand,
          body.parent,
          side * 0.47,
          0.26,
          shield ? -0.72 : 0.79,
          contact,
        );
      }
    }
    const y = body.position.y;
    ground(true);
    body.position.y = THREE.MathUtils.lerp(y, body.position.y, load);
    ground(false);
  }
  // Topu ayağa ışınlama. Diz ve ayak bileği gelen topa uzanır,
  // ayak içi topun hızını vücuda doğru sönümler.
  // Driplingde topun yolunu yeniden yazma. Temas penceresinde serbest
  // kramponu mevcut görsel top hedefine götür. Baskıda ayak içini aç.
  const instep = { kind: "instep", opening: 0.26, pitch: 0.13 } as const;
  const inside = { kind: "placed", opening: 0.66, pitch: 0.16 } as const;
  function tapBall(point: THREE.Vector3, yaw: number, foot: number, touch: number, load: number) {
    if (touch < 0.01 || point.y > 0.28) return;
    body.getWorldPosition(world);
    const blend = touch * (1 - ramp(Math.hypot(point.x - world.x, point.z - world.z), 0.68, 0.95));
    if (blend <= 0.001) return;
    feet.impact(
      foot,
      load > 0.5 ? inside : instep,
      yaw,
      point.x,
      point.z,
      0,
      Math.max(0, point.y - 0.12),
      0,
      blend,
      0.85 * blend,
    );
  }

  // Sert frenle duran taşıyıcı topu tabanıyla örter. Serbest yuvarlanma
  // ve yeniden hızlanmada bileği bırak, topu ayağa doğru çekme.
  function stopBall(point: THREE.Vector3, foot: number, weight: number) {
    if (weight <= 0.001 || point.y > 0.17) return;
    const side = foot > 0 ? "_l" : "_r";
    bend("foot" + side, weight, -0.25, foot * 0.14);
    feet.strike(foot, point.x, point.y + 0.147, point.z, weight);
  }
  function cushionBall(cue: DuelCue, point: THREE.Vector3, yaw: number) {
    const chest = cue.high === "chest",
      w = cue.weight;
    const absorb = ramp(-0.02, 0.16, cue.elapsed);
    const leg = cue.foot > 0 ? "_l" : "_r";
    bend("spine_01", w, chest ? -0.32 + 0.69 * absorb : 0.21, cue.foot * (0.21 - 0.38 * absorb), 0);
    bend("spine_02", w, chest ? -0.14 + 0.43 * absorb : 0.08, 0, -0.11 * cue.foot);
    bend("neck_01", w, chest ? 0.41 - 0.42 * absorb : 0.19);
    for (const s of [-1, 1]) {
      const suffix = s > 0 ? "_l" : "_r";
      bend("upperarm" + suffix, w, -0.12 + 0.46 * absorb, 0, -s * 0.42);
      bend("lowerarm" + suffix, w, 0.83);
      const lift = !chest && suffix === leg;
      bend(
        "thigh" + suffix,
        w,
        lift ? -1.61 + 0.86 * absorb : -0.36 - 0.26 * absorb,
        0,
        -s * 0.145,
      );
      bend("calf" + suffix, w, lift ? 1.46 : 0.69 + 0.39 * absorb);
      bend("foot" + suffix, w, lift ? 0.37 : -0.32);
    }
    const y = body.position.y;
    ground(true);
    body.position.y = THREE.MathUtils.lerp(y, body.position.y, w);
    const joint = joints.get(chest ? "spine_03" : "calf" + leg);
    if (!joint) return 0;
    joint.bone.getWorldPosition(point);
    const space = chest ? 0.235 : 0.045;
    point.x += space * Math.sin(yaw);
    point.z += space * Math.cos(yaw);
    point.y += chest ? 0.07 : 0.165;
    return w * ramp(-0.088, -0.008, cue.elapsed) * (1 - ramp(0.006, 0.098, cue.elapsed));
  }
  function receive(cue: DuelCue, ball: THREE.Vector3) {
    const t = cue.elapsed;
    const lock = ramp(-0.16, -0.045, t) * (1 - ramp(0.09, 0.27, t)) * cue.weight;
    if (!lock || ball.y > 0.24) return false;
    body.getWorldPosition(world);
    const gap = Math.hypot(world.x - ball.x, world.z - ball.z);
    const w = lock * (1 - ramp(0.64, 0.96, gap));
    const absorb = ramp(-0.085, 0.065, t) * (1 - ramp(0.09, 0.26, t));
    bend("spine_02", w, 0.19 - 0.25 * absorb, cue.foot * (0.32 - 0.53 * absorb));
    bend("neck_01", w, 0.25 - 0.33 * absorb, -cue.foot * 0.12);
    if (w <= 0) return false;
    if (cue.how === "sole") {
      // Taban topun üstüne iner: burun kalkık, topuk alçak.
      feet.step(
        cue.foot,
        cue.foot,
        { x: ball.x, z: ball.z, yaw: cue.yaw },
        { u: 0, y: 0.272 + 0.11 * ramp(0.02, 0.15, -t), z: -0.115, yaw: 0.1, pitch: -0.4 },
        w,
      );
      return true;
    }
    return feet.impact(
      cue.foot,
      cue.how === "outside"
        ? { kind: "outside", opening: -0.62, pitch: 0.24 }
        : { kind: "placed", opening: 1.024, pitch: 0.18 },
      cue.yaw,
      ball.x,
      ball.z,
      0,
      0,
      0,
      w,
      lock,
    );
  }
  /** Müdahalede ve kayışta ayağın topa değmesi: temas anında krampon topun kendisine gider. */
  function pokeBall(cue: DuelCue, ball: THREE.Vector3, yaw: number) {
    if (ball.y > 0.3) return;
    const lock = ramp(-0.16, -0.03, cue.elapsed) * (1 - ramp(0.05, 0.2, cue.elapsed));
    if (lock <= 0) return;
    body.getWorldPosition(world);
    const gap = Math.hypot(world.x - ball.x, world.z - ball.z);
    const w = lock * (1 - ramp(1.1, 1.4, gap));
    if (w > 0) feet.impact(cue.foot, instep, yaw, ball.x, ball.z, 0, 0, 0, w, w);
  }
  const act = duelPose(body, bend, ground);
  function duel(cue: DuelCue) {
    const { kind, weight: w, elapsed: t, foot, cushion = 0 } = cue;
    if (isDuelAct(kind)) return act(cue);
    if (kind === "slide") return slide(foot, w, t);
    const brace = kind === "brace";
    const recoil = kind === "stumble";
    const cut = kind === "cut";
    const lunge = kind === "poke" || kind === "reach";
    const catchPass = kind === "control";
    const at = kind === "reach" ? 0.075 : 0;
    const plant = ramp(at - 0.18, at, t);
    const pull = ramp(at, at + (lunge ? 0.16 : 0.2 - 0.046 * cushion), t);
    // Önce omuzla ters tarafı göster, sonra ağırlığı destek dizine
    // aktar. Kalça ve top omuzun arkasından gelir.
    const sell = 2 * ramp(-0.13, 0.115, t) - 1;
    const shift = cut ? 2 * ramp(-0.035, 0.205, t) - 1 : recoil ? -1 : 1;
    const load = cut ? 1 - Math.abs(shift) : catchPass ? cushion * (1 - pull) : 0;
    if (cut || catchPass || lunge) {
      bend(
        "pelvis",
        w,
        0.055 * load,
        foot * (cut ? 0.32 * shift : catchPass ? 0.24 * (1 - pull) : 0.23 * plant),
        -foot * 0.055 * load,
      );
      bend(
        "spine_02",
        w,
        0.064 * load,
        -foot * (cut ? 0.21 * sell : catchPass ? 0.23 * (1 - 2 * pull) : 0.24 * plant),
        0,
      );
      body.position.z =
        w * (lunge ? 0.125 * plant * (1 - pull) : catchPass ? -0.095 * cushion * pull : 0.1 * pull);
    }
    const lean = foot * shift * (brace ? 0.21 : recoil ? 0.39 : cut ? 0.31 : 0.1);
    // Omuz teması, dengenin bozulması ve karşı ayağa yeniden yüklenme.
    const impact = ramp(-0.06, 0.13, t) * (1 - ramp(0.17, 0.54, t));
    body.rotation.z = -lean * w * (recoil ? impact : 0.48);
    body.position.x = foot * w * (cut ? 0.13 * shift : recoil ? -0.12 * impact : 0);

    bend(
      "spine_01",
      w,
      lunge ? 0.18 + 0.16 * plant : recoil ? 0.15 + 0.34 * impact : 0.12 + 0.15 * load,
      -foot * (cut ? 0.35 * sell : (brace ? 0.32 : 0.17) * shift),
      cut ? -foot * 0.27 * sell : -lean,
    );
    bend("neck_01", w, -0.09, foot * 0.1, lean * 0.36);
    for (const s of [1, -1]) {
      const suffix = s === 1 ? "_l" : "_r";
      const active = s === foot;
      const arm =
        brace && active
          ? 0.44
          : recoil
            ? 0.5
            : cut
              ? 0.77 + (active ? 1 : -1) * 0.33 * sell
              : 0.8 - 0.21 * load;
      bend("upperarm" + suffix, w, (active ? -1 : 1) * (lunge ? 0.52 : 0.27), 0, -s * arm);
      bend("lowerarm" + suffix, w, brace ? 0.84 : recoil ? 0.42 : 0.55);
      if (brace || recoil) {
        const load = brace ? (active ? 0.44 : 0.24) : (active ? 0.22 : 0.65) * impact;
        const step = recoil && active ? 1.02 * impact : 0;
        bend("thigh" + suffix, w * 0.68, -load - step, 0, -s * (brace ? 0.23 : 0.17));
        bend("calf" + suffix, w * 0.68, 1.86 * load + step);
        bend("foot" + suffix, w * 0.68, -0.86 * load);
        continue;
      }
      if (!active) {
        bend("thigh" + suffix, w * 0.75, lunge ? -0.42 : -0.31 - 0.24 * load, 0, s * 0.06);
        bend("calf" + suffix, w * 0.75, lunge ? 0.93 : 0.53 + 0.44 * load);
        bend("foot" + suffix, w * 0.75, lunge ? -0.4 : -0.22 - 0.2 * load);
        continue;
      }
      const hip = lunge
        ? 0.39 + 0.45 * plant - 0.43 * pull
        : cut
          ? 0.5 + 0.12 * plant
          : 0.69 + 0.065 * cushion - (0.26 + 0.15 * cushion) * pull;
      const knee = lunge
        ? 0.87 - 0.68 * plant + 0.38 * pull
        : cut
          ? 0.64 - 0.34 * plant
          : 0.38 + (0.15 + 0.13 * cushion) * pull;
      bend("thigh" + suffix, w, -hip, 0, -s * (cut ? 0.32 * shift : 0.09));
      bend("calf" + suffix, w, knee);
      bend(
        "foot" + suffix,
        w,
        hip - knee,
        s * (lunge ? 0.07 : cut ? 0.08 - 0.37 * shift : 0.52 - 0.36 * pull),
      );
    }
    ground(true);
  }
  // Kasılma sırasında destek ayağını gövdeyi taşıyarak sabitlemek
  // yerine yükü dizden geçir. Boşta kalan kol inişi dengeler.
  function approach(a: ClipAction, t: number, s: ShotSteps) {
    const stance = a.stance;
    const pelvis = joints.get("pelvis")?.bone;
    if (!stance || !pelvis || !body.parent) return;
    const foot = a.kick?.foot ?? -1;
    const recover = ramp(0.115, s.landing, t) * s.pose;
    const counter = foot * (0.19 * s.sway - 0.135 * recover);
    bend("spine_02", s.pose, 0.066 + 0.094 * s.sway, -foot * 0.16 * s.sway, counter);
    for (const sign of [1, -1]) {
      const end = sign === 1 ? "_l" : "_r";
      bend("upperarm" + end, recover, sign * foot * 0.52, 0, -sign * (0.68 + 0.26 * sign * foot));
      bend("lowerarm" + end, recover, 0.61);
    }
    // Kalça yüksekliği aynı iskeletin bacak uzunluğunu izler.
    const thigh = joints.get(foot === 1 ? "thigh_r" : "thigh_l")?.bone;
    const knee = joints.get(foot === 1 ? "calf_r" : "calf_l")?.bone;
    const ankle = joints.get(foot === 1 ? "foot_r" : "foot_l")?.bone;
    if (!thigh || !knee || !ankle) return;
    // Koşunun frenleme ve yatış payını basışa ikinci kez ekleme.
    // Vuruş klibi başladığı karede de kalça aynı eğriyi izlemeli.
    body.rotation.z *= 1 - s.pose;
    const y = thigh.getWorldPosition(world).y;
    knee.getWorldPosition(legPoint);
    const length = legPoint.distanceTo(world) + legPoint.distanceTo(ankle.getWorldPosition(world));
    const extension = ramp(-0.113, 0.005, t) * (1 - ramp(0.035, 0.125, t));
    const height =
      0.105 + length * 0.954 + 0.019 * extension - s.dip - 0.044 * (1 - ramp(-0.2, -0.085, t));
    body.position.y += (height - y) * s.pose;
    body.parent.worldToLocal(pelvis.getWorldPosition(world));
    body.position.x -= world.x * s.pose;
    body.position.z -= world.z * s.pose;
    feet.step(foot, -foot, stance, s.support, s.pose);
    feet.step(foot, foot, stance, s.hit, s.pose * s.hitWeight);
    meetBall(a, t, true);
  }
  const legPoint = new THREE.Vector3();

  return {
    approach,
    offBall,
    checkRun,
    signal,
    cheer,
    holdShirt,
    setKeeper,
    braceKeeper,
    detail(enabled: boolean) {
      detailed = enabled;
    },
    clear,
    splitStep,
    followNet,
    afterGoal,
    captureSave,
    blendSave,
    standUp,
    run,
    kick,
    drive,
    meetBall,
    pass: passes,
    aerial: aerialPose(root, body, feet, bend, ground),
    setPlay: setPlayPose(root, body, bend, remember, ground),
    save,
    trackShot,
    recover,
    closeDown,
    shuffle,
    jockey,
    duel,
    pokeBall,
    receive,
    tapBall,
    stopBall,
    cushionBall,
    pressure,
    guard: defencePose(body, bend, feet).guard,
    braceFeet: (speed: number) => feet.plant(0.9, speed),
    releaseFoot: () => {
      feet.release();
    },
  };
}

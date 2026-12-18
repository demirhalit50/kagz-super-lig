import type { DuelCue } from "./duels";
import * as THREE from "three";
import { ACTION_LEAD, type ActionKind, type ClipAction } from "./clip";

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
    { bone: THREE.Object3D; rest: THREE.Quaternion; old: THREE.Quaternion }
  >();
  root.traverse((bone) => {
    if (bone instanceof THREE.Bone)
      joints.set(bone.name, {
        bone,
        rest: bone.quaternion.clone(),
        old: new THREE.Quaternion(),
      });
  });
  const active: string[] = [];
  const target = new THREE.Quaternion();
  const rot = new THREE.Euler();
  // Her eklemi kare başına bir kez, animasyon karışımının üzerine uygula.
  function bend(name: string, weight: number, x: number, y = 0, z = 0) {
    const j = joints.get(name);
    if (!j || weight <= 0) return;
    if (!active.includes(name)) {
      j.old.copy(j.bone.quaternion);
      active.push(name);
    }
    target.setFromEuler(rot.set(x, y, z, "ZXY")).premultiply(j.rest);
    j.bone.quaternion.slerp(target, weight);
  }
  function clear() {
    for (const name of active) {
      const j = joints.get(name)!;
      j.bone.quaternion.copy(j.old);
    }
    active.length = 0;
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
  const plantedToe = new THREE.Vector3();
  let support = "";
  function run(
    speed: number,
    acceleration: number,
    bank: number,
    stride: number,
    gaze: number,
    forward: number,
    fatigue = 0,
    carrying = 0,
    cadence = 1,
  ) {
    const moving = ramp(0.4, 2.6, speed) * forward;
    if (!moving) {
      support = "";
      return;
    }
    const sprint = ramp(3.5, 7, speed);
    const drive = ramp(0.45, 5, acceleration);
    const brake = ramp(0.45, 5, -acceleration);
    const beat = stride * 2 * Math.PI;
    const lean =
      moving * (0.06 * sprint + 0.16 * drive - 0.16 * brake + fatigue * 0.1 - carrying * 0.055);
    const tilt = bank * moving;
    const twist = Math.sin(beat) * moving * (0.06 + 0.08 * sprint - fatigue * 0.025) * cadence;
    function add(name: string, x: number, y: number, z: number) {
      const j = joints.get(name);
      if (!j) return;
      j.old.copy(j.bone.quaternion);
      active.push(name);
      j.bone.quaternion.multiply(target.setFromEuler(rot.set(x, y, z, "ZXY")));
    }
    body.rotation.z = -tilt * 0.68;
    // Omuz ve kalça zıt yönde çalışır. Fren ve top sürüşünde kollar denge için açılır.
    const swing = moving * (0.07 + 0.13 * sprint + 0.17 * drive) * cadence;
    const spread = moving * (0.04 + 0.27 * brake + 0.14 * carrying + Math.abs(tilt) * 0.4);
    for (const sign of [1, -1]) {
      const end = sign === 1 ? "_l" : "_r";
      const pump = sign * Math.cos(beat);
      // Hızlanırken serbest diz yukarı çıkar. Frenlemede ön ayak
      // uzanır, yükü alan bacak bükülür ve ağırlık merkezi alçalır.
      const front = (1 + pump) * 0.5;
      const knee = moving * (drive * 0.23 * front + brake * (0.14 + 0.23 * front));
      const hip = moving * (drive * (0.33 * front - 0.12) + brake * (0.09 + 0.21 * front));
      if (knee > 0.001) {
        add("thigh" + end, -hip, 0, -sign * brake * 0.08 * moving);
        add("calf" + end, knee, 0, 0);
        add("foot" + end, hip - knee, 0, 0);
      }
      // Topu süren diz, savrulan koşu bacağına göre daha erken açılır.
      // Bileği içeri çevirip ayağın üstüyle topa dokun.
      const tap = carrying * moving * ramp(0.52, 0.99, pump);
      if (tap > 0) {
        bend("thigh" + end, tap, -0.92 - 0.18 * sprint, 0, sign * 0.035);
        bend("calf" + end, tap, 0.29);
        bend("foot" + end, tap, 0.5 + 0.18 * sprint, -sign * 0.12);
      }
      add("upperarm" + end, -pump * swing, -sign * spread * 0.3, sign * spread);
      add("lowerarm" + end, swing * (0.6 + 0.4 * pump), 0, 0);
    }
    add("spine_01", lean, twist, -tilt * 0.32);
    add("spine_02", -lean * 0.12, twist * 0.36, 0.032 * moving * Math.cos(beat));
    body.position.y = -moving * (0.086 * brake + 0.018 * carrying);
    // Yük alan kramponu kısa bir süre dünya uzayında sabitle. Düzeltme sadece
    // görsel gövdede ve en fazla 9 cm; konum kaydı ya da sonraki adım değişmez.
    const l = joints.get("ball_l"),
      r = joints.get("ball_r");
    if (l && r) {
      const ly = l.bone.getWorldPosition(world).y;
      const ry = r.bone.getWorldPosition(world).y;
      const name = ly < ry ? "ball_l" : "ball_r";
      const y = Math.min(ly, ry);
      if (ly < ry) l.bone.getWorldPosition(world);
      if (y > 0.115 || !body.parent) support = "";
      else {
        if (support !== name || plantedToe.distanceToSquared(world) > 0.16) plantedToe.copy(world);
        support = name;
        const yaw = body.parent.rotation.y;
        const dx = plantedToe.x - world.x,
          dz = plantedToe.z - world.z;
        const w =
          moving *
          (1 - ramp(0.04, 0.115, y)) *
          Math.min(1, 0.09 / Math.max(0.001, Math.hypot(dx, dz)));
        body.position.x = w * (dx * Math.cos(yaw) - dz * Math.sin(yaw));
        body.position.z = w * (dz * Math.cos(yaw) + dx * Math.sin(yaw));
        body.position.y += Math.max(0, 0.023 - y);
      }
    }
    add(
      "neck_01",
      -0.65 * lean + fatigue * moving * 0.1,
      moving * THREE.MathUtils.clamp(gaze, -0.58, 0.58) - 1.36 * twist,
      tilt * 0.52,
    );
  }
  // Topu karşılayan savunmacı kısa, çapraz adımlarla geriler. Basan ayağın
  // gövdeye göre hızı koşu yönünün tersine, öteki diz yerden kalkar.
  function jockey(phase: number, speed: number, relative: number, weight: number) {
    if (weight <= 0.001) return;
    support = "";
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
  function kick(kind: ActionKind, elapsed: number, duration: number, contact?: ClipAction["kick"]) {
    const lead = ACTION_LEAD[kind];
    const p = elapsed - lead;
    const foot = contact?.foot ?? -1;
    const short = kind === "kick" || kind === "keeperPass";
    const power = (short ? 0.56 : 1) * (contact?.power ?? 1);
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
        -(0.54 + 0.16 * hard) * load,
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
        active ? sign * 0.2 * (1 - power) : 0,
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
    bend("neck_01", weight, -0.1, -0.2 * twist);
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
  function save(
    kind: ActionKind,
    elapsed: number,
    duration: number,
    side: number,
    offset: number,
    height: number,
    fingertips = false,
    closing = 0,
  ) {
    const lead = ACTION_LEAD[kind];
    if (closing && elapsed < 0.15) closeDown(1 - ramp(0, 0.15, elapsed), 0, false);
    const failed = kind === "concede";
    const dive = failed || (kind === "dive" && offset >= 0.65);
    const load = ramp(0, 0.1, elapsed) * (1 - ramp(0.1, dive ? 0.275 : 0.2, elapsed));
    const reach = ramp(0.08, lead, elapsed);
    const flight = THREE.MathUtils.clamp((elapsed - 0.09) / (lead - 0.09), 0, 1);
    const pushOff = flight * flight * (2.63 - 1.63 * flight);
    const high = THREE.MathUtils.clamp((height - 0.4) / 1.7, 0, 1);
    const fall = THREE.MathUtils.clamp((elapsed - lead) / (0.28 + 0.16 * high), 0, 1);
    const land = fall * fall * (1.65 - 0.65 * fall);

    const up = ramp(lead + (dive ? 0.42 : 0.49), duration, elapsed);
    // Yan yatıştan önce omuz, ardından destek dizi ve son olarak kalça yükselir.
    const tuck = dive
      ? ramp(lead + 0.29, lead + 0.65, elapsed) * (1 - ramp(lead + 0.74, duration, elapsed))
      : 0;
    const rise = dive ? ramp(lead + 0.41, duration, elapsed) : up;
    const brace = ramp(lead + 0.07, lead + 0.37, elapsed) * (1 - up);
    const weight = ramp(0, 0.1, elapsed) * (1 - up);
    const extend = reach * (1 - up);

    const block = kind === "keeperBlock";
    const jump = !block && !dive && height > 1.4;
    const collect = !block && !dive;
    // Yerden gelen topu kepçelerken bir diz ikinci bariyeri kurar.
    const low = collect ? 1 - ramp(0.16, 1.28, height) : 0;
    const scoop = low * (1 - ramp(lead + 0.07, lead + 0.45, elapsed));
    const spring = collect ? ramp(1.4, 1.8, height) : 0;
    // Önce ağırlık itiş ayağına geçer, gövde uçuşta döner ve kalça yere iner.
    const tip =
      fingertips && dive
        ? ramp(0.08, lead, elapsed) * (1 - ramp(lead + 0.02, lead + 0.25, elapsed))
        : 0;
    const roll = dive ? -side * extend * THREE.MathUtils.lerp(1.6 - 0.94 * high, 1.5, land) : 0;
    const push = dive ? THREE.MathUtils.clamp(offset - 1.01, 0.08, 1.5) * (failed ? 0.78 : 1) : 0;
    // Kalçanın uçuşu, eldivenin hedefe ulaşacağı anda kesintisiz devam eder.
    // İtişten sonra y(t) = y0 + v0*t - g*t²/2. Yerde yükü kalça ve önkol alır.
    const takeoff = 0.19;
    const airTime = elapsed - takeoff;
    const travel = lead - takeoff;
    const v0 = (0.69 + 0.48 * high - 0.87) / travel + 4.905 * travel;
    const hipHeight = 0.87 + v0 * airTime - 4.905 * airTime * airTime;
    const slide = 1 - (1 - fall) ** 2;
    // İtişten sonra sıçrama tepeye yaklaşırken yavaşlar, inişte hızlanır.
    const jumpTime = (elapsed - lead) / (elapsed < lead ? lead - 0.1 : 0.26 + 0.08 * high);
    const airborne = Math.max(0, 1 - jumpTime ** 2);
    body.rotation.z = roll;
    body.position.set(
      side * (push * pushOff * (1 - rise) * (1 + 0.2 * slide) + (dive ? 0.075 * load : 0)) +
        0.86 * Math.sin(roll) -
        side * 0.1 * tip,
      0,
      0.18 * extend + (dive ? 0.15 * land * (1 - up) : 0),
    );
    // Tutuşta dirsekler darbeyi emer, kaleci ağırlığını topun üstüne taşır.
    const gather = collect ? ramp(lead, lead + 0.24, elapsed) : 0;
    const absorb = gather * (1 - up);
    body.position.z += closing * (1 - ramp(0, lead, elapsed)) - 0.09 * absorb;
    const bendKnee =
      (dive ? 0.32 : 0.45) * load + 0.12 * absorb + (jump ? 0.3 * land * (1 - up) : 0);
    for (const sign of [1, -1]) {
      const suffix = sign === 1 ? "l" : "r";
      const near = side === sign;
      const angle = dive
        ? near
          ? 1.43 + 0.12 * tip - 0.23 * brace - 0.62 * tuck
          : 1.49 - 0.9 * brace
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
          ? (near ? 0.24 - 0.14 * tip : 0.67) + 0.68 * brace + 0.45 * tuck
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
          ? (near ? 0.12 : 0.39) + 0.93 * brace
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
              ? -0.06 - 0.53 * land
              : -0.94 - 0.27 * land - 0.26 * (1 - flight)
            : block
              ? -0.82
              : -0.45 + 0.31 * spring - (near ? 0.41 : 1.08) * low,
          reach,
        ) -
          bendKnee -
          tuck * (near ? 0.85 : 1.17),
        0,
        -sign * (block ? 0.4 : 0.13) + (!near && dive ? sign * 0.32 * land : 0),
      );
      bend(
        "calf_" + suffix,
        weight,
        THREE.MathUtils.lerp(
          0.9,
          dive
            ? near
              ? 0.19 + 0.82 * land
              : 1.49 + 0.18 * land
            : block
              ? 1.5
              : 0.9 - 0.58 * spring + (near ? 1.64 : 1.56) * low,
          reach,
        ) +
          1.8 * bendKnee +
          tuck * (near ? 1.39 : 1.1),
      );
    }
    bend(
      "spine_01",
      weight,
      dive
        ? 0.12 + 0.19 * land + 0.59 * tuck
        : block
          ? 0.24
          : 0.29 - 0.34 * spring + 0.83 * scoop + 0.13 * absorb,
      dive ? side * land * 0.24 : 0,
    );
    bend("spine_02", weight * scoop, 0.22);
    bend("neck_01", weight, -0.22 - 0.26 * scoop, 0, dive ? side * 0.28 * extend : 0);
    ground(true);
    if (dive) {
      const hip = joints.get("pelvis");
      if (hip) {
        const floor = hip.bone.getWorldPosition(world).y;
        const release = ramp(0.14, 0.21, elapsed) * (1 - ramp(lead + 0.41, lead + 0.68, elapsed));
        body.position.y += Math.max(0, Math.max(0.255, hipHeight) - floor) * release;
      }
    }
    if (dive && !failed) {
      const lock = ramp(0.15, lead, elapsed) * (1 - ramp(lead, lead + 0.21, elapsed));
      reachGlove(side === 1 ? "l" : "r", side * (offset - 0.08), height, 0.33, lock);
      reachGlove(
        side === 1 ? "r" : "l",
        side * (offset - 0.19),
        height + 0.11,
        0.44,
        lock * (fingertips ? 0.84 : 1),
      );
      ground(false);
    }
    if (jump) body.position.y += spring * airborne * THREE.MathUtils.clamp(height - 1.45, 0, 0.56);
    if (collect) {
      const lock = ramp(0.14, lead, elapsed) * (1 - ramp(lead, lead + 0.25, elapsed));
      const depth = 0.7 + 0.11 * scoop - 0.14 * spring;
      for (const s of [-1, 1])
        reachGlove(
          s === 1 ? "l" : "r",
          s * 0.118 + side * Math.min(0.19, offset),
          height,
          depth,
          lock,
        );
      ground(false);
    }
  }
  function slide(foot: number, w: number, t: number) {
    // Kalça destek tarafına iner. Öndeki bacak uzarken öteki diz katlanır.
    const extend = ramp(-0.23, 0.02, t) * (1 - ramp(0.22, 0.57, t));
    const recover = ramp(0.25, 0.68, t);
    body.rotation.z = foot * w * (0.36 - 0.18 * recover);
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
    ground(true);
  }
  function duel({ kind, weight: w, elapsed: t, foot }: DuelCue) {
    if (kind === "slide") return slide(foot, w, t);
    const brace = kind === "brace";
    const recoil = kind === "stumble";
    const cut = kind === "cut";
    const lunge = kind === "poke" || kind === "reach";
    const plant = ramp(-0.22, 0.01, t);
    const pull = ramp(0, 0.2, t);
    const shift = cut ? 2 * ramp(-0.1, 0.18, t) - 1 : recoil ? -1 : 1;
    const lean = foot * shift * (brace ? 0.14 : recoil ? 0.24 : cut ? 0.21 : 0.1);
    // Omuz teması, dengenin bozulması ve karşı ayağa yeniden yüklenme.
    const impact = ramp(-0.06, 0.13, t) * (1 - ramp(0.17, 0.54, t));
    body.rotation.z = -lean * w * (recoil ? impact : 0.48);
    body.position.x = foot * w * (cut ? 0.13 * shift : recoil ? -0.12 * impact : 0);

    bend(
      "spine_01",
      w,
      lunge ? 0.25 : recoil ? 0.15 + 0.34 * impact : 0.12,
      -foot * (brace ? 0.32 : 0.17) * shift,
      -lean,
    );
    bend("neck_01", w, -0.09, foot * 0.1, lean * 0.36);
    for (const s of [1, -1]) {
      const suffix = s === 1 ? "_l" : "_r";
      const active = s === foot;
      const arm = brace && active ? 0.44 : recoil ? 0.5 : 0.8;
      bend("upperarm" + suffix, w, (active ? -1 : 1) * (lunge ? 0.52 : 0.27), 0, -s * arm);
      bend("lowerarm" + suffix, w, brace ? 0.84 : recoil ? 0.42 : 0.55);
      if (brace || recoil) {
        const load = brace ? (active ? 0.44 : 0.24) : (active ? 0.22 : 0.65) * impact;
        const step = recoil && active ? 0.51 * impact : 0;
        bend("thigh" + suffix, w * 0.68, -load - step, 0, -s * (brace ? 0.23 : 0.17));
        bend("calf" + suffix, w * 0.68, 1.86 * load + step);
        bend("foot" + suffix, w * 0.68, -0.86 * load);
        continue;
      }
      if (!active) {
        bend("thigh" + suffix, w * 0.75, lunge ? -0.54 : -0.31, 0, s * 0.06);
        bend("calf" + suffix, w * 0.75, lunge ? 0.93 : 0.53);
        bend("foot" + suffix, w * 0.75, lunge ? -0.4 : -0.22);
        continue;
      }
      const hip = lunge
        ? 0.43 + 0.41 * plant - 0.26 * pull
        : cut
          ? 0.5 + 0.12 * plant
          : 0.69 - 0.26 * pull;
      const knee = lunge
        ? 0.87 - 0.68 * plant + 0.38 * pull
        : cut
          ? 0.64 - 0.34 * plant
          : 0.38 + 0.15 * pull;
      bend("thigh" + suffix, w, -hip, 0, -s * (cut ? 0.32 * shift : 0.09));
      bend("calf" + suffix, w, knee);
      bend("foot" + suffix, w, hip - knee, s * (lunge ? 0.07 : 0.45));
    }
    ground(true);
  }
  return {
    clear,
    run,
    kick,
    save,
    closeDown,
    shuffle,
    jockey,
    duel,
    releaseFoot: () => {
      support = "";
    },
  };
}

import * as THREE from "three";
import type { SetAct } from "./set-play";

const ramp = (a: number, b: number, t: number) => THREE.MathUtils.smoothstep(t, a, b);

/**
 * Taç ve kornerdeki duruşlar: topu iki elle tutma, yere koyma, işaret verme, adam tutma, göğüsle
 * yumuşatma, kalecinin topu tepede alması. Eller dünya hedefine iki kemikli çözümle gider; hazır
 * klip hangisi olursa olsun avuçlar topun iki yanındadır.
 */
export function setPlayPose(
  root: THREE.Object3D,
  body: THREE.Group,
  bend: (name: string, w: number, x: number, y?: number, z?: number) => void,
  remember: (name: string) => void,
  ground: (planted: boolean) => void,
) {
  const arms = ["_l", "_r"].map((s) => ({
    shoulder: root.getObjectByName("upperarm" + s),
    elbow: root.getObjectByName("lowerarm" + s),
    hand: root.getObjectByName("hand" + s),
    finger: root.getObjectByName("middle_01" + s),
  }));
  const goal = new THREE.Vector3(),
    from = new THREE.Vector3(),
    dir = new THREE.Vector3(),
    pole = new THREE.Vector3(),
    at = new THREE.Vector3(),
    tip = new THREE.Vector3(),
    across = new THREE.Vector3(),
    ahead = new THREE.Vector3();
  const inverse = new THREE.Quaternion(),
    turn = new THREE.Quaternion();

  /** Kemiği, ucundaki çocuk `to` noktasına bakacak şekilde çevirir. */
  function point(bone: THREE.Object3D, child: THREE.Object3D, to: THREE.Vector3, w: number) {
    if (!bone.parent) return;
    remember(bone.name);
    bone.updateWorldMatrix(true, false);
    child.updateWorldMatrix(false, false);
    bone.getWorldPosition(at);
    child.getWorldPosition(tip).sub(at).normalize();
    dir.copy(to).sub(at).normalize();
    turn.setFromUnitVectors(tip, dir);
    bone.parent.getWorldQuaternion(inverse);
    // Dünya dönüşünü kemiğin üst uzayına taşı.
    const local = inverse.clone().invert().multiply(turn).multiply(inverse);
    local.multiply(bone.quaternion);
    bone.quaternion.slerp(local, w);
    bone.updateWorldMatrix(false, true);
  }
  const knee = new THREE.Vector3();
  /** Bileği `to`ya götürür; dirsek `bendTo` yönüne kırılır. */
  function reach(i: number, to: THREE.Vector3, bendTo: THREE.Vector3, w: number) {
    const arm = arms[i]!;
    const { shoulder, elbow, hand } = arm;
    if (!shoulder || !elbow || !hand || w <= 0) return;
    shoulder.updateWorldMatrix(true, true);
    shoulder.getWorldPosition(from);
    const upper = elbow.getWorldPosition(at).distanceTo(from);
    const lower = hand.getWorldPosition(tip).distanceTo(at);
    dir.copy(to).sub(from);
    const d = THREE.MathUtils.clamp(
      dir.length(),
      Math.abs(upper - lower) + 0.02,
      upper + lower - 0.005,
    );
    dir.normalize();
    const along = (upper * upper - lower * lower + d * d) / (2 * d);
    const off = Math.sqrt(Math.max(0, upper * upper - along * along));
    pole.copy(bendTo).addScaledVector(dir, -bendTo.dot(dir)).normalize();
    knee.copy(from).addScaledVector(dir, along).addScaledVector(pole, off);
    goal.copy(from).addScaledVector(dir, d);
    const wrist = goal.clone();
    point(shoulder, elbow, knee, w);
    point(elbow, hand, wrist, w);
  }
  const grip = new THREE.Vector3(),
    outward = new THREE.Vector3(),
    center = new THREE.Vector3();
  /** İki avuç topun iki yanında. `high`: top baş hizasının üstündeyken dirsekler öne ve yana. */
  function holdBall(p: SetAct, w: number, high: number) {
    const yaw = body.parent?.rotation.y ?? 0;
    across.set(Math.cos(yaw), 0, -Math.sin(yaw));
    ahead.set(Math.sin(yaw), 0, Math.cos(yaw));
    center.set(p.x, p.y, p.z);
    for (const i of [0, 1]) {
      const sign = i === 0 ? 1 : -1;
      // Bilek topun yanında ve biraz gerisinde: parmaklar topu arkadan sarar.
      grip
        .copy(center)
        .addScaledVector(across, sign * 0.125)
        .addScaledVector(ahead, -0.05 + 0.02 * high);
      grip.y -= 0.075 * high + 0.02;
      outward
        .copy(across)
        .multiplyScalar(sign * (0.75 + 0.1 * high))
        .addScaledVector(ahead, 0.75 * high - 0.35 * (1 - high));
      outward.y = -0.55 + 0.5 * high;
      reach(i, grip, outward, w);
      const { hand, finger } = arms[i]!;
      if (hand && finger) {
        grip.copy(center).addScaledVector(across, sign * 0.1);
        grip.y += 0.06;
        grip.addScaledVector(ahead, 0.05 - 0.09 * high);
        point(hand, finger, grip, w * 0.9);
      }
    }
  }
  function legs(w: number, crouch: number, split: number, wide: number) {
    for (const [end, sign] of [
      ["_l", 1],
      ["_r", -1],
    ] as const) {
      // Uzun taçta sol ayak önde, sağ ayağın burnu yerde sürünür.
      const thigh = 0.08 + crouch * 0.95 + (sign === 1 ? 0.42 : -0.34) * split;
      const calf = 0.14 + crouch * 1.5 + (sign === 1 ? 0.18 : 0.02) * split;
      bend("thigh" + end, w, -thigh, 0, -sign * wide);
      bend("calf" + end, w, calf);
      bend("foot" + end, w, thigh - calf + (sign === 1 ? 0 : 0.42 * split), 0.1 * sign);
    }
  }
  function spine(w: number, lean: number, twist = 0) {
    bend("spine_01", w, lean * 0.36, twist * 0.3);
    bend("spine_02", w, lean * 0.36, twist * 0.35);
    bend("spine_03", w, lean * 0.28, twist * 0.35);
  }

  return (p: SetAct) => {
    const { kind, weight: w } = p;
    if (w <= 0) return;
    if (kind === "throw" || kind === "place") {
      const { stoop } = p;
      const arch = Math.max(0, -p.phase);
      const whip = Math.max(0, p.phase);
      // Yayda kalça öne çıkar, dizler kırılır; atışta gövde öne kapanır.
      bend("pelvis", w, 0.62 * stoop - 0.1 * arch + 0.12 * whip);
      legs(w, 0.62 * stoop + 0.2 * arch + 0.05 * whip, p.side, 0.13 + 0.07 * stoop);
      spine(w, 1.0 * stoop - 0.62 * arch + 0.42 * whip);
      bend("neck_01", w, -0.25 * stoop + 0.2 * arch - 0.14 * whip);
      bend("Head", w, -0.12 * stoop + 0.12 * arch - 0.08 * whip);
      body.position.y = 0;
      root.updateWorldMatrix(true, true);
      ground(true);
      root.updateWorldMatrix(true, true);
      holdBall(p, w, ramp(1.35, 1.8, p.y));
      return;
    }
    if (kind === "call") {
      // Tek kol dik havada: içeriye "geliyor" işareti.
      const i = p.side > 0 ? 1 : 0;
      const sign = i === 0 ? 1 : -1;
      const yaw = body.parent?.rotation.y ?? 0;
      const { shoulder } = arms[i]!;
      if (!shoulder) return;
      shoulder.getWorldPosition(center);
      grip.copy(center);
      grip.x += sign * 0.1 * Math.cos(yaw) + 0.06 * Math.sin(yaw);
      grip.z += -sign * 0.1 * Math.sin(yaw) + 0.06 * Math.cos(yaw);
      grip.y += 0.7;
      outward.set(sign * Math.cos(yaw), 0, -sign * Math.sin(yaw));
      reach(i, grip, outward, w);
      return;
    }
    if (kind === "mark") {
      // Yakın el rakibin belinde ya da kolunda, öteki kol denge için açık; gövde rakibe yaslanır.
      const near = p.side > 0 ? 0 : 1;
      bend("spine_02", w * 0.8, 0.16, 0, -p.side * (0.07 + 0.05 * p.phase));
      const yaw = body.parent?.rotation.y ?? 0;
      const { x, z } = body.parent?.position ?? center;
      const gap = Math.max(0.01, Math.hypot(p.x - x, p.z - z));
      const k = Math.max(0, gap - 0.17) / gap;
      grip.set(x + (p.x - x) * k, p.y + 0.05 * p.phase, z + (p.z - z) * k);
      outward.set(p.side * Math.cos(yaw), -0.5, -p.side * Math.sin(yaw));
      reach(near, grip, outward, w * 0.9);
      const { shoulder } = arms[1 - near]!;
      if (!shoulder) return;
      shoulder.getWorldPosition(center);
      grip.copy(center);
      const s = -p.side;
      grip.x += s * 0.2 * Math.cos(yaw) + 0.24 * Math.sin(yaw);
      grip.z += -s * 0.2 * Math.sin(yaw) + 0.24 * Math.cos(yaw);
      grip.y -= p.defending ? 0.24 : 0.36;
      outward.set(s * Math.cos(yaw), -0.4, -s * Math.sin(yaw));
      reach(1 - near, grip, outward, w * 0.75);
      return;
    }
    if (kind === "chest") {
      // Göğüs topa açılır, temasta geri çekilir; kollar yanlarda.
      const give = ramp(-0.06, 0.12, p.phase);
      legs(w, 0.16 + 0.14 * give, 0, 0.14);
      spine(w, -0.4 - 0.12 * give);
      bend("neck_01", w, 0.42);
      root.updateWorldMatrix(true, true);
      ground(true);
      const yaw = body.parent?.rotation.y ?? 0;
      for (const i of [0, 1]) {
        const s = i === 0 ? 1 : -1;
        const { shoulder } = arms[i]!;
        if (!shoulder) continue;
        shoulder.getWorldPosition(center);
        grip.copy(center);
        grip.x += s * 0.42 * Math.cos(yaw) + 0.08 * Math.sin(yaw);
        grip.z += -s * 0.42 * Math.sin(yaw) + 0.08 * Math.cos(yaw);
        grip.y -= 0.16;
        outward.set(-Math.sin(yaw), -0.6, -Math.cos(yaw));
        reach(i, grip, outward, w);
      }
      return;
    }
    if (kind === "punch") {
      // Koşudan tek ayakla yükselir; yumruklar önce göğüste toplanır, topa doğru açılır.
      const fly = Math.max(0, 1 - (p.phase / 0.3) ** 2);
      bend("thigh_l", w, -0.15 - 1.15 * fly);
      bend("calf_l", w, 0.3 + 1.25 * fly);
      bend("thigh_r", w, 0.1 * fly);
      bend("calf_r", w, 0.25 - 0.05 * fly);
      spine(w, 0.1 - 0.22 * fly + 0.4 * ramp(0, 0.22, p.phase));
      body.position.y += 0.44 * fly * w;
      root.updateWorldMatrix(true, true);
      const out = ramp(-0.2, -0.01, p.phase);
      const yaw = body.parent?.rotation.y ?? 0;
      for (const i of [0, 1]) {
        const s = i === 0 ? 1 : -1;
        const { shoulder } = arms[i]!;
        if (!shoulder) continue;
        shoulder.getWorldPosition(center);
        // Toplanmış yumruk: çenenin önünde.
        center.x += 0.24 * Math.sin(yaw) - s * 0.08 * Math.cos(yaw);
        center.z += 0.24 * Math.cos(yaw) + s * 0.08 * Math.sin(yaw);
        center.y += 0.08;
        grip.set(p.x + s * 0.07 * Math.cos(yaw), p.y - 0.14, p.z - s * 0.07 * Math.sin(yaw));
        grip.x -= 0.1 * Math.sin(yaw);
        grip.z -= 0.1 * Math.cos(yaw);
        // Tek yumrukta öteki kol dengede, göğsün önünde kalır.
        grip.lerp(center, p.side && i === 1 ? 1 : 1 - out);
        outward.set(s * 0.8 * Math.cos(yaw), -0.6, -s * 0.8 * Math.sin(yaw));
        reach(i, grip, outward, w);
        // Parmaklar avuca kapanır: eldiven yumruk olur.
        const end = i === 0 ? "_l" : "_r";
        for (const digit of ["index", "middle", "ring", "pinky"]) {
          bend(digit + "_01" + end, w, 1.3);
          bend(digit + "_02" + end, w, 1.65);
          bend(digit + "_03" + end, w, 0.9);
        }
        bend("thumb_02" + end, w, 0.5);
        bend("thumb_03" + end, w, 0.6);
      }
      return;
    }
    if (kind === "claim") {
      // Kaleci tek dizini kaldırarak sıçrar, topu en yüksekte alıp göğsüne çeker.
      const hop = 0.34 * Math.max(0, 1 - (p.phase / 0.27) ** 2);
      const fly = hop / 0.34;
      bend("thigh_l", w, -0.2 - 1.05 * fly);
      bend("calf_l", w, 0.35 + 1.1 * fly);
      bend("thigh_r", w, -0.2 + 0.1 * fly);
      bend("calf_r", w, 0.35 - 0.1 * fly);
      spine(w, 0.12 - 0.2 * fly);
      body.position.y += hop * w;
      root.updateWorldMatrix(true, true);
      holdBall(p, w, ramp(1.35, 1.8, p.y));
    }
  };
}

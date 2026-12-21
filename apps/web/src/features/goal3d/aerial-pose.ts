import * as THREE from "three";
import { BALL_R } from "./ball";
import type { AirStep } from "./aerial";
import type { footwork } from "./footwork";

const ramp = (a: number, b: number, t: number) => THREE.MathUtils.smoothstep(t, a, b);
const laces = { kind: "instep", opening: 0.12, pitch: 0.53 } as const;

export function aerialPose(
  root: THREE.Object3D,
  body: THREE.Group,
  feet: ReturnType<typeof footwork>,
  bend: (name: string, w: number, x: number, y?: number, z?: number) => void,
  ground: (planted: boolean) => void,
) {
  const head = root.getObjectByName("Head"),
    hip = root.getObjectByName("pelvis");
  const point = new THREE.Vector3();
  return (p: AirStep) => {
    const { kind, defending, foot, weight: w, yaw } = p;
    if (!w) return;
    const header = kind === "header",
      high = kind === "scissor" && !defending;
    const t = p.phase + (defending && header ? 0.036 : 0);
    const lift = p.jump;
    const span = Math.sqrt((2 * lift) / 9.81);
    const air = lift > 0 ? Math.max(0, lift - 4.905 * t * t) : 0;
    const flight = lift > 0 ? air / lift : 0;
    const load = ramp(-0.52, -0.34, t) * (1 - ramp(-0.34, -0.19, t));
    const land = ramp(span - 0.08, span + 0.065, t) * (1 - ramp(span + 0.065, span + 0.36, t));
    const drive = ramp(-0.165, 0.085, t),
      back = ramp(-0.42, -0.17, t) * (1 - drive);
    const finish = ramp(0.025, 0.21, t) * (1 - ramp(0.21, 0.46, t));
    const lead = defending ? -foot : foot;
    const brace = high ? ramp(0.12, 0.36, t) * (1 - ramp(0.66, 1.1, t)) : 0;
    const volley = !header && !defending;
    const turn = lead * (0.32 * back - 0.36 * drive * (1 - ramp(0.11, 0.37, t)));
    const bank = high
      ? 1.34 * ramp(-0.31, -0.015, t) * (1 - ramp(0.33, 0.79, t))
      : volley
        ? 0.31 * (back + drive) * (1 - ramp(0.1, 0.39, t))
        : 0;
    bend("pelvis", w, 0.07 * load, turn, foot * bank);
    for (const sign of [1, -1]) {
      const end = sign === 1 ? "_l" : "_r";
      const active = lead === sign;
      const tuck = 0.52 * load + 0.58 * land;
      let thigh = 0.36 + tuck,
        calf = 0.68 + 1.55 * tuck;
      if (header) {
        // Tek diz öne kalkar. Arkadaki bacak itişten sonra uzar.
        thigh += flight * (active ? 0.67 : -0.44);
        calf += flight * (active ? 0.35 : -0.34);
      } else if (volley && active) {
        thigh +=
          THREE.MathUtils.lerp(-0.49 * back, 1.38 + 0.16 * finish, ramp(-0.22, 0.055, t)) *
          (1 - ramp(0.12, 0.39, t));
        calf += 1.05 * back - 0.41 * ramp(-0.14, 0, t) * (1 - ramp(0.05, 0.21, t));
      } else if (high) {
        thigh -= 0.58 * flight;
        calf -= 0.42 * flight;
      }
      if (high) {
        thigh = THREE.MathUtils.lerp(thigh, active ? 1.31 : 0.64, brace);
        calf = THREE.MathUtils.lerp(calf, active ? 1.53 : 1.07, brace);
      }
      bend("thigh" + end, w, -thigh, 0, -sign * (0.15 + 0.19 * flight + 0.15 * brace));
      bend("calf" + end, w, calf);
      bend("foot" + end, w, thigh - calf + 0.48 * flight, 0.08 * sign);
      const counter = (active ? -1 : 1) * (0.63 * back - 0.51 * drive);
      bend(
        "upperarm" + end,
        w,
        0.23 + counter + (high && active ? 0.56 * flight : 0) + brace * (active ? 0.58 : 0.15),
        0,
        -sign * (0.89 - 0.43 * flight - 0.23 * back + (active ? 0 : 0.57 * brace)),
      );
      bend("lowerarm" + end, w, 0.5 + 0.28 * back + 0.21 * land);
    }
    // Göğüs önce açılır. Başın öne gidişi boyun ve iki omura dağıtılır.
    const nod = ramp(-0.113, 0.051, t) * (1 - ramp(0.12, 0.39, t));
    bend(
      "spine_01",
      w,
      header ? 0.08 - 0.29 * back + 0.28 * nod : 0.19 - 0.24 * back + 0.37 * brace,
      -turn * 0.65,
      lead * (header ? 0.11 * flight : 0.08),
    );
    bend("spine_02", w, header ? 0.115 * nod - 0.06 * back : 0.06 + 0.14 * brace, -turn * 0.26);
    bend(
      "neck_01",
      w,
      header ? -0.17 * back + 0.14 * nod : 0.1 + 0.15 * brace,
      0,
      -foot * bank * 0.51,
    );
    if (header && p.shoulder) {
      // Omuzlar yükselişte kapanır, inişte serbest kol dengeyi toplar.
      // Alın kilidi en son uygulandığı için kafa vuruşu kaymaz.
      const side = Math.sign(p.shoulder);
      const tension = w * Math.abs(p.shoulder);
      const brace = tension * ramp(-0.36, -0.12, t) * (1 - ramp(0.025, 0.18, t));
      const separate = tension * ramp(0.018, 0.18, t) * (1 - ramp(0.24, 0.52, t));
      const inside = side > 0 ? "_l" : "_r",
        outside = side > 0 ? "_r" : "_l";
      bend("spine_02", brace, 0.065, side * 0.21, -side * (defending ? 0.25 : 0.15));
      bend("upperarm" + inside, brace, 0.52, side * 0.28, -side * 1.02);
      bend("lowerarm" + inside, brace, 1.24);
      bend("upperarm" + outside, Math.max(brace, separate), -0.21, 0, side * 0.14);
      bend("spine_01", separate, 0.34, -side * 0.21, side * 0.27);
      bend("thigh" + outside, separate, -0.74, 0, side * 0.33);
      bend("calf" + outside, separate, 1.22);
      body.position.x += side * (0.055 * brace - (defending ? 0.22 : 0.14) * separate);
    }
    const previous = body.position.y;
    ground(true);
    if (hip && lift) {
      // Parabol kalçayı taşır. Bacağı toplamak fazladan sıçrama üretmez.
      const floor = hip.getWorldPosition(point).y;
      const spring = high ? 0.91 : 1.0;
      body.position.y +=
        (spring + air - floor) *
        ramp(-span - 0.07, -span + 0.05, t) *
        (1 - ramp(span - 0.08, span + 0.06, t));
      if (high) {
        const roll = ramp(0.07, 0.39, t) * (1 - ramp(0.57, 1.04, t));
        body.position.y += (0.31 - hip.getWorldPosition(point).y) * roll;
        ground(false);
      }
    }
    body.position.y = THREE.MathUtils.lerp(previous, body.position.y, w);
    if (defending) {
      ground(false);
      return;
    }
    if (header && head) {
      const touch = ramp(-0.27, -0.025, t) * (1 - ramp(0.018, 0.235, t));
      // Alın yüzeyi topun arka yarım küresine değer, sonra baş öne devam eder.
      const forehead = head.localToWorld(point.set(0, 0.148, 0.082));
      const offset =
        (p.x - forehead.x) * Math.sin(yaw) + (p.z - forehead.z) * Math.cos(yaw) - BALL_R;
      const side = (p.x - forehead.x) * Math.cos(yaw) - (p.z - forehead.z) * Math.sin(yaw);
      body.position.z += touch * (offset + 1.65 * Math.min(t, 0) + 1.65 * Math.max(0, t - 0.018));
      body.position.x += touch * side;
      body.position.y += touch * (p.height + BALL_R - forehead.y);
    } else if (volley) {
      const meet = ramp(-0.169, -0.053, t) * (1 - ramp(0.043, 0.161, t));
      const lock = ramp(-0.19, -0.075, t) * (1 - ramp(0.065, 0.21, t));
      const before = Math.min(0, t + 0.012),
        after = Math.max(0, t - 0.016);
      const swing = Math.sin(13 * Math.max(-0.11, Math.min(0.11, before + after)));
      if (lock)
        feet.impact(
          foot,
          laces,
          yaw,
          p.x,
          p.z,
          -foot * 0.16 * swing,
          p.height - 0.26 * swing * swing + after,
          (swing < 0 ? 0.95 : 0.53) * swing,
          meet,
          lock,
        );
    }
    ground(false);
  };
}

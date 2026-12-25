import { flairPath } from "./player-motion";
import * as THREE from "three";
import type { DuelCue } from "./duels";

const ramp = THREE.MathUtils.smoothstep;

/** Çalım ve müdahalede tüm gövdenin oynadığı hareketler (encounter.ts sahneleri). */
export const DUEL_ACTS = ["lunge", "wrongfoot", "stagger", "scissors"] as const;
export type DuelAct = (typeof DUEL_ACTS)[number];
export const isDuelAct = (kind: DuelCue["kind"]): kind is DuelAct =>
  (DUEL_ACTS as readonly string[]).includes(kind);

/**
 * `lunge`: savunmacı bacağını uzatıp dizinin üstüne çöker, top ayağının yanından kaçar.
 * `wrongfoot`: ağırlığı ters ayakta kalır, kollarıyla dengesini arar. `stagger`: topu kaptıran
 * birkaç kısa adımla savrulur. `scissors`: ayak topun önünden dolanır.
 */
export function duelPose(
  body: THREE.Object3D,
  bend: (name: string, weight: number, x: number, y?: number, z?: number) => void,
  ground: (planted: boolean) => void,
) {
  return ({ kind, flair, weight: w, elapsed: t, foot }: DuelCue) => {
    const near = foot > 0 ? "_l" : "_r";
    const far = foot > 0 ? "_r" : "_l";
    if (flair) {
      // Aynı temas eğrisiyle omuz aldatması, destek dizi ve iç/dış ayak.
      const path = flairPath(flair, t);
      const swing = path.side / 5.65,
        chop = path.back / 3.7;
      const feint = flairPath(flair, t + 0.065).side / 5.65;
      const lift = flair === "double" ? Math.sin(Math.PI * ramp(t, -0.28, -0.04)) : chop;
      const plant =
        flair === "double" && t < -0.04 ? ramp(t, -0.3, -0.2) * (1 - ramp(t, -0.17, -0.04)) : 0;
      for (const [end, q] of [
        [near, 1 - plant],
        [far, plant],
      ] as const) {
        const sign = end === near ? foot : -foot;
        bend(
          "thigh" + end,
          w,
          -0.58 - q * (0.18 + 0.24 * lift),
          0,
          -sign * 0.18 - foot * q * (0.58 * swing - 0.27 * chop),
        );
        bend("calf" + end, w, 1.06 + q * (0.85 * chop + 0.38 * lift - 0.51));
        bend(
          "foot" + end,
          w,
          -0.46 + q * (0.53 - 0.43 * chop),
          foot * q * (0.65 * swing - 0.5 * chop),
        );
        bend("upperarm" + end, w, sign * foot * 0.54 * feint, 0, -sign * (0.83 + 0.34 * lift));
        bend("lowerarm" + end, w, 0.68);
      }
      bend("spine_01", w, 0.26 + 0.15 * chop, -foot * 0.51 * feint, foot * 0.27 * feint);
      bend("neck_01", w, 0.05, foot * 0.3 * feint);
      body.position.x = -foot * 0.14 * feint * w;
      body.rotation.z = foot * w * 0.13 * feint;
    } else if (kind === "scissors") {
      // Ayak içeriden dışarıya topun önünden geçer, omuz aynı yana düşer.
      const p = ramp(t, -0.55, -0.06);
      const lift = Math.sin(Math.PI * p);
      const swing = Math.cos(Math.PI * p);
      bend("thigh" + near, w, -0.42 - 0.5 * lift, 0, -foot * (0.12 - 0.42 * swing));
      bend("calf" + near, w, 0.42 + 0.35 * lift);
      bend("foot" + near, w, 0.2 * lift, foot * 0.3);
      bend("thigh" + far, w, -0.42, 0, foot * 0.1);
      bend("calf" + far, w, 0.86);
      bend("foot" + far, w, -0.42);
      bend("spine_01", w, 0.24, -foot * 0.2 * swing, foot * 0.22 * swing);
      bend("spine_02", w, 0.1, -foot * 0.24 * swing, foot * 0.12 * swing);
      bend("neck_01", w, 0.12, foot * 0.2 * swing);
      bend("upperarm" + near, w, 0.15, 0, -foot * 0.85);
      bend("upperarm" + far, w, -0.3, 0, foot * 0.95);
      bend("lowerarm_l", w, 0.55);
      bend("lowerarm_r", w, 0.55);
      body.position.x = -foot * 0.09 * swing * w;
    } else if (kind === "lunge") {
      const out = ramp(t, -0.24, 0.02);
      // Top geçince gövde hamlenin arkasından savrulur, baş topu arar.
      const miss = ramp(t, 0.08, 0.36);
      bend("thigh" + near, w, -1.02 * out, 0, -foot * (0.24 + 0.16 * out));
      bend("calf" + near, w, 0.62 - 0.5 * out);
      bend("foot" + near, w, 0.34 * out, -foot * 0.2);
      bend("thigh" + far, w, -0.3 + 0.34 * out, 0, foot * 0.22);
      bend("calf" + far, w, 0.62 + 0.62 * out);
      bend("foot" + far, w, -0.3 - 0.1 * out);
      bend("pelvis", w, 0.06, foot * 0.24 * out, 0);
      bend("spine_01", w, 0.42 + 0.24 * miss, foot * (0.1 - 0.5 * miss), foot * 0.16 * out);
      bend("spine_02", w, 0.16, -foot * 0.36 * miss, 0);
      bend("neck_01", w, -0.32, -foot * 0.5 * miss);
      bend("upperarm" + near, w, 0.5 * out, 0, -foot * (0.72 + 0.35 * miss));
      bend("upperarm" + far, w, -0.62 * out, 0, foot * (0.95 + 0.2 * miss));
      bend("lowerarm_l", w, 0.42);
      bend("lowerarm_r", w, 0.42);
    } else if (kind === "wrongfoot") {
      const load = ramp(t, -0.2, 0.08);
      const save = ramp(t, 0.3, 0.7);
      const tilt = foot * (0.34 * load - 0.42 * save);
      // Basan dış ayakta diz çöker, öteki bacak açıkta kalır.
      bend("thigh" + near, w, -0.86 * load, 0, -foot * 0.34);
      bend("calf" + near, w, 1.4 * load);
      bend("foot" + near, w, -0.5 * load);
      bend("thigh" + far, w, -0.12 - 0.5 * save, 0, foot * (0.62 - 0.34 * save));
      bend("calf" + far, w, 0.16 + 0.7 * save);
      bend("foot" + far, w, -0.06, 0, -foot * 0.24);
      bend("spine_01", w, 0.34, -foot * 0.42 * save, -tilt);
      bend("spine_02", w, 0.14, -foot * 0.34 * save, -tilt * 0.5);
      bend("neck_01", w, -0.24, -foot * 0.5 * save, tilt * 0.7);
      bend("upperarm" + near, w, 0.32 - 0.7 * save, 0, -foot * (1.1 - 0.3 * save));
      bend("upperarm" + far, w, -0.44 + 0.6 * save, 0, foot * (0.85 + 0.5 * save));
      bend("lowerarm_l", w, 0.5);
      bend("lowerarm_r", w, 0.5);
      body.position.x = foot * 0.1 * load * (1 - save) * w;
    } else if (kind === "stagger") {
      const hit = ramp(t, -0.04, 0.14);
      const back = 1 - ramp(t, 0.45, 1);
      const step = Math.sin(Math.max(0, t) * 11);
      const force = hit * back;
      bend("spine_01", w, 0.2 + 0.4 * force, foot * 0.36 * force, foot * 0.36 * force);
      bend("spine_02", w, 0.1 + 0.14 * force, foot * 0.24 * force, foot * 0.14 * force);
      bend("neck_01", w, -0.2, -foot * 0.45 * force, -foot * 0.16 * force);
      for (const s of [1, -1]) {
        const end = s > 0 ? "_l" : "_r";
        const up = Math.max(0, s * foot * step);
        bend("thigh" + end, w, -0.36 - 0.72 * up * back, 0, -s * 0.2);
        bend("calf" + end, w, 0.6 + 0.62 * up * back);
        bend("foot" + end, w, -0.26);
        bend("upperarm" + end, w, s * foot * 0.62 * force, 0, -s * (0.62 + 0.55 * force));
        bend("lowerarm" + end, w, 0.45);
      }
      body.rotation.z = -foot * 0.16 * force * w;
    }
    ground(true);
  };
}

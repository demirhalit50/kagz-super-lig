import * as THREE from "three";
import type { ClipAction } from "./clip";
import type { footwork } from "./footwork";
import { PASS_STYLES } from "./pass-kinds";
import { IMPACT } from "./strike";

type Bend = (name: string, weight: number, x: number, y?: number, z?: number) => void;
const ramp = (a: number, b: number, t: number) => THREE.MathUtils.smoothstep(t, a, b);

/** Pasın türe göre gövdesi ve bacağı. Hedefler saha uzayında: her koşu klibinde aynı yere değer. */
export function passPose(bend: Bend, feet: ReturnType<typeof footwork>) {
  /** Kalça, omuz ve kollar. `phase` topa değme anından itibaren saniye. */
  function body(a: ClipAction, phase: number) {
    if (!a.pass) return;
    const s = PASS_STYLES[a.pass.kind];
    const foot = a.kick?.foot ?? -1;
    const w = ramp(-0.24, -0.12, phase) * (1 - ramp(0.16 + s.hold, 0.34 + s.hold, phase));
    if (w <= 0) return;
    // Kalça vuruştan hemen önce açılır, omuzlar ters yönde kapanır.
    const turn = 2 * ramp(-0.13, 0.09, phase) - 1;
    bend("pelvis", 0.8 * w, 0.04, -foot * s.coil * turn, -foot * 0.05);
    bend("spine_01", w, s.lean, foot * s.coil * 0.8 * turn, foot * 0.07);
    bend("spine_02", w, 0.55 * s.lean, foot * s.coil * 0.55 * turn, 0);
    // Destek tarafındaki kol öne ve yana açılır, vuran taraftaki geride kalır.
    for (const sign of [1, -1]) {
      const end = sign === 1 ? "_l" : "_r";
      const near = sign === foot ? -1 : 1;
      bend(
        "upperarm" + end,
        w,
        -near * s.coil * 1.15 * turn - 0.1,
        0,
        -sign * (near > 0 ? s.arm : 0.72 * s.arm),
      );
      bend("lowerarm" + end, w, 0.34 + (near > 0 ? 0.12 : 0.34));
    }
    // Vururken göz topta; top çıkınca baş kalkar.
    bend("neck_01", w, 0.15 - 0.26 * ramp(0.03, 0.16, phase), foot * -0.2 * s.coil * turn);
  }

  /** Bacak: geri açılma, topa değme ve takip. Değme anında krampon küreye tam oturur. */
  function leg(a: ClipAction, phase: number) {
    const { pass, stance } = a;
    if (!pass || !stance) return false;
    const s = PASS_STYLES[pass.kind];
    const foot = a.kick?.foot ?? -1;
    const w = ramp(-0.19, -0.095, phase) * (1 - ramp(0.075 + s.hold, 0.2 + s.hold, phase));
    // Destek krampon hedefe bakar.
    feet.support(
      foot,
      stance.yaw + pass.frame,
      ramp(-0.2, -0.1, phase) * (1 - ramp(0.06, 0.2, phase)),
    );
    if (w <= 0) return true;
    const path = a.drive;
    const speed = path ? Math.hypot(path.dx, path.dz) / (path.end - path.release) : 9;
    const before = Math.min(0, phase + IMPACT),
      after = Math.max(0, phase - IMPACT);
    const back = Math.sin(Math.min(Math.PI / 2, -before * 13));
    const out = Math.sin(Math.min(Math.PI / 2, after * 13));
    // Ayak topu geçip içinden çıkmasın: takibin hızı topunkinden düşük kalır.
    const reach = Math.min(s.follow * out, 0.62 * speed * after);
    const contact = 0.002 * THREE.MathUtils.clamp(phase / IMPACT, -1, 1);
    if (pass.kind === "heel") {
      const z = 0.187 + s.back * back - reach - contact;
      feet.step(
        foot,
        foot,
        { x: stance.x, z: stance.z, yaw: stance.yaw + pass.frame },
        // Topun üstünden geçen ayak önde iner, topukla geri çekilir.
        {
          u: 0.01,
          y: 0.112 + s.lift * back * (1.6 - 0.6 * back) + s.loft * out,
          z,
          yaw: 0,
          pitch: -0.12 + 0.5 * out,
        },
        w,
      );
      return true;
    }
    return feet.impact(
      foot,
      { kind: "placed", opening: s.opening, pitch: s.pitch, touch: s.touch },
      stance.yaw,
      stance.x,
      stance.z,
      foot * s.wrap * (0.5 * back - out),
      s.lift * back * back + s.loft * out * out,
      -s.back * back + reach + contact,
      w,
      w,
    );
  }

  /** Koşarken hedefe bakış ve seyrek el işareti. `yaw`: hedefin gövdeye göre açısı. */
  function look(yaw: number, weight: number, point: number) {
    const turn = THREE.MathUtils.clamp(yaw, -1.15, 1.15);
    bend("neck_01", weight, -0.1, turn * 0.78);
    bend("spine_02", weight * 0.5, 0.05, turn * 0.3);
    if (point <= 0) return;
    const sign = turn >= 0 ? 1 : -1;
    const end = sign > 0 ? "_l" : "_r";
    bend(
      "upperarm" + end,
      point,
      -1.12 + 0.3 * Math.abs(turn),
      0,
      -sign * (0.35 + 0.5 * Math.abs(turn)),
    );
    bend("lowerarm" + end, point, 0.24);
  }
  return { body, leg, look };
}

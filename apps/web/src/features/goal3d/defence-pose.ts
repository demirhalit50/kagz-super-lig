import * as THREE from "three";
import type { GuardCue } from "./defence";
import type { footwork } from "./footwork";

const ramp = THREE.MathUtils.smoothstep;
const clamp = THREE.MathUtils.clamp;

/** Bileğin çimden yüksekliği (m; ayak düz basarken). */
const ANKLE = 0.105;
/** Karşılamada ayakların kalçadan yana ve öne arkaya açıklığı (m). */
const WIDTH = 0.27;
const STAGGER = 0.17;

interface Foot {
  x: number;
  z: number;
  fromX: number;
  fromZ: number;
  /** Havadaki adımın başı (maç sn); yerdeyse −1. */
  start: number;
  yaw: number;
}

/**
 * Savunmacının vücudu: kalça iner, dizler kırılır, gövde öne eğilir, kollar açılır. Ayaklar koşu
 * klibinden değil gerçek adımlardan gelir: basan ayak sahada aynı noktada kalır, gövde ondan
 * uzaklaşınca kalkıp gidilen yöne basar. Böylece geri geri ve yana kapatırken ayak kaymaz ve
 * bacaklar çaprazlanmaz. Koşu pozundan sonra çağrılır, `weight` kadar üstüne yazar.
 */
export function defencePose(
  body: THREE.Object3D,
  bend: (name: string, weight: number, x: number, y?: number, z?: number) => void,
  feet: ReturnType<typeof footwork>,
) {
  const planted: [Foot, Foot] = [0, 1].map(() => ({
    x: 0,
    z: 0,
    fromX: 0,
    fromZ: 0,
    start: -1,
    yaw: 0,
  })) as [Foot, Foot];
  let active = false;
  let last: GuardCue | undefined;
  let lastT = -Infinity;
  /** Duruşun ekrandaki ağırlığı: hedefe yumuşayarak gider. */
  let held = 0;
  let lastX = 0;
  let lastZ = 0;
  let vx = 0;
  let vz = 0;

  /** Ayağın gövdeye göre asıl yeri (dünya). `i` 0 sol, 1 sağ. */
  const home = (i: number, x: number, z: number, yaw: number, cue: GuardCue) => {
    const sign = i === 0 ? 1 : -1;
    const wide = sign * (WIDTH + 0.05 * cue.low);
    const ahead = STAGGER * clamp(cue.side * sign, -1, 1);
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    return [x + wide * cos + ahead * sin, z - wide * sin + ahead * cos] as const;
  };

  function stepping(cue: GuardCue, x: number, z: number, yaw: number, t: number, dt: number) {
    if (!active || dt < 0 || Math.hypot(x - lastX, z - lastZ) > Math.max(1, dt * 13)) {
      planted.forEach((f, i) => {
        [f.x, f.z] = home(i, x, z, yaw, cue);
        f.start = -1;
        f.yaw = yaw;
      });
      vx = vz = 0;
    } else if (dt > 1e-4) {
      const k = 1 - Math.exp(-dt * 12);
      vx += ((x - lastX) / dt - vx) * k;
      vz += ((z - lastZ) / dt - vz) * k;
    }
    active = true;
    lastX = x;
    lastZ = z;
    const speed = Math.hypot(vx, vz);
    // Hızlandıkça adım uzar ve sıklaşır; yavaşken kısa ayak değiştirmeler.
    const time = 0.24 - 0.08 * ramp(speed, 1, 4.5);
    const spread = 0.13 + 0.05 * speed;
    const gaps = planted.map((f, i) => {
      const [hx, hz] = home(i, x, z, yaw, cue);
      return f.start >= 0 ? -1 : Math.hypot(hx - f.x, hz - f.z);
    });
    const airborne = planted.some((f) => f.start >= 0);
    const next = gaps[0]! >= gaps[1]! ? 0 : 1;
    if (dt > 0 && !airborne && gaps[next]! > spread) {
      const f = planted[next]!;
      f.fromX = f.x;
      f.fromZ = f.z;
      f.start = t;
    }
    return planted.map((f, i) => {
      if (f.start < 0) return { x: f.x, z: f.z, lift: 0, yaw: f.yaw };
      const p = clamp((t - f.start) / time, 0, 1);
      // Basacağı yer: adım bitince ve sonraki basışın ortasında kalçanın altında olacak nokta.
      const lead = time * (1 - p) + time * 0.62;
      const [hx, hz] = home(i, x + vx * lead, z + vz * lead, yaw, cue);
      const u = ramp(p, 0, 1);
      const at = {
        x: f.fromX + (hx - f.fromX) * u,
        z: f.fromZ + (hz - f.fromZ) * u,
        lift: (0.05 + 0.025 * speed) * Math.sin(Math.PI * p),
        yaw,
      };
      f.x = at.x;
      f.z = at.z;
      f.yaw = yaw;
      if (p >= 1) f.start = -1;
      return at;
    });
  }

  function guard(
    next: GuardCue | undefined,
    x: number,
    z: number,
    yaw: number,
    t: number,
    dt: number,
    snap: boolean,
  ) {
    // Rakip pası bırakıp öteki alana kadar duruş bozulmaz: çabuk çömelir, yavaş doğrulur. Koşmaya
    // başlayan hemen doğrulur.
    const fresh = snap || t < lastT || t - lastT > 0.4;
    lastT = t;
    if (fresh) active = false;
    if (next) last = next;
    const goal = ramp(next?.weight ?? 0, 0.12, 0.55);
    const pace = Math.hypot(vx, vz);
    const rate = goal > held ? 13 : next?.kind === "block" ? 20 : 2.6 + 9 * ramp(pace, 3, 5.5);
    held = fresh ? goal : held + (goal - held) * (1 - Math.exp(-Math.max(0, dt) * rate));
    const cue = next ?? last;
    if (!cue || held <= 0.02) {
      active = false;
      return;
    }
    const w = held;
    if (cue.kind === "chase") {
      // Dönüp kalkma: gövde alçalır, omuz dönülen yana düşer, kol dengelemek için açılır.
      active = false;
      const drop = cue.low;
      bend("spine_01", 0.7 * w, 0.22 + 0.3 * drop, 0, cue.side * 0.16 * drop);
      bend("spine_02", 0.6 * w, 0.14 + 0.1 * drop, cue.side * 0.24 * drop, 0);
      bend("neck_01", 0.7 * w, -0.24, cue.side * 0.2, 0);
      const s = cue.side > 0 ? 1 : -1;
      bend(s > 0 ? "upperarm_l" : "upperarm_r", w * drop, 0.1, 0, -s * 0.42);
      body.position.y -= 0.06 * w * drop;
      return;
    }
    const steps = stepping(cue, x, z, yaw, t, dt);
    const reach = cue.kind === "block" ? (cue.reach ?? 0) : 0;
    const speed = Math.hypot(vx, vz);
    const high = cue.shield === "jump";
    const chest = high || cue.shield === "body";
    const drop =
      cue.kind === "block"
        ? chest
          ? 0.11 - (high ? 0.32 : 0.07) * reach
          : 0.13 + 0.12 * reach
        : 0.09 + 0.1 * cue.low;
    // Koşu klibinin kalça sallanması ve yatışı adımlarla birlikte söner.
    body.position.set(body.position.x * (1 - w), body.position.y * (1 - w) - drop * w, 0);
    body.rotation.z *= 1 - w;
    const s = cue.side >= 0 ? 1 : -1;
    if (cue.kind === "block") {
      // Siper: göğüs topa dönük, uzatılan bacaktan ters yana yatar, kollar arkada (el değmesin).
      body.position.x -= s * 0.1 * reach * w;
      bend("pelvis", w, 0.1, 0, s * 0.12 * reach);
      bend(
        "spine_01",
        w,
        chest ? 0.14 - 0.12 * reach : 0.24,
        chest ? s * 0.42 * reach : 0,
        s * 0.16 * reach,
      );
      bend("spine_02", w, 0.1, 0, s * 0.08 * reach);
      bend("neck_01", w, -0.12, 0, -s * 0.14 * reach);
      for (const i of [1, -1]) {
        const end = i === 1 ? "_l" : "_r";
        bend("upperarm" + end, w, chest ? 0.7 : 0.55, 0, -i * (chest ? 0.48 : 1.12));
        bend("lowerarm" + end, w, 0.35, 0, 0);
      }
    } else {
      const lead = clamp(cue.side, -1, 1);
      const busy = 0.05 * Math.sin(t * 5.1) * (1 - ramp(speed, 0.2, 1.5));
      bend("pelvis", w, 0.16 + 0.1 * cue.low, 0, 0);
      bend("spine_01", w, 0.2 + 0.14 * cue.low, -lead * 0.08, 0);
      bend("spine_02", w, 0.1, -lead * 0.16, 0);
      bend("neck_01", w, -0.3 - 0.12 * cue.low, lead * 0.3, 0);
      for (const i of [1, -1]) {
        const end = i === 1 ? "_l" : "_r";
        // Öndeki kol rakibe doğru açık, arkadaki dengede.
        const front = 0.5 + 0.5 * lead * i;
        bend("upperarm" + end, w, -0.1 - 0.42 * front + busy * i, 0, -i * (0.56 + 0.2 * cue.low));
        bend("lowerarm" + end, w, 0.72 + 0.12 * (1 - front) + busy, 0, 0);
      }
    }
    for (const i of [0, 1]) {
      const sign = i === 0 ? 1 : -1;
      const at = steps[i]!;
      let { x: px, z: pz, lift } = at;
      let pitch = lift > 0 ? 0.16 * Math.min(1, lift / 0.08) : 0;
      if (high) lift += 0.19 * reach;
      if (!chest && reach && sign === s) {
        // Uzatılan bacak: topun çizgisine, çime yakın; ayağın içi topa dönük.
        const sin = Math.sin(yaw);
        const cos = Math.cos(yaw);
        const across = s * (0.28 + 0.52 * reach);
        const ahead = 0.06 + 0.2 * reach;
        px += (x + across * cos + ahead * sin - px) * reach;
        pz += (z - across * sin + ahead * cos - pz) * reach;
        lift += (0.1 - lift) * reach;
        pitch *= 1 - reach;
      }
      const turnOut = 0.12 + (!chest && reach && sign === s ? 0.5 * reach : 0);
      feet.step(
        1,
        sign,
        { x: px, z: pz, yaw: at.yaw },
        { u: 0, z: 0, y: ANKLE + lift, yaw: sign * turnOut, pitch },
        w,
      );
    }
  }
  return { guard, active: () => active };
}

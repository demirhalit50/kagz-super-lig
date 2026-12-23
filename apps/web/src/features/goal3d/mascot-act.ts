import type { Side } from "@kagz/shared";

/**
 * Maskotun saha kenarındaki hareketi (Burak, 2026-12-23): kendi tribününün önünde gezinir, durunca
 * el sallar, alkış tutturur, kollarını kaldırıp bağırtır, zıplar, dans eder. Takımı gol atınca
 * coşar, yiyince eller başta kalır. Yalnızca maç saatinden hesaplanır, geri sarınca aynıdır.
 */

/** Karşı taç çizgisi ile reklam panosunun arası: yan hakemin (35,3 m) gerisi, panonun (38,9) önü. */
export const MASCOT_Z = -37.45;
/** Ortaya (kulübe, dördüncü hakem) ve köşeye (korner atan) bu kadar yaklaşır. */
const RANGE = { mid: 33, half: 9 };
/** Bir durak: yürü, sonra gösteri yap (sn). */
const STOP = 11;
const WALK = 1.45;
/** Gol sevinci ve üzüntüsü (sn). */
export const JOY = 13;
const GRIEF = 11;

export type Act = "wave" | "clap" | "rouse" | "jump" | "dance";
const ACTS: Act[] = ["wave", "clap", "rouse", "jump", "clap", "dance"];

type Vec = [number, number, number];
/** Kol yönleri: x dışarı, y yukarı, z öne. Açılar radyan. */
export interface Pose {
  hop: number;
  crouch: number;
  lean: number;
  sway: number;
  twist: number;
  head: Vec;
  upperL: Vec;
  foreL: Vec;
  upperR: Vec;
  foreR: Vec;
  /** Öne açılan bacak (sol, sağ) ve diz. */
  legs: [number, number];
  knees: [number, number];
  splay: number;
  tail: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const smooth = (a: number, b: number, v: number) => {
  const u = clamp((v - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
};
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/** En kısa yoldan dönüş. */
const turnTo = (a: number, b: number, k: number) =>
  a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
const mixVec = (a: Vec, b: Vec, k: number): Vec => [
  mix(a[0], b[0], k),
  mix(a[1], b[1], k),
  mix(a[2], b[2], k),
];

export function mixPose(a: Pose, b: Pose, k: number): Pose {
  if (k <= 0) return a;
  if (k >= 1) return b;
  return {
    hop: mix(a.hop, b.hop, k),
    crouch: mix(a.crouch, b.crouch, k),
    lean: mix(a.lean, b.lean, k),
    sway: mix(a.sway, b.sway, k),
    twist: mix(a.twist, b.twist, k),
    head: mixVec(a.head, b.head, k),
    upperL: mixVec(a.upperL, b.upperL, k),
    foreL: mixVec(a.foreL, b.foreL, k),
    upperR: mixVec(a.upperR, b.upperR, k),
    foreR: mixVec(a.foreR, b.foreR, k),
    legs: [mix(a.legs[0], b.legs[0], k), mix(a.legs[1], b.legs[1], k)],
    knees: [mix(a.knees[0], b.knees[0], k), mix(a.knees[1], b.knees[1], k)],
    splay: mix(a.splay, b.splay, k),
    tail: mix(a.tail, b.tail, k),
  };
}

/** Rahat duruş: kollar göbeğin iki yanında açık, hafif yaylanır. */
function idle(s: number): Pose {
  const beat = Math.sin(s * 3.1);
  return {
    hop: 0,
    crouch: 0.012 + 0.012 * beat,
    lean: 0.02,
    sway: 0.05 * Math.sin(s * 1.55),
    twist: 0,
    head: [0.03 * beat, 0.28 * Math.sin(s * 0.7), 0.07 * Math.sin(s * 1.55)],
    upperL: [0.62, -0.78, 0.05],
    foreL: [0.35, -0.85, 0.35],
    upperR: [0.62, -0.78, 0.05],
    foreR: [0.35, -0.85, 0.35],
    legs: [0, 0],
    knees: [0, 0],
    splay: 0.06,
    tail: 0.35 * Math.sin(s * 5),
  };
}

function walk(s: number): Pose {
  // Tombul adım: gövde her adımda yana devrilir.
  const w = Math.sin(s * 6.6);
  const p = idle(s);
  return {
    ...p,
    hop: 0.035 * Math.abs(Math.cos(s * 6.6)),
    crouch: 0.01,
    sway: 0.1 * w,
    twist: 0.12 * w,
    head: [0, 0.1 * w, -0.09 * w],
    upperL: [0.62, -0.72, -0.42 * w],
    foreL: [0.3, -0.72, 0.45 - 0.3 * w],
    upperR: [0.62, -0.72, 0.42 * w],
    foreR: [0.3, -0.72, 0.45 + 0.3 * w],
    legs: [0.5 * w, -0.5 * w],
    knees: [
      0.25 + 0.4 * Math.max(0, Math.cos(s * 6.6)),
      0.25 + 0.4 * Math.max(0, -Math.cos(s * 6.6)),
    ],
  };
}

/** Yaylanarak zıplama: 0–1 çevrim. */
const bounce = (s: number, rate: number, height: number) => {
  const u = (((s * rate) % 1) + 1) % 1;
  const air = clamp((u - 0.28) / 0.6, 0, 1);
  return {
    hop: height * 4 * air * (1 - air),
    crouch: 0.09 * (1 - smooth(0.12, 0.3, u)) * smooth(0, 0.08, u) + 0.05 * smooth(0.88, 1, u),
    air: 4 * air * (1 - air),
  };
};

export function actPose(act: Act, s: number): Pose {
  const p = idle(s);
  if (act === "wave") {
    const k = Math.sin(s * 8.2);
    return {
      ...p,
      sway: -0.1 + 0.03 * k,
      head: [-0.06, 0, 0.12 + 0.05 * k],
      upperR: [0.62, 0.68, 0.12],
      foreR: [0.12 + 0.5 * k, 1, 0.1],
      // Öbür el belde.
      upperL: [0.85, -0.5, -0.12],
      foreL: [-0.75, -0.5, 0.45],
    };
  }
  if (act === "clap") {
    // İki elle başın üstünde alkış: ritim tribünle aynı.
    const k = 0.5 + 0.5 * Math.sin(s * 9.4);
    return {
      ...p,
      crouch: 0.02 + 0.03 * k,
      head: [-0.1, 0, 0.04 * Math.sin(s * 4.7)],
      upperL: [0.55 + 0.25 * k, 0.8, 0.3],
      foreL: [-0.62 + 0.9 * k, 0.85, 0.3],
      upperR: [0.55 + 0.25 * k, 0.8, 0.3],
      foreR: [-0.62 + 0.9 * k, 0.85, 0.3],
    };
  }
  if (act === "rouse") {
    // Avuçlar yukarı: "hep birlikte, daha yüksek".
    const k = 0.5 - 0.5 * Math.cos(s * 5.2);
    return {
      ...p,
      crouch: 0.05 * (1 - k),
      lean: 0.1 - 0.14 * k,
      head: [0.08 - 0.2 * k, 0.2 * Math.sin(s * 0.9), 0],
      upperL: [0.8, -0.45 + 1.0 * k, 0.4],
      foreL: [0.4, -0.1 + 1.0 * k, 0.6],
      upperR: [0.8, -0.45 + 1.0 * k, 0.4],
      foreR: [0.4, -0.1 + 1.0 * k, 0.6],
    };
  }
  if (act === "jump") {
    const b = bounce(s, 1.25, 0.34);
    return {
      ...p,
      hop: b.hop,
      crouch: b.crouch,
      head: [-0.12, 0, 0],
      upperL: [0.72, -0.3 + 1.05 * b.air, 0.1],
      foreL: [0.5, -0.1 + 1.1 * b.air, 0.2],
      upperR: [0.72, -0.3 + 1.05 * b.air, 0.1],
      foreR: [0.5, -0.1 + 1.1 * b.air, 0.2],
      splay: 0.06 + 0.3 * b.air,
    };
  }
  const k = Math.sin(s * 4.6);
  const up = Math.max(0, k);
  const down = Math.max(0, -k);
  return {
    ...p,
    crouch: 0.03 + 0.03 * Math.cos(s * 9.2),
    sway: 0.17 * k,
    twist: 0.3 * k,
    head: [0, -0.25 * k, 0.16 * k],
    upperL: [0.7, -0.35 + 1.2 * up, 0.3],
    foreL: [0.1, 0.25 + 0.8 * up, 0.5],
    upperR: [0.7, -0.35 + 1.2 * down, 0.3],
    foreR: [0.1, 0.25 + 0.8 * down, 0.5],
    legs: [0.18 * up, 0.18 * down],
    knees: [0.45 * up, 0.45 * down],
    splay: 0.12,
  };
}

/** Gol sevinci: kollar havada zıplar, arada kendi çevresinde döner. */
function joy(s: number): Pose {
  const b = bounce(s, 1.75, 0.42);
  const w = Math.sin(s * 11);
  return {
    ...actPose("jump", s),
    hop: b.hop,
    crouch: b.crouch,
    head: [-0.2, 0, 0.12 * w],
    upperL: [0.5, 0.85, 0.05],
    foreL: [0.25 + 0.3 * w, 1, 0.1],
    upperR: [0.5, 0.85, 0.05],
    foreR: [0.25 - 0.3 * w, 1, 0.1],
    splay: 0.05 + 0.28 * b.air,
    tail: 0.8 * w,
  };
}

/** Eller başta donar, sonra başını sallayıp omuzları düşer. */
function grief(s: number): Pose {
  const p = idle(s * 0.4);
  const hands: Pose = {
    ...p,
    crouch: 0.03,
    lean: 0.06,
    head: [0.12, 0.2 * Math.sin(s * 2.4) * smooth(1.5, 2.5, s), 0],
    upperL: [0.72, 0.62, 0.2],
    foreL: [-0.62, 0.62, 0.12],
    upperR: [0.72, 0.62, 0.2],
    foreR: [-0.62, 0.62, 0.12],
    tail: 0,
  };
  const slump: Pose = {
    ...p,
    crouch: 0.05,
    lean: 0.2,
    head: [0.42, 0.16 * Math.sin(s * 1.6), 0],
    upperL: [0.5, -0.86, 0.12],
    foreL: [0.18, -0.95, 0.2],
    upperR: [0.5, -0.86, 0.12],
    foreR: [0.18, -0.95, 0.2],
    tail: 0,
  };
  return mixPose(hands, slump, smooth(5.2, 6.4, s));
}

export interface MascotState {
  x: number;
  z: number;
  /** 0: kameraya (+z) dönük. */
  yaw: number;
  pose: Pose;
}

export const homeSign = (side: Side) => (side === "home" ? -1 : 1);
/** Durak yerleri yavaş bir salınımdır: iki durak arası en çok birkaç metre. */
const spot = (side: Side, k: number) =>
  homeSign(side) *
  (RANGE.mid +
    (RANGE.half - 1.5) * Math.sin(k * 0.62 + (side === "home" ? 0 : 2)) +
    1.5 * Math.sin(k * 2.3));

function stroll(side: Side, s: number): MascotState {
  const k = Math.floor(s / STOP);
  const u = s - k * STOP;
  const from = spot(side, k - 1);
  const to = spot(side, k);
  const time = Math.abs(to - from) / WALK;
  const way = to > from ? Math.PI / 2 : -Math.PI / 2;
  // Bir durakta tribüne, bir durakta sahaya (kameraya) döner.
  const face = (n: number) =>
    ((n % 5) + 5) % 5 < 2 ? Math.PI * (way > 0 ? 1 : -1) * 0.93 : 0.15 * homeSign(side) * -1;
  const act =
    ACTS[(((k * 7 + (side === "home" ? 0 : 3)) % ACTS.length) + ACTS.length) % ACTS.length]!;
  const walking = 1 - smooth(time - 0.15, time + 0.35, u);
  const start = smooth(0, 0.8, u);
  const last =
    ACTS[((((k - 1) * 7 + (side === "home" ? 0 : 3)) % ACTS.length) + ACTS.length) % ACTS.length]!;
  const calm = mixPose(idle(s), actPose(act, s), smooth(time + 0.5, time + 1, u));
  const before = mixPose(actPose(last, s), walk(s), start);
  const turnIn = smooth(time - 0.1, time + 0.55, u);
  // Önceki duraktaki yönünden yürüyüş yönüne en kısa yoldan döner.
  const prevWay = from > spot(side, k - 2) ? Math.PI / 2 : -Math.PI / 2;
  const prevFace =
    (((k - 1) % 5) + 5) % 5 < 2
      ? Math.PI * (prevWay > 0 ? 1 : -1) * 0.93
      : 0.15 * homeSign(side) * -1;
  return {
    x: mix(from, to, clamp(time > 0 ? u / time : 1, 0, 1)),
    z: MASCOT_Z,
    yaw: turnTo(turnTo(prevFace, way, start), face(k), turnIn),
    pose: mixPose(calm, before, walking),
  };
}

export interface MascotCue {
  /** Son golün anı ve atan takım; yayında gösteriliyorsa planın başladığı an. */
  cheerT: number | null;
  cheerSide: Side | null;
  onAir?: number;
}

/** `pace`: maç saatinin gerçek saate oranı (canlı maç hızlı akar, hareketler gerçek hızdadır). */
export function mascotAt(side: Side, t: number, cue: MascotCue, pace = 1): MascotState {
  const s = t / pace;
  const base = stroll(side, s);
  const age = cue.cheerT === null ? -1 : (t - cue.cheerT) / pace;
  let out = base;
  if (age >= 0 && cue.cheerT !== null) {
    const mine = cue.cheerSide === side;
    const length = mine ? JOY : GRIEF;
    if (age < length + 3) {
      const start = stroll(side, cue.cheerT / pace);
      const back = smooth(length, length + 3, age);
      const into = smooth(0.1, 0.6, age);
      const inward = 0.12 * -homeSign(side);
      if (mine) {
        // Birkaç metre koşar, tam tur döner, zıplar.
        const outward = Math.abs(start.x) < RANGE.mid ? 1 : -1;
        const lap = 3 * Math.sin(Math.min(1, age / 5.2) * Math.PI) * homeSign(side) * outward;
        const run = smooth(0.2, 0.6, age) * (1 - smooth(4.4, 5, age));
        const dir = age < 2.6 ? 1 : -1;
        const way = (Math.PI / 2) * dir * Math.sign(lap || 1);
        const spin = Math.PI * 2 * smooth(5.4, 6.5, age);
        const rejoice = mixPose(
          joy(s),
          {
            ...walk(s * 1.35),
            upperL: [0.55, 0.8, 0],
            foreL: [0.3, 1, 0],
            upperR: [0.55, 0.8, 0],
            foreR: [0.3, 1, 0],
          },
          run,
        );
        out = {
          x: mix(start.x + lap, base.x, back),
          z: MASCOT_Z,
          yaw: turnTo(
            turnTo(turnTo(start.yaw, inward, into), way * 0.8, run) + spin,
            base.yaw,
            back,
          ),
          pose: mixPose(mixPose(start.pose, rejoice, into), base.pose, back),
        };
      } else
        out = {
          x: mix(start.x, base.x, back),
          z: MASCOT_Z,
          yaw: turnTo(turnTo(start.yaw, inward, into), base.yaw, back),
          pose: mixPose(mixPose(start.pose, grief(age), into), base.pose, back),
        };
    }
  }
  if (cue.onAir !== undefined && (age < 0 || age > JOY)) {
    // Duraklamada yakından gösterilirken olduğu yerde kameraya el sallar.
    const { x } = stroll(side, cue.onAir / pace);
    return { x, z: MASCOT_Z, yaw: 0.12, pose: actPose("wave", s) };
  }
  return out;
}

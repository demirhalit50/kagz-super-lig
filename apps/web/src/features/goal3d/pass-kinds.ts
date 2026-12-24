import type { PositionFrame } from "@kagz/shared";
import type { ClipAction } from "./clip";
import type { GroundPass } from "./ground-pass";
import { playFrame } from "./play-track";
import { shotSeed } from "./shot-kinds";

/** Yerden pas türleri: iç ayakla kısa, sert dikine, bağcığa yakın uzun, dış ayak, topuk, duvar. */
export type PassKind = "inside" | "driven" | "long" | "outside" | "heel" | "wall";

export interface PassContext {
  /** Pasın uzunluğu (m) ve ortalama hızı (m/sn). */
  length: number;
  speed: number;
  /** Koşu yönünden pas yönüne dönüş (rad); vuran ayağın dış tarafına pozitif. */
  turn: number;
  /** Pasörün hızı (m/sn) ve en yakın rakibin uzaklığı (m). */
  pace: number;
  nearest: number;
  first: boolean;
  /** Alıcı pas boyunca aynı yöne koşuyor (m): ara pası. */
  run: number;
  /** Aynı koşullarda türü çeşitlendiren, kayıttan türeyen [0, 1) sayı. */
  seed: number;
}

export interface PassStyle {
  /** Bileğin dışa açılması, burnun aşağı eğimi (rad), küreye değen yüzeyin yan uzaklığı (m). */
  opening: number;
  pitch: number;
  touch: number;
  /** Ayağın geriye açılması ve takibi (m), bu uçlardaki yükseklikleri (m). */
  back: number;
  lift: number;
  follow: number;
  loft: number;
  /** Takipte ayağın gövdenin önünden çaprazlanışı (m). */
  wrap: number;
  /** Takibin sonunda ayağın havada beklemesi (sn). */
  hold: number;
  /** Göğsün topun üzerine eğimi, kalça dönüşü (rad) ve denge kolunun açılması. */
  lean: number;
  coil: number;
  arm: number;
  /** Destek bileğinin topa yan uzaklığı ve gerisi (m). */
  plantWidth: number;
  plantBack: number;
  /** Sert vuruşta topun ilk sekmesinin yüksekliği (m). */
  hop: number;
}

const INSIDE: PassStyle = {
  opening: 1.024,
  pitch: 0.18,
  touch: -0.108,
  back: 0.36,
  lift: 0.1,
  follow: 0.38,
  loft: 0.12,
  wrap: 0.03,
  hold: 0.02,
  lean: 0.1,
  coil: 0.22,
  arm: 0.72,
  plantWidth: 0.26,
  plantBack: 0.025,
  hop: 0,
};

export const PASS_STYLES: Readonly<Record<PassKind, PassStyle>> = {
  inside: INSIDE,
  driven: {
    ...INSIDE,
    opening: 0.8,
    pitch: 0.26,
    touch: -0.09,
    back: 0.52,
    lift: 0.24,
    follow: 0.56,
    loft: 0.24,
    wrap: 0.08,
    hold: 0.05,
    lean: 0.2,
    coil: 0.36,
    arm: 0.98,
    hop: 0.075,
  },
  long: {
    ...INSIDE,
    opening: 0.5,
    pitch: 0.46,
    touch: -0.057,
    back: 0.64,
    lift: 0.38,
    follow: 0.66,
    loft: 0.42,
    wrap: 0.16,
    hold: 0.07,
    lean: 0.12,
    coil: 0.5,
    arm: 1.16,
    plantWidth: 0.27,
    plantBack: 0.04,
    hop: 0.13,
  },
  outside: {
    ...INSIDE,
    opening: -0.51,
    pitch: 0.36,
    touch: 0.054,
    back: 0.3,
    lift: 0.16,
    follow: 0.34,
    loft: 0.16,
    wrap: -0.17,
    lean: 0.05,
    coil: -0.12,
    arm: 0.62,
    plantWidth: 0.23,
    plantBack: 0.08,
  },
  heel: {
    ...INSIDE,
    // Ayak topun önünden geri çekilir: `back` topun ilerisi, `follow` gerisidir.
    back: 0.34,
    lift: 0.17,
    follow: 0.3,
    loft: 0.2,
    wrap: 0,
    lean: 0.24,
    coil: 0.1,
    arm: 0.9,
    plantWidth: 0.24,
    plantBack: 0.02,
  },
  wall: {
    ...INSIDE,
    back: 0.2,
    lift: 0.05,
    follow: 0.22,
    loft: 0.05,
    wrap: 0,
    hold: 0,
    lean: 0.06,
    coil: 0.12,
    arm: 0.55,
  },
};

/** Türü durum belirler; tohum yalnız iki seçeneğin de doğal olduğu yerde ayırır. */
export function choosePass(c: PassContext): PassKind {
  const turn = Math.abs(c.turn);
  if (c.first && c.length < 18) return "wall";
  // Arkadaki arkadaşa topuk: kısa mesafe, dönmeye vakit yok. Baskı yokken seyrek.
  if (turn > 2.3 && c.length < 11 && c.pace > 0.8 && (c.nearest < 2.6 || c.seed < 0.25))
    return "heel";
  // Koşusunu bozmadan yana dış ayak.
  if (c.turn > 0.4 && c.turn < 1.5 && c.length < 13 && c.pace > 1 && c.seed < 0.7) return "outside";
  if (c.length > 26) return "long";
  if (c.speed > 9.5 || (c.length > 11 && (c.run > 4 || c.speed > 7.6))) return "driven";
  return "inside";
}

export interface PassPlan {
  kind: PassKind;
  /** Gövdenin pas hattından sapması: koşu yönünden kalan açıklık (rad). Topukta yarım tur. */
  body: number;
  /** Ayakların ölçüldüğü eksenin pas hattından farkı (yalnız topukta yarım tur). */
  frame: number;
  /** Pastan sonra eliyle koşu yolunu gösterir. */
  point: boolean;
}

const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Hizalanmış yerden paslara tür, gövde açıklığı ve sekme ekler. Çıkış, varış ve saat değişmez. */
export function planPasses(actions: readonly ClipAction[], frames: PositionFrame[], step: number) {
  for (const a of actions) {
    const { stance, preparation, drive } = a;
    if (a.kind !== "kick" || a.passTarget === undefined || !stance || !preparation || !drive)
      continue;
    const release = preparation.release;
    const lane = a.passLane;
    const [dx, dz, end] = lane ? [lane.dx, lane.dz, lane.end] : [drive.dx, drive.dz, drive.end];
    const at = (t: number, side: "home" | "away", slot: number): [number, number] => {
      const f = playFrame(frames, Math.max(0, t), step)!;
      return [f[side][2 * slot]! / 10, f[side][2 * slot + 1]! / 10];
    };
    const now = at(release, a.side, a.slot),
      old = at(release - 0.5, a.side, a.slot);
    const vx = (now[0] - old[0]) * 2,
      vz = (now[1] - old[1]) * 2;
    const pace = Math.hypot(vx, vz);
    const foot = a.kick?.foot ?? -1;
    // Yürürken gövde topa ve sahaya dönüktür; koşu yönü ancak hız varken belirleyici.
    const turn = pace > 0.8 ? wrapAngle(stance.yaw - Math.atan2(vx, vz)) : 0;
    const other = a.side === "home" ? "away" : "home";
    const f = playFrame(frames, release, step)!;
    let nearest = Infinity;
    for (let j = 1; 2 * j + 1 < f[other].length; j++) {
      const [x, z] = at(release, other, j);
      nearest = Math.min(nearest, Math.hypot(x - now[0], z - now[1]));
    }
    const length = Math.hypot(dx, dz);
    const from = at(release, a.side, a.passTarget),
      to = at(end, a.side, a.passTarget);
    const run = ((to[0] - from[0]) * dx + (to[1] - from[1]) * dz) / Math.max(0.1, length);
    const seed = shotSeed(stance.x, stance.z, release);
    const kind = choosePass({
      length,
      speed: length / Math.max(0.1, end - release),
      turn: foot * turn,
      pace,
      nearest,
      first: a.kick?.pass === "first",
      run,
      seed,
    });
    const heel = kind === "heel";
    // Koşan oyuncu pas hattına tümüyle dönmez: gövdede koşu yönünün payı kalır.
    const left = Math.max(-1, Math.min(1, turn));
    a.pass = {
      kind,
      frame: heel ? Math.PI : 0,
      body: heel ? wrapAngle(Math.PI - 0.35 * wrapAngle(turn - Math.PI)) : -left * SQUARE[kind],
      point: seed * 7 - Math.floor(seed * 7) < 0.3 && length > 6,
    };
    if (lane) lane.hop = hopHeight(PASS_STYLES[kind].hop, lane);
  }
}

/** Gövdenin koşu yönünde kalan payı: dış ayak pasında omuz ileride kalır. */
const SQUARE: Readonly<Record<PassKind, number>> = {
  inside: 0.38,
  driven: 0.26,
  long: 0.3,
  outside: 0.72,
  heel: 0,
  wall: 0.3,
};

const GRAVITY = 9.81;
/** Çimde her sekmede kalan düşey hız. */
const BOUNCE = 0.52;
const HOPS = 3;

// Sekmeler yolun ilk yarısında bitsin: alıcıya yuvarlanan top gelir.
function hopHeight(hop: number, lane: GroundPass) {
  if (!hop) return 0;
  const seconds = lane.end - lane.start;
  const speed = Math.hypot(lane.dx, lane.dz) / seconds;
  const h = hop * Math.min(1.35, Math.max(0, (speed - 5) / 5));
  const total = 2 * Math.sqrt((2 * h) / GRAVITY) * (1 + BOUNCE + BOUNCE ** 2);
  return total > seconds * 0.5 ? h * ((seconds * 0.5) / total) ** 2 : h;
}

/** Sert pasın ilk metrelerdeki alçalan sekmeleri (m). `age`: çıkıştan beri geçen saniye. */
export function passHop(hop: number | undefined, age: number) {
  if (!hop || age <= 0) return 0;
  let v = Math.sqrt(2 * GRAVITY * hop),
    t = age;
  for (let i = 0; i < HOPS; i++) {
    const flight = (2 * v) / GRAVITY;
    if (t < flight) return v * t - (GRAVITY / 2) * t * t;
    t -= flight;
    v *= BOUNCE;
  }
  return 0;
}

// Top önce kayar, yuvarlanmaya geçince çim onu sabit bir ivmeyle yavaşlatır.
const SKID = 0.09;
/** Yolun [0, 1] payı. Uçlar sabit, ilk an en hızlı, hız hiç artmaz. */
export function passProgress(u: number, drag: number, skid: number) {
  const slide = 1 - Math.exp(-u / SKID) - u * (1 - Math.exp(-1 / SKID));
  return u * (1 + drag * (1 - u)) + skid * slide;
}

/** Yuvarlanma direnci: uzun süren pas daha çok yavaşlar. */
export function passDrag(length: number, seconds: number, launch: number) {
  const friction = (0.5 * 1.7 * seconds * seconds) / Math.max(0.1, length);
  return Math.max(0.1, Math.min(0.5, Math.max(friction, launch)));
}

/** Pastan önce hedefe kısa tarama, pastan sonra topu ve koşuyu izleme (0–1). */
export function passGlance(phase: number) {
  const ramp = (a: number, b: number) => {
    const u = Math.min(1, Math.max(0, (phase - a) / (b - a)));
    return u * u * (3 - 2 * u);
  };
  return {
    scan: ramp(-1.15, -0.95) * (1 - ramp(-0.62, -0.42)),
    follow: ramp(0.12, 0.34) * (1 - ramp(1.1, 1.6)),
  };
}

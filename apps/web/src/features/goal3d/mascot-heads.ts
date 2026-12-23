import type { MascotAnimal } from "@kagz/shared";
import { rgb, type Blob, type Rgb, type Vec3 } from "./mascot-mesh";

/**
 * 16 şablon hayvanın kostüm kafası (Burak, 2026-12-23). Ortak kalıp: iri yuvarlak kafa, gülen açık
 * ağız, parlak gözler. Her hayvan ayırt eden parçasını ekler: yele, boynuz, gaga, ibik, yüzgeç…
 * Ölçüler kafa merkezine göre, metre; `m` ile işaretli parçalar iki yanda aynadır.
 */
export interface Tube {
  points: Vec3[];
  r: number;
  /** Uçtaki kalınlık. */
  end?: number;
  color: Rgb;
  mirror?: boolean;
  /** Noktaların z'si kafanın yüzeyinden bulunur (ağız çizgisi, çizgiler). */
  onSkin?: boolean;
}
export interface Ball {
  c: Vec3;
  r: Vec3;
  color: Rgb;
  mirror?: boolean;
}
export interface Eyes {
  x: number;
  y: number;
  r: number;
  iris: Rgb;
  pupil?: "round" | "slit" | "bar";
  /** Gözün gömülme payı (yarıçapın katı). */
  sink?: number;
}
export interface MascotLook {
  fur: Rgb;
  /** El ve ayak rengi (yoksa kürk). */
  paw?: Rgb;
  head: Blob[];
  eyes: Eyes;
  tubes: Tube[];
  balls: Ball[];
  tail: Blob[];
  /** Sırttaki parçalar (kanat, yüzgeç). */
  back?: Blob[];
  /** Kürk çizgileri: gövde ve kafada bu renkte (kaplan). */
  stripes?: Rgb;
  /** Tüy boyu (m); pullu hayvanlarda kısa. */
  pile: number;
}

const WHITE = rgb("#f4f0e8");
const BLACK = rgb("#17161a");
const MOUTH = rgb("#4a0f16");
const TONGUE = rgb("#e0697a");
const IVORY = rgb("#efe3c4");
const PINK = rgb("#e79aa0");

const mirror = (list: (Blob & { m?: boolean })[]): Blob[] =>
  list.flatMap(({ m, ...b }) =>
    m
      ? [
          b,
          {
            ...b,
            c: [-b.c[0], b.c[1], b.c[2]] as Vec3,
            ...(b.to ? { to: [-b.to[0], b.to[1], b.to[2]] as Vec3 } : {}),
          },
        ]
      : [b],
  );
type Part = Blob & { m?: boolean };
const oval = (c: Vec3, r: Vec3, color: Rgb, k = 0.08, m = false): Part => ({ c, r, color, k, m });
const rod = (
  c: Vec3,
  to: Vec3,
  r: number,
  end: number,
  color: Rgb,
  k = 0.05,
  m = false,
  flat = 1,
): Part => ({ c, to, r: [r, r, r], end, color, k, m, flat });
/** Gülen açık ağız ve dil: burnun altına oyulur. */
const grin = (y: number, z: number, w = 0.105, h = 0.06): Part[] => [
  { c: [0, y, z], r: [w, h, 0.13], color: MOUTH, k: 0.02, cut: true },
  oval([0, y - h * 0.62, z - 0.05], [w * 0.62, h * 0.42, 0.09], TONGUE, 0.012),
];
const smile = (y: number, w: number, rise = 0.05): Tube => ({
  points: [-1, -0.66, -0.33, 0, 0.33, 0.66, 1].map((u) => [u * w, y + rise * u * u, 0]),
  r: 0.0085,
  color: BLACK,
  onSkin: true,
});
const curve = (n: number, f: (u: number) => Vec3): Vec3[] =>
  Array.from({ length: n + 1 }, (_, i) => f(i / n));
/** Yüzeye oturan çizgi. */
const mark = (points: [number, number][], r: number, color: Rgb, end = 0.004): Tube => ({
  points: points.map(([x, y]) => [x, y, 0]),
  r,
  end,
  color,
  mirror: true,
  onSkin: true,
});
const bushyTail = (color: Rgb, tip: Rgb, r: number): Blob[] => [
  rod([0, 0.7, -0.22], [0, 0.72, -0.46], 0.06, r, color, 0.08),
  rod([0, 0.74, -0.46], [0, 0.98, -0.6], r, r * 0.92, color, 0.1),
  rod([0, 1.0, -0.61], [0, 1.16, -0.58], r * 0.8, 0.03, tip, 0.05),
];
const thinTail = (color: Rgb, tip: Rgb, tuft = 0.045): Blob[] => [
  rod([0, 0.68, -0.22], [0, 0.6, -0.46], 0.042, 0.038, color, 0.06),
  rod([0, 0.6, -0.46], [0, 0.86, -0.62], 0.038, 0.036, color, 0.05),
  rod([0, 0.9, -0.63], [0, 1.0, -0.6], tuft, tuft * 0.55, tip, 0.03),
];
const plume = (colors: Rgb[], spread: number, len: number): Blob[] =>
  colors.map((color, i) => {
    const a = (i / (colors.length - 1) - 0.5) * spread;
    return rod(
      [Math.sin(a) * 0.06, 0.72, -0.24],
      [Math.sin(a) * len, 0.76 + Math.cos(a) * len * 0.72, -0.4 - 0.06 * (i % 2)],
      0.045,
      0.055,
      color,
      0.02,
      false,
      1.9,
    );
  });
/** Üst üste dilim dilim yele: kafanın çevresini saran tutamlar. */
const ruff = (
  n: number,
  from: number,
  to: number,
  r: number,
  size: number,
  z: number,
  color: Rgb,
): Blob[] =>
  Array.from({ length: n }, (_, i) => {
    const a = from + ((to - from) * i) / (n - 1);
    const s = size * (i % 2 ? 1 : 0.86);
    return rod(
      [Math.cos(a) * r * 0.62, Math.sin(a) * r * 0.62, z + 0.02],
      [Math.cos(a) * r, Math.sin(a) * r, z - 0.05 - 0.03 * (i % 2)],
      s,
      s * 0.5,
      color,
      0.035,
    );
  });

const canineNose = (y: number, z: number, s = 1, color = BLACK): Ball => ({
  c: [0, y, z],
  r: [0.052 * s, 0.038 * s, 0.036 * s],
  color,
});
const fangs = (y: number, z: number, x = 0.05): Tube => ({
  points: [
    [x, y, z],
    [x * 0.98, y - 0.034, z + 0.004],
  ],
  r: 0.0125,
  end: 0.003,
  color: WHITE,
  mirror: true,
});

const wolf = (): MascotLook => {
  const fur = rgb("#6d7682");
  const dark = rgb("#424a56");
  return {
    fur,
    paw: rgb("#59616c"),
    head: mirror([
      oval([0, 0.02, 0], [0.285, 0.27, 0.26], fur),
      rod([0, 0.16, 0.12], [0, 0.26, -0.12], 0.12, 0.13, dark, 0.09),
      // Yanaktan sarkan sivri tutamlar.
      rod([0.2, -0.04, 0.02], [0.35, -0.13, -0.05], 0.11, 0.02, WHITE, 0.06, true),
      rod([0.18, -0.12, 0.03], [0.29, -0.25, -0.03], 0.1, 0.02, WHITE, 0.06, true),
      oval([0.105, -0.07, 0.17], [0.115, 0.1, 0.1], WHITE, 0.05, true),
      rod([0, -0.055, 0.19], [0, -0.07, 0.42], 0.105, 0.07, WHITE, 0.06),
      rod([0, 0.0, 0.2], [0, -0.032, 0.41], 0.075, 0.045, dark, 0.05),
      rod([0.04, 0.125, 0.22], [0.15, 0.165, 0.17], 0.035, 0.022, dark, 0.035, true),
      rod([0.165, 0.2, -0.03], [0.215, 0.47, -0.05], 0.1, 0.012, dark, 0.05, true, 1.7),
      rod([0.168, 0.22, 0.028], [0.206, 0.39, 0.002], 0.052, 0.008, PINK, 0.015, true, 1.6),
      ...grin(-0.145, 0.32, 0.075, 0.05),
    ]),
    eyes: { x: 0.112, y: 0.075, r: 0.058, iris: rgb("#e3a51c") },
    tubes: [fangs(-0.115, 0.37)],
    balls: [canineNose(-0.035, 0.47)],
    tail: bushyTail(fur, WHITE, 0.105),
    pile: 0.026,
  };
};

const fox = (): MascotLook => {
  const fur = rgb("#d9601a");
  return {
    fur,
    paw: rgb("#2c2022"),
    head: mirror([
      oval([0, 0.02, 0], [0.28, 0.25, 0.25], fur),
      rod([0.19, -0.05, 0.05], [0.37, -0.17, -0.02], 0.12, 0.015, WHITE, 0.05, true),
      oval([0.1, -0.09, 0.16], [0.12, 0.085, 0.1], WHITE, 0.04, true),
      rod([0, -0.07, 0.18], [0, -0.095, 0.47], 0.09, 0.04, WHITE, 0.05),
      rod([0, -0.01, 0.18], [0, -0.06, 0.45], 0.075, 0.034, fur, 0.045),
      rod([0.17, 0.17, -0.02], [0.245, 0.4, -0.05], 0.125, 0.045, fur, 0.05, true, 1.8),
      rod([0.238, 0.4, -0.05], [0.262, 0.5, -0.06], 0.05, 0.01, BLACK, 0.03, true, 1.8),
      rod([0.178, 0.2, 0.045], [0.232, 0.38, 0.0], 0.062, 0.012, rgb("#f3cfae"), 0.015, true, 1.7),
      ...grin(-0.145, 0.27, 0.07, 0.04),
    ]),
    eyes: { x: 0.108, y: 0.055, r: 0.054, iris: rgb("#5a8f2a") },
    tubes: [],
    balls: [canineNose(-0.062, 0.505, 0.8)],
    tail: bushyTail(fur, WHITE, 0.135),
    pile: 0.024,
  };
};

const dog = (): MascotLook => {
  const fur = rgb("#c98a45");
  const ear = rgb("#6f3f1d");
  return {
    fur,
    paw: WHITE,
    head: mirror([
      oval([0, 0.03, 0], [0.28, 0.27, 0.26], fur),
      oval([-0.115, 0.075, 0.17], [0.1, 0.1, 0.08], ear, 0.03),
      rod([0, 0.27, 0.06], [0, 0.05, 0.23], 0.035, 0.05, WHITE, 0.04),
      oval([0.085, -0.095, 0.24], [0.115, 0.095, 0.13], WHITE, 0.05, true),
      rod([0, -0.05, 0.2], [0, -0.05, 0.34], 0.1, 0.07, WHITE, 0.05),
      // Sarkık kulaklar.
      rod([0.21, 0.19, 0.0], [0.345, 0.12, 0.02], 0.075, 0.085, ear, 0.05, true, 1.4),
      rod([0.35, 0.1, 0.02], [0.375, -0.16, 0.04], 0.08, 0.095, ear, 0.05, true, 1.5),
      ...grin(-0.185, 0.27, 0.085, 0.055),
      rod([0.02, -0.2, 0.3], [0.03, -0.3, 0.335], 0.044, 0.04, TONGUE, 0.02, false, 1.6),
    ]),
    eyes: { x: 0.112, y: 0.085, r: 0.058, iris: rgb("#5b3216") },
    tubes: [],
    balls: [canineNose(-0.025, 0.405, 1.15)],
    tail: thinTail(fur, WHITE, 0.06),
    pile: 0.018,
  };
};

const whiskers = (y: number, z: number): Tube[] =>
  [-0.4, 0, 0.4].map((s) => ({
    points: [
      [0.11, y + s * 0.03, z],
      [0.24, y + s * 0.07, z - 0.02],
      [0.36, y + s * 0.13 - 0.01, z - 0.07],
    ] as Vec3[],
    r: 0.004,
    end: 0.0015,
    color: WHITE,
    mirror: true,
  }));

const cat = (): MascotLook => {
  const fur = rgb("#2a2a33");
  return {
    fur,
    paw: WHITE,
    head: mirror([
      oval([0, 0, 0], [0.3, 0.255, 0.25], fur),
      oval([0.13, -0.08, 0.1], [0.15, 0.13, 0.14], fur, 0.08, true),
      rod([0, 0.12, 0.215], [0, -0.05, 0.24], 0.012, 0.06, WHITE, 0.03),
      oval([0.055, -0.095, 0.225], [0.082, 0.068, 0.075], WHITE, 0.03, true),
      oval([0, -0.16, 0.19], [0.075, 0.05, 0.07], WHITE, 0.03),
      rod([0.18, 0.16, -0.01], [0.245, 0.37, -0.03], 0.115, 0.014, fur, 0.045, true, 1.8),
      rod([0.183, 0.18, 0.055], [0.235, 0.32, 0.012], 0.06, 0.01, PINK, 0.015, true, 1.7),
    ]),
    eyes: { x: 0.122, y: 0.04, r: 0.068, iris: rgb("#b7d433"), pupil: "slit" },
    tubes: [
      {
        points: [
          [0, -0.075, 0],
          [0, -0.105, 0],
          [0.035, -0.128, 0],
          [0.085, -0.115, 0],
        ],
        r: 0.0075,
        color: BLACK,
        mirror: true,
        onSkin: true,
      },
      ...whiskers(-0.085, 0.27),
    ],
    balls: [canineNose(-0.055, 0.305, 0.55, PINK)],
    tail: thinTail(fur, WHITE, 0.05),
    pile: 0.016,
  };
};

const tiger = (): MascotLook => {
  const fur = rgb("#e07a16");
  return {
    fur,
    stripes: BLACK,
    head: mirror([
      oval([0, 0.02, 0], [0.31, 0.28, 0.26], fur),
      rod([0.21, -0.07, 0.05], [0.33, -0.17, -0.02], 0.13, 0.05, WHITE, 0.05, true),
      oval([0.11, 0.135, 0.19], [0.06, 0.04, 0.06], WHITE, 0.02, true),
      oval([0.075, -0.095, 0.235], [0.11, 0.09, 0.11], WHITE, 0.045, true),
      rod([0, 0.02, 0.2], [0, -0.02, 0.325], 0.07, 0.058, fur, 0.04),
      oval([0.225, 0.245, -0.04], [0.1, 0.1, 0.055], BLACK, 0.03, true),
      oval([0.225, 0.24, 0.0], [0.06, 0.06, 0.035], WHITE, 0.015, true),
      ...grin(-0.185, 0.25, 0.095, 0.055),
    ]),
    eyes: { x: 0.118, y: 0.06, r: 0.056, iris: rgb("#e8b51d") },
    tubes: [
      fangs(-0.15, 0.315, 0.052),
      ...whiskers(-0.09, 0.3),
      mark(
        [
          [0.0, 0.29],
          [0.02, 0.21],
          [0.0, 0.165],
        ],
        0.017,
        BLACK,
      ),
      mark(
        [
          [0.11, 0.285],
          [0.08, 0.235],
          [0.05, 0.2],
        ],
        0.017,
        BLACK,
      ),
      mark(
        [
          [0.29, 0.1],
          [0.22, 0.075],
          [0.19, 0.06],
        ],
        0.018,
        BLACK,
      ),
      mark(
        [
          [0.31, 0.0],
          [0.24, -0.01],
          [0.19, -0.02],
        ],
        0.018,
        BLACK,
      ),
      mark(
        [
          [0.3, -0.1],
          [0.24, -0.095],
          [0.2, -0.085],
        ],
        0.016,
        BLACK,
      ),
    ],
    balls: [canineNose(-0.02, 0.385, 1, rgb("#c4606a"))],
    tail: thinTail(fur, BLACK, 0.052),
    pile: 0.018,
  };
};

const lion = (): MascotLook => {
  const fur = rgb("#d99a3c");
  const mane = rgb("#7a3b12");
  return {
    fur,
    head: mirror([
      oval([0, 0, -0.09], [0.35, 0.34, 0.2], mane, 0.05),
      ...ruff(17, -Math.PI * 1.32, Math.PI * 0.32, 0.43, 0.085, -0.02, mane),
      ...ruff(13, -Math.PI * 1.2, Math.PI * 0.2, 0.36, 0.075, 0.07, rgb("#96501c")),
      oval([0, 0, 0.06], [0.265, 0.255, 0.22], fur, 0.02),
      oval([0.08, -0.095, 0.25], [0.115, 0.09, 0.12], rgb("#f2dcae"), 0.045, true),
      rod([0, 0.04, 0.22], [0, -0.015, 0.36], 0.08, 0.065, fur, 0.04),
      oval([0.23, 0.235, 0.02], [0.085, 0.085, 0.05], fur, 0.02, true),
      oval([0.23, 0.23, 0.055], [0.05, 0.05, 0.03], rgb("#f2dcae"), 0.015, true),
      ...grin(-0.19, 0.27, 0.09, 0.055),
      rod([0, -0.24, 0.2], [0, -0.33, 0.2], 0.075, 0.02, mane, 0.03),
    ]),
    eyes: { x: 0.108, y: 0.07, r: 0.054, iris: rgb("#8a4f12") },
    tubes: [fangs(-0.15, 0.34, 0.05)],
    balls: [canineNose(-0.012, 0.42, 1.15, rgb("#5b2a22"))],
    tail: thinTail(fur, mane, 0.095),
    pile: 0.028,
  };
};

const bear = (): MascotLook => {
  const fur = rgb("#6b4123");
  const light = rgb("#c79a68");
  return {
    fur,
    head: mirror([
      oval([0, 0.01, 0], [0.31, 0.29, 0.27], fur),
      oval([0.15, -0.09, 0.07], [0.15, 0.13, 0.15], fur, 0.08, true),
      oval([0, -0.08, 0.25], [0.135, 0.108, 0.13], light, 0.03),
      oval([0.235, 0.25, -0.03], [0.105, 0.105, 0.065], fur, 0.04, true),
      oval([0.235, 0.245, 0.025], [0.062, 0.062, 0.035], light, 0.015, true),
      ...grin(-0.16, 0.31, 0.07, 0.04),
    ]),
    eyes: { x: 0.112, y: 0.075, r: 0.048, iris: rgb("#2b1708") },
    tubes: [],
    balls: [canineNose(-0.025, 0.385, 1.3)],
    tail: [oval([0, 0.76, -0.31], [0.08, 0.08, 0.08], fur, 0.04)],
    pile: 0.026,
  };
};

const bull = (): MascotLook => {
  const fur = rgb("#3a2520");
  const snout = rgb("#d59a8c");
  return {
    fur,
    paw: rgb("#1d1716"),
    head: mirror([
      oval([0, 0.05, 0], [0.285, 0.26, 0.25], fur),
      rod([0, 0.0, 0.1], [0, -0.13, 0.22], 0.2, 0.165, fur, 0.08),
      oval([0, -0.155, 0.28], [0.19, 0.115, 0.115], snout, 0.03),
      rod([0.27, 0.12, -0.02], [0.44, 0.08, 0.0], 0.07, 0.035, fur, 0.04, true, 1.5),
      // Alındaki kıvırcık perçem.
      oval([0, 0.26, 0.13], [0.13, 0.085, 0.09], rgb("#1f1412"), 0.02),
      oval([0.075, 0.215, 0.19], [0.06, 0.06, 0.05], rgb("#1f1412"), 0.02, true),
      oval([0, 0.19, 0.21], [0.055, 0.06, 0.045], rgb("#1f1412"), 0.02),
      ...grin(-0.225, 0.34, 0.1, 0.028),
    ]),
    eyes: { x: 0.125, y: 0.07, r: 0.052, iris: rgb("#a33018") },
    tubes: [
      {
        points: curve(10, (u) => [
          0.19 + 0.27 * Math.sin(u * 1.75),
          0.2 + 0.3 * u * u,
          0.0 + 0.06 * u,
        ]),
        r: 0.062,
        end: 0.008,
        color: IVORY,
        mirror: true,
      },
      // Burun halkası.
      {
        points: curve(14, (u) => [
          0.05 * Math.cos(u * Math.PI * 1.3 + 2.67),
          -0.205 + 0.052 * Math.sin(u * Math.PI * 1.3 + 2.67 + 0),
          0.405,
        ]).map(([x, y, z]) => [x, y, z] as Vec3),
        r: 0.011,
        color: rgb("#e3b13a"),
      },
    ],
    balls: [
      { c: [0.075, -0.13, 0.385], r: [0.03, 0.021, 0.014], color: rgb("#3b1613"), mirror: true },
    ],
    tail: thinTail(fur, BLACK, 0.06),
    pile: 0.013,
  };
};

const horse = (): MascotLook => {
  const fur = rgb("#8a4a22");
  const mane = rgb("#2a1a14");
  return {
    fur,
    paw: rgb("#2a1a14"),
    head: mirror([
      oval([0, 0.08, -0.02], [0.23, 0.245, 0.235], fur),
      // Uzun yüz.
      rod([0, 0.04, 0.1], [0, -0.19, 0.31], 0.18, 0.125, fur, 0.07),
      oval([0, -0.215, 0.335], [0.142, 0.105, 0.115], rgb("#5f3018"), 0.05),
      rod([0, 0.2, 0.2], [0, -0.12, 0.4], 0.028, 0.045, WHITE, 0.02),
      rod([0.12, 0.28, -0.03], [0.155, 0.47, -0.02], 0.062, 0.014, fur, 0.03, true, 1.3),
      rod([0.12, 0.3, 0.012], [0.15, 0.42, 0.012], 0.03, 0.008, PINK, 0.012, true, 1.4),
      // Yele: tepeden enseye.
      rod([0, 0.33, 0.12], [0.03, 0.2, 0.235], 0.065, 0.022, mane, 0.02),
      rod([0.045, 0.34, 0.1], [0.095, 0.21, 0.205], 0.055, 0.016, mane, 0.02),
      oval([0, 0.34, 0.02], [0.075, 0.075, 0.12], mane, 0.03),
      oval([0, 0.27, -0.15], [0.07, 0.12, 0.13], mane, 0.03),
      oval([0.02, 0.1, -0.24], [0.075, 0.15, 0.09], mane, 0.03),
      oval([-0.01, -0.09, -0.24], [0.08, 0.14, 0.09], mane, 0.03),
      ...grin(-0.275, 0.38, 0.085, 0.03),
    ]),
    eyes: { x: 0.125, y: 0.095, r: 0.056, iris: rgb("#3a1f0e") },
    tubes: [],
    balls: [
      { c: [0.062, -0.18, 0.435], r: [0.026, 0.02, 0.014], color: rgb("#24100a"), mirror: true },
    ],
    tail: [
      rod([0, 0.74, -0.22], [0, 0.82, -0.4], 0.06, 0.075, mane, 0.05),
      rod([0, 0.82, -0.4], [0, 0.42, -0.5], 0.085, 0.05, mane, 0.05),
    ],
    pile: 0.013,
  };
};

const goat = (): MascotLook => {
  const fur = rgb("#e9e2d3");
  const horn = rgb("#7d6a52");
  return {
    fur,
    paw: rgb("#4b3d33"),
    head: mirror([
      oval([0, 0.06, -0.01], [0.235, 0.24, 0.23], fur),
      rod([0, 0.02, 0.1], [0, -0.145, 0.28], 0.165, 0.105, fur, 0.07),
      oval([0, -0.155, 0.31], [0.108, 0.078, 0.085], rgb("#cfae97"), 0.04),
      // Yana açılan kulaklar ve sakal.
      rod([0.21, 0.08, -0.01], [0.42, 0.01, 0.02], 0.065, 0.028, rgb("#b79f86"), 0.03, true, 1.6),
      rod([0, -0.22, 0.24], [0, -0.42, 0.26], 0.075, 0.012, WHITE, 0.03),
      rod([0.03, -0.21, 0.23], [0.045, -0.36, 0.23], 0.055, 0.012, WHITE, 0.03, true),
      oval([0, 0.27, 0.1], [0.09, 0.06, 0.08], WHITE, 0.02),
      ...grin(-0.205, 0.33, 0.065, 0.022),
    ]),
    eyes: { x: 0.118, y: 0.075, r: 0.052, iris: rgb("#d9a62a"), pupil: "bar" },
    tubes: [
      {
        points: curve(12, (u) => [
          0.09 + 0.13 * u,
          0.24 + 0.3 * Math.sin(u * 2.3),
          0.04 - 0.34 * u * u,
        ]),
        r: 0.052,
        end: 0.012,
        color: horn,
        mirror: true,
      },
      // Boynuz boğumları.
      ...[0.14, 0.26, 0.38, 0.5, 0.62].map((u) => {
        const at = (v: number): Vec3 => [
          0.09 + 0.13 * v,
          0.24 + 0.3 * Math.sin(v * 2.3),
          0.04 - 0.34 * v * v,
        ];
        return {
          points: [at(u - 0.012), at(u + 0.012)],
          r: 0.058 - 0.04 * u,
          color: rgb("#5c4c39"),
          mirror: true,
        };
      }),
    ],
    balls: [
      { c: [0.036, -0.125, 0.385], r: [0.017, 0.011, 0.01], color: rgb("#4a2a22"), mirror: true },
    ],
    tail: [rod([0, 0.76, -0.27], [0, 0.88, -0.36], 0.06, 0.02, WHITE, 0.04)],
    pile: 0.024,
  };
};

const shark = (): MascotLook => {
  const skin = rgb("#4d7390");
  const belly = rgb("#e9eef0");
  return {
    fur: skin,
    head: mirror([
      oval([0, 0.05, -0.02], [0.27, 0.27, 0.26], skin),
      // Sivri burun öne uzar, altı beyaz.
      rod([0, 0.06, 0.12], [0, 0.06, 0.46], 0.2, 0.045, skin, 0.08),
      oval([0, -0.14, 0.08], [0.235, 0.15, 0.22], belly, 0.03),
      rod([0, 0.3, -0.02], [0, 0.5, -0.19], 0.13, 0.015, skin, 0.05),
      { c: [0, -0.1, 0.27], r: [0.165, 0.075, 0.15], color: MOUTH, k: 0.02, cut: true },
      oval([0, -0.15, 0.2], [0.1, 0.03, 0.08], TONGUE, 0.012),
    ]),
    eyes: { x: 0.155, y: 0.1, r: 0.048, iris: rgb("#101820") },
    tubes: [
      // İki sıra sivri diş.
      ...Array.from({ length: 5 }, (_, i): Tube => {
        const a = 0.12 + i * 0.3;
        const at = (r: number, y: number): Vec3 => [
          Math.sin(a) * r,
          y,
          0.12 + Math.cos(a) * r * 0.98,
        ];
        return {
          points: [at(0.158, -0.035 - 0.008 * i), at(0.155, -0.085)],
          r: 0.021,
          end: 0.002,
          color: WHITE,
          mirror: true,
        };
      }),
      ...Array.from({ length: 4 }, (_, i): Tube => {
        const a = 0.2 + i * 0.32;
        const at = (r: number, y: number): Vec3 => [Math.sin(a) * r, y, 0.1 + Math.cos(a) * r];
        return {
          points: [at(0.15, -0.172), at(0.147, -0.128)],
          r: 0.018,
          end: 0.002,
          color: WHITE,
          mirror: true,
        };
      }),
      ...[0, 1, 2].map((i) => ({
        points: [
          [0.262 - i * 0.004, 0.06, -0.03 - i * 0.045],
          [0.272 - i * 0.006, 0.0, -0.02 - i * 0.045],
          [0.258 - i * 0.004, -0.06, -0.03 - i * 0.045],
        ] as Vec3[],
        r: 0.007,
        color: rgb("#22384a"),
        mirror: true,
      })),
    ],
    balls: [
      { c: [0.045, 0.085, 0.455], r: [0.009, 0.007, 0.007], color: rgb("#1b2c3a"), mirror: true },
    ],
    tail: [
      rod([0, 0.72, -0.2], [0, 0.72, -0.52], 0.12, 0.05, skin, 0.08),
      rod([0, 0.72, -0.52], [0, 1.02, -0.7], 0.07, 0.015, skin, 0.04),
      rod([0, 0.72, -0.52], [0, 0.5, -0.64], 0.06, 0.015, skin, 0.04),
    ],
    back: [rod([0, 1.12, -0.24], [0, 1.36, -0.46], 0.09, 0.012, skin, 0.03)],
    pile: 0.005,
  };
};

const eagle = (): MascotLook => {
  const head = rgb("#f1ede4");
  const brown = rgb("#4a2f1d");
  const yellow = rgb("#f0a81c");
  return {
    fur: brown,
    paw: yellow,
    head: mirror([
      oval([0, 0.03, 0], [0.265, 0.275, 0.26], head),
      // Ense tüyleri.
      ...ruff(11, -Math.PI * 1.05, Math.PI * 0.05, 0.33, 0.075, -0.06, head).map((b) => ({
        ...b,
        k: 0.03,
      })),
      rod([0, 0.27, -0.02], [0, 0.32, -0.24], 0.085, 0.015, head, 0.04),
      rod([0.09, 0.25, -0.05], [0.13, 0.27, -0.24], 0.07, 0.012, head, 0.04, true),
      // Çatık kaş.
      rod([0.045, 0.1, 0.245], [0.2, 0.19, 0.16], 0.04, 0.03, rgb("#d5cdbd"), 0.02, true),
    ]),
    eyes: { x: 0.115, y: 0.06, r: 0.053, iris: rgb("#f2b417") },
    tubes: [
      // Çengel gaga: üstten kıvrılır.
      {
        points: curve(10, (u) => [
          0,
          0.0 + 0.045 * Math.sin(u * 2.2) - 0.18 * u * u * u,
          0.2 + 0.27 * Math.sin(u * 1.62),
        ]),
        r: 0.092,
        end: 0.012,
        color: yellow,
      },
      {
        points: [
          [0, -0.085, 0.2],
          [0, -0.098, 0.3],
          [0, -0.1, 0.35],
        ],
        r: 0.05,
        end: 0.018,
        color: rgb("#c97f10"),
      },
    ],
    balls: [
      { c: [0.052, 0.025, 0.345], r: [0.012, 0.009, 0.016], color: rgb("#5c3a08"), mirror: true },
    ],
    tail: plume([brown, head, head, head, brown], 1.1, 0.34),
    back: mirror([
      rod([0.1, 1.2, -0.22], [0.42, 1.02, -0.34], 0.08, 0.075, brown, 0.04, true, 1.8),
      rod([0.12, 1.08, -0.24], [0.4, 0.82, -0.34], 0.08, 0.06, rgb("#6b452a"), 0.03, true, 1.8),
      rod([0.1, 0.96, -0.26], [0.3, 0.66, -0.35], 0.07, 0.05, brown, 0.03, true, 1.8),
    ]),
    pile: 0.02,
  };
};

const owl = (): MascotLook => {
  const fur = rgb("#7b5a3c");
  const disc = rgb("#e8d3ac");
  return {
    fur,
    paw: rgb("#e6a93a"),
    head: mirror([
      oval([0, 0, 0], [0.33, 0.285, 0.26], fur),
      // Göz çukurunu çeviren iki yuvarlak yüz diski.
      oval([0.128, 0.02, 0.185], [0.155, 0.16, 0.075], disc, 0.02, true),
      rod([0, 0.18, 0.21], [0, 0.05, 0.27], 0.05, 0.03, fur, 0.03),
      // Kulak tutamları.
      rod([0.15, 0.2, 0.06], [0.32, 0.4, 0.02], 0.095, 0.012, rgb("#51371f"), 0.05, true, 1.5),
      oval([0, -0.2, 0.17], [0.12, 0.07, 0.09], disc, 0.04),
    ]),
    eyes: { x: 0.125, y: 0.025, r: 0.098, iris: rgb("#f4a712"), sink: 0.55 },
    tubes: [
      {
        points: curve(6, (u) => [0, -0.02 - 0.12 * u, 0.29 + 0.05 * Math.sin(u * 2.4)]),
        r: 0.042,
        end: 0.006,
        color: rgb("#e08a16"),
      },
      ...[0.235, 0.265].map((r): Tube =>
        mark(
          curve(6, (u) => [
            0.15 + (r - 0.09) * Math.cos(0.9 - u * 1.8),
            0.02 + (r - 0.09) * Math.sin(0.9 - u * 1.8),
            0,
          ]).map(([x, y]) => [x, y]),
          0.006,
          rgb("#8a6a42"),
        ),
      ),
    ],
    balls: [],
    tail: plume([fur, disc, fur, disc, fur], 0.9, 0.26),
    back: mirror([
      rod([0.12, 1.18, -0.22], [0.36, 0.9, -0.3], 0.1, 0.085, rgb("#51371f"), 0.04, true, 1.8),
      rod([0.12, 1.0, -0.25], [0.28, 0.7, -0.32], 0.09, 0.05, fur, 0.03, true, 1.8),
    ]),
    pile: 0.022,
  };
};

const rooster = (): MascotLook => {
  const fur = rgb("#f3ead8");
  const red = rgb("#cf1f22");
  const gold = rgb("#d98a1e");
  return {
    fur,
    paw: rgb("#f0b02a"),
    head: mirror([
      oval([0, 0.02, 0], [0.235, 0.265, 0.235], fur),
      ...ruff(12, -Math.PI * 1.1, Math.PI * 0.1, 0.32, 0.075, -0.05, gold).map((b) => ({
        ...b,
        k: 0.03,
      })),
      // İbik: beş dilim.
      oval([0, 0.27, 0.17], [0.034, 0.08, 0.065], red, 0.03),
      oval([0, 0.34, 0.08], [0.036, 0.11, 0.07], red, 0.03),
      oval([0, 0.36, -0.03], [0.036, 0.12, 0.07], red, 0.03),
      oval([0, 0.32, -0.14], [0.034, 0.1, 0.065], red, 0.03),
      oval([0, 0.24, -0.23], [0.03, 0.07, 0.06], red, 0.03),
      oval([0.125, 0.045, 0.16], [0.085, 0.09, 0.06], rgb("#dd3a34"), 0.015, true),
    ]),
    eyes: { x: 0.122, y: 0.06, r: 0.05, iris: rgb("#e98312") },
    tubes: [
      {
        points: curve(8, (u) => [
          0,
          -0.005 + 0.02 * Math.sin(u * 3) - 0.07 * u * u,
          0.18 + 0.24 * u,
        ]),
        r: 0.075,
        end: 0.008,
        color: rgb("#f3b229"),
      },
      {
        points: [
          [0, -0.075, 0.19],
          [0, -0.095, 0.3],
        ],
        r: 0.045,
        end: 0.012,
        color: rgb("#cf8a14"),
      },
    ],
    balls: [
      // Gaganın altından sarkan sakal.
      { c: [0.045, -0.19, 0.235], r: [0.04, 0.085, 0.034], color: red, mirror: true },
    ],
    tail: plume(
      [
        rgb("#12463a"),
        rgb("#8f1d1d"),
        rgb("#12463a"),
        gold,
        rgb("#0d2f4a"),
        rgb("#8f1d1d"),
        rgb("#12463a"),
      ],
      1.5,
      0.48,
    ),
    pile: 0.02,
  };
};

const dragon = (): MascotLook => {
  const skin = rgb("#2f8f4a");
  const spike = rgb("#f0b434");
  const light = rgb("#c9e08a");
  return {
    fur: skin,
    head: mirror([
      oval([0, 0.04, -0.02], [0.275, 0.26, 0.25], skin),
      // Geniş burun, kabarık burun delikleri, kaş çıkıntısı.
      rod([0, -0.05, 0.14], [0, -0.07, 0.36], 0.155, 0.125, skin, 0.07),
      oval([0.075, 0.035, 0.42], [0.052, 0.042, 0.05], skin, 0.03, true),
      oval([0, -0.165, 0.25], [0.145, 0.06, 0.17], light, 0.02),
      rod([0.05, 0.165, 0.2], [0.21, 0.2, 0.1], 0.045, 0.03, rgb("#1f6d38"), 0.03, true),
      // Yan yüzgeçler.
      rod([0.23, 0.02, -0.04], [0.44, 0.12, -0.12], 0.075, 0.012, spike, 0.025, true, 1.9),
      rod([0.23, -0.05, -0.04], [0.4, -0.08, -0.12], 0.06, 0.012, spike, 0.02, true, 1.9),
      ...[0.3, 0.24, 0.1].map((y, i) =>
        rod(
          [0, y - 0.02, 0.06 - 0.13 * i],
          [0, y + 0.13, -0.04 - 0.16 * i],
          0.05,
          0.008,
          spike,
          0.02,
        ),
      ),
      { c: [0, -0.125, 0.33], r: [0.125, 0.04, 0.17], color: MOUTH, k: 0.02, cut: true },
    ]),
    eyes: { x: 0.12, y: 0.095, r: 0.06, iris: rgb("#f4c21a"), pupil: "slit" },
    tubes: [
      {
        points: curve(9, (u) => [0.13 + 0.1 * Math.sin(u * 2.4), 0.24 + 0.3 * u, -0.05 - 0.16 * u]),
        r: 0.05,
        end: 0.008,
        color: IVORY,
        mirror: true,
      },
      fangs(-0.095, 0.44, 0.075),
    ],
    balls: [
      { c: [0.078, 0.045, 0.468], r: [0.018, 0.014, 0.01], color: rgb("#0d2f18"), mirror: true },
    ],
    tail: [
      rod([0, 0.7, -0.2], [0, 0.42, -0.5], 0.14, 0.085, skin, 0.08),
      rod([0, 0.42, -0.5], [0, 0.52, -0.82], 0.085, 0.045, skin, 0.05),
      rod([0, 0.54, -0.82], [0, 0.72, -0.96], 0.085, 0.01, spike, 0.02),
    ],
    back: mirror([
      // Küçük yarasa kanatları.
      rod([0.08, 1.14, -0.24], [0.4, 1.5, -0.4], 0.035, 0.02, skin, 0.03, true),
      rod([0.12, 1.16, -0.26], [0.52, 1.18, -0.42], 0.07, 0.015, spike, 0.05, true, 2),
      rod([0.2, 1.24, -0.29], [0.5, 1.34, -0.42], 0.09, 0.015, spike, 0.05, true, 2),
      rod([0.12, 1.08, -0.26], [0.4, 0.98, -0.38], 0.06, 0.012, spike, 0.04, true, 2),
    ]),
    pile: 0.006,
  };
};

const snake = (): MascotLook => {
  const skin = rgb("#93a51f");
  const belly = rgb("#ecdf9c");
  const dark = rgb("#3f4d12");
  return {
    fur: skin,
    head: mirror([
      // Kobra başlığı: arkada geniş yassı kalkan.
      oval([0.13, -0.1, -0.1], [0.27, 0.33, 0.085], skin, 0.08, true),
      oval([0.1, -0.13, -0.045], [0.2, 0.26, 0.07], belly, 0.02, true),
      oval([0, 0.1, 0.03], [0.225, 0.185, 0.225], skin, 0.05),
      rod([0, 0.07, 0.12], [0, 0.03, 0.33], 0.17, 0.1, skin, 0.07),
      oval([0, -0.05, 0.17], [0.16, 0.07, 0.19], belly, 0.03),
    ]),
    eyes: { x: 0.138, y: 0.135, r: 0.056, iris: rgb("#f2c81e"), pupil: "slit", sink: 0.2 },
    tubes: [
      smile(-0.005, 0.15, 0.035),
      // Çatal dil.
      {
        points: [
          [0, -0.005, 0.4],
          [0, -0.03, 0.5],
        ],
        r: 0.013,
        color: rgb("#d3202c"),
      },
      {
        points: [
          [0, -0.03, 0.5],
          [0.035, -0.05, 0.57],
        ],
        r: 0.012,
        end: 0.003,
        color: rgb("#d3202c"),
        mirror: true,
      },
      fangs(-0.012, 0.392, 0.055),
      ...[-0.02, -0.1, -0.18, -0.26].map((y): Tube =>
        mark(
          [
            [0.0, y - 0.045],
            [0.09, y - 0.03],
            [0.2 - 0.1 * Math.max(0, -0.15 - y), y - 0.0],
          ],
          0.009,
          dark,
          0.005,
        ),
      ),
    ],
    balls: [
      { c: [0.04, 0.06, 0.42], r: [0.01, 0.008, 0.006], color: dark, mirror: true },
      // Başlığın gözleri.
      { c: [0.29, 0.0, -0.045], r: [0.045, 0.055, 0.02], color: dark, mirror: true },
      { c: [0.29, 0.0, -0.032], r: [0.024, 0.032, 0.016], color: rgb("#f2c81e"), mirror: true },
    ],
    tail: [
      rod([0, 0.68, -0.18], [0, 0.2, -0.42], 0.13, 0.11, skin, 0.08),
      rod([0, 0.18, -0.42], [0.18, 0.1, -0.72], 0.1, 0.075, skin, 0.05),
      rod([0.18, 0.1, -0.72], [0.02, 0.22, -0.95], 0.075, 0.015, dark, 0.05),
    ],
    pile: 0.004,
  };
};

const LOOKS: Record<MascotAnimal, () => MascotLook> = {
  wolf,
  lion,
  eagle,
  bull,
  bear,
  fox,
  tiger,
  horse,
  shark,
  owl,
  dragon,
  goat,
  rooster,
  snake,
  cat,
  dog,
};

export const mascotLook = (animal: MascotAnimal): MascotLook => LOOKS[animal]();

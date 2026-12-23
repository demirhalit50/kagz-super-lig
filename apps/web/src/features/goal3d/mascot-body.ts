import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Eyes, MascotLook, Tube } from "./mascot-heads";
import { distance, surface, type Blob, type Rgb, type Surface, type Vec3 } from "./mascot-mesh";

/**
 * Maskot kostümünün bedeni: koca kafa, tombul gövde, forma, şort, kocaman pabuçlar. Kollar yana
 * açık kurulur (T duruşu); köşeler kemiklere yumuşak ağırlıkla bağlanır, dirsek ve omuz peluş gibi
 * bükülür. Metre, ayaklar y = 0, yüz +z.
 */
export const HEAD_Y = 1.66;
export const BONES = [
  "hips",
  "spine",
  "head",
  "armL",
  "foreL",
  "armR",
  "foreR",
  "thighL",
  "shinL",
  "thighR",
  "shinR",
  "tail",
] as const;
export type BoneName = (typeof BONES)[number];
export const JOINTS: Record<BoneName, [BoneName | null, Vec3]> = {
  hips: [null, [0, 0.64, 0]],
  spine: ["hips", [0, 0.74, 0]],
  head: ["spine", [0, 1.36, -0.02]],
  armL: ["spine", [0.24, 1.19, 0]],
  foreL: ["armL", [0.51, 1.19, 0]],
  armR: ["spine", [-0.24, 1.19, 0]],
  foreR: ["armR", [-0.51, 1.19, 0]],
  thighL: ["hips", [0.15, 0.6, 0]],
  shinL: ["thighL", [0.165, 0.33, 0]],
  thighR: ["hips", [-0.15, 0.6, 0]],
  shinR: ["thighR", [-0.165, 0.33, 0]],
  tail: ["hips", [0, 0.72, -0.22]],
};

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (a: number, b: number, v: number) => {
  const u = clamp((v - a) / (b - a));
  return u * u * (3 - 2 * u);
};

type Region = "head" | "tail" | "spine" | "body";
/** Köşenin kemik ağırlıkları. */
function weights(region: Region, x: number, y: number): [number, number][] {
  const id = (n: BoneName) => BONES.indexOf(n);
  if (region !== "body") return [[id(region), 1]];
  const l = x > 0;
  const a = Math.abs(x);
  const arm = smooth(0.16, 0.34, a) * smooth(0.98, 1.1, y);
  if (y > 0.76 || arm > 0) {
    const fore = smooth(0.45, 0.57, a);
    return [
      [id("spine"), 1 - arm],
      [id(l ? "armL" : "armR"), arm * (1 - fore)],
      [id(l ? "foreL" : "foreR"), arm * fore],
    ];
  }
  const leg = (1 - smooth(0.46, 0.66, y)) * smooth(0.0, 0.08, a);
  const shin = 1 - smooth(0.27, 0.39, y);
  const up = smooth(0.66, 0.76, y);
  return [
    [id("hips"), (1 - leg) * (1 - up)],
    [id("spine"), (1 - leg) * up],
    [id(l ? "thighL" : "thighR"), leg * (1 - shin)],
    [id(l ? "shinL" : "shinR"), leg * shin],
  ];
}

function skinned(
  s: Surface,
  region: Region,
  color: (x: number, y: number, z: number, i: number) => ArrayLike<number>,
  fur: number,
): THREE.BufferGeometry {
  const n = s.position.length / 3;
  const colors = new Float32Array(n * 3);
  const index = new Uint16Array(n * 4);
  const weight = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const [x, y, z] = [s.position[3 * i]!, s.position[3 * i + 1]!, s.position[3 * i + 2]!];
    colors.set(Array.from(color(x, y, z, i)).slice(0, 3), 3 * i);
    weights(region, x, y).forEach(([b, w], k) => {
      index[4 * i + k] = b;
      weight[4 * i + k] = w;
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(s.position, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(s.normal, 3));
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  g.setAttribute("skinIndex", new THREE.BufferAttribute(index, 4));
  g.setAttribute("skinWeight", new THREE.BufferAttribute(weight, 4));
  g.setAttribute("fur", new THREE.BufferAttribute(new Float32Array(n).fill(fur), 1));
  g.setIndex(s.index);
  return g;
}

function boundsOf(blobs: readonly Blob[]): [Vec3, Vec3] {
  const box = new THREE.Box3();
  const p = new THREE.Vector3();
  for (const b of blobs) {
    if (b.cut) continue;
    const r = b.to ? Math.max(b.r[0], b.end!) : 0;
    for (const s of [-1, 1]) {
      box.expandByPoint(
        p.set(b.c[0] + s * (r || b.r[0]), b.c[1] + s * (r || b.r[1]), b.c[2] + s * (r || b.r[2])),
      );
      if (b.to) box.expandByPoint(p.set(b.to[0] + s * r, b.to[1] + s * r, b.to[2] + s * r));
    }
  }
  box.expandByScalar(0.05);
  return [box.min.toArray(), box.max.toArray()];
}

/** Parçaları tek yüzeye çevirir; kuytular (kulak dibi, çene altı) koyulaşır. */
function plush(
  blobs: readonly Blob[],
  region: Region,
  step: number,
  fur: number,
  lift: Vec3 = [0, 0, 0],
  paint?: (c: number[], x: number, y: number, z: number) => void,
): THREE.BufferGeometry {
  const field = (x: number, y: number, z: number) => distance(blobs, x, y, z);
  const s = surface(field, ...boundsOf(blobs), step);
  const c = [0, 0, 0];
  const colors: number[] = [];
  for (let i = 0; i < s.position.length; i += 3) {
    const [x, y, z] = [s.position[i]!, s.position[i + 1]!, s.position[i + 2]!];
    distance(blobs, x, y, z, c);
    paint?.(c, x, y, z);
    let open = 1;
    for (const d of [0.035, 0.08]) {
      const e = field(x + s.normal[i]! * d, y + s.normal[i + 1]! * d, z + s.normal[i + 2]! * d);
      open *= 0.6 + 0.4 * clamp(e / d);
    }
    colors.push(c[0]! * open, c[1]! * open, c[2]! * open);
    for (let k = 0; k < 3; k++) s.position[i + k]! += lift[k]!;
  }
  return skinned(s, region, (_x, _y, _z, i) => colors.slice(3 * i, 3 * i + 3), fur);
}

/** Kürksüz parçalar: göz, burun, boynuz. */
function solid(
  g: THREE.BufferGeometry,
  color: Rgb | ((i: number) => Rgb),
  region: Region = "head",
) {
  const s: Surface = {
    position: Array.from(g.getAttribute("position").array),
    normal: Array.from(g.getAttribute("normal").array),
    index: Array.from(g.getIndex()!.array),
  };
  return skinned(s, region, (_x, _y, _z, i) => (typeof color === "function" ? color(i) : color), 0);
}

function tube(
  t: Tube,
  side: number,
  skin: (x: number, y: number) => number,
  pile: number,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(
    t.points.map(([x, y, z]) => new THREE.Vector3(x * side, y, z)),
  );
  const rings = t.points.length > 2 ? 14 : 5;
  const points = curve.getPoints(rings - 1);
  if (t.onSkin) for (const p of points) p.z = skin(p.x, p.y) + t.r * 0.25 + pile * 0.8;
  const position: number[] = [];
  const normal: number[] = [];
  const index: number[] = [];
  const sides = 8;
  const dir = new THREE.Vector3();
  const u = new THREE.Vector3(0, 0, 1);
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  points.forEach((p, i) => {
    dir.subVectors(points[Math.min(i + 1, rings - 1)]!, points[Math.max(0, i - 1)]!).normalize();
    if (Math.abs(dir.z) > 0.9 && i === 0) u.set(1, 0, 0);
    v.crossVectors(dir, u).normalize();
    u.crossVectors(v, dir).normalize();
    const along = i / (rings - 1);
    const r = t.r + ((t.end ?? t.r) - t.r) * (t.plump ? along ** 1.9 : along);
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      n.copy(u).multiplyScalar(Math.cos(a)).addScaledVector(v, Math.sin(a));
      position.push(p.x + n.x * r, p.y + n.y * r, p.z + n.z * r);
      normal.push(n.x, n.y, n.z);
      if (i > 0) {
        const o = (i - 1) * sides;
        const q = (j + 1) % sides;
        index.push(o + j, o + sides + j, o + q, o + q, o + sides + j, o + sides + q);
      }
    }
  });
  for (const [ring, flip] of [
    [0, true],
    [rings - 1, false],
  ] as const) {
    const o = ring * sides;
    for (let j = 1; j + 1 < sides; j++)
      index.push(...(flip ? [o, o + j, o + j + 1] : [o, o + j + 1, o + j]));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  g.setIndex(index);
  return solid(g.translate(0, HEAD_Y, 0), t.color);
}

const ball = (c: Vec3, r: Vec3, color: Rgb, w = 14, h = 10) =>
  solid(new THREE.SphereGeometry(1, w, h).scale(...r).translate(c[0], c[1] + HEAD_Y, c[2]), color);

/** Parlak göz: beyaz, iris, bebek, ışık parıltısı ve kürk renginde üst göz kapağı. */
function eye(e: Eyes, side: number, z: number, lid: Rgb): THREE.BufferGeometry[] {
  const r = e.r * 1.2;
  const depth = z - r * (e.sink ?? 0.38);
  const out: THREE.BufferGeometry[] = [];
  const profile = [0, 0.24, 0.44, 0.46, 0.8, 0.81, 0.9, 1.1, 1.5, 2, 2.6];
  const wide = 22;
  const position: number[] = [];
  const colors: Rgb[] = [];
  const index: number[] = [];
  const round = (e.pupil ?? "round") === "round";
  const dark: Rgb = [0.006, 0.005, 0.007];
  const rim: Rgb = [e.iris[0] * 0.35, e.iris[1] * 0.35, e.iris[2] * 0.35];
  profile.forEach((a, i) => {
    for (let j = 0; j < wide; j++) {
      const b = (j / wide) * Math.PI * 2;
      position.push(Math.sin(a) * Math.cos(b), Math.sin(a) * Math.sin(b), Math.cos(a));
      colors.push(
        a < 0.45 && round ? dark : a < 0.805 ? e.iris : a < 0.85 ? rim : [0.86, 0.86, 0.84],
      );
      if (i > 0) {
        const o = (i - 1) * wide;
        const q = (j + 1) % wide;
        index.push(o + j, o + wide + j, o + q, o + q, o + wide + j, o + wide + q);
      }
    }
  });
  const place = (g: THREE.BufferGeometry) =>
    g
      .scale(r, r * 1.08, r)
      // Bakış hafif dışa ve yukarı.
      .rotateY(side * 0.2)
      .translate(side * e.x, e.y + HEAD_Y, depth);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(position.slice(), 3));
  g.setIndex(index);
  out.push(solid(place(g), (i) => colors[i]!));
  const dot = (x: number, y: number, size: Vec3, color: Rgb) =>
    out.push(
      solid(
        place(
          new THREE.SphereGeometry(1, 10, 8)
            .scale(...size)
            .translate(x, y, Math.sqrt(1 - x * x - y * y) * 0.985),
        ),
        color,
      ),
    );
  if (e.pupil === "slit") dot(0, 0, [0.13, 0.52, 0.06], dark);
  if (e.pupil === "bar") dot(0, 0, [0.42, 0.15, 0.06], dark);
  dot(-0.2, 0.3, [0.14, 0.15, 0.05], [1, 1, 1]);
  dot(0.2, -0.22, [0.07, 0.07, 0.04], [0.8, 0.8, 0.8]);
  out.push(
    solid(
      place(
        new THREE.SphereGeometry(1.09, 18, 6, 0, Math.PI * 2, 0, 0.74)
          .rotateX(0.12)
          .rotateZ(-side * 0.1),
      ),
      [lid[0] * 0.72, lid[1] * 0.72, lid[2] * 0.72],
    ),
  );
  return out;
}

/** Formanın alanı: gövde ve kollar, eteği düz kesik. */
const SHIRT: Blob[] = [
  { c: [0, 0.93, 0.012], r: [0.345, 0.35, 0.305], color: [1, 1, 1], k: 0.05 },
  { c: [0, 1.15, 0], r: [0.27, 0.19, 0.215], color: [1, 1, 1], k: 0.12 },
  ...[1, -1].map((s): Blob => ({
    c: [0.17 * s, 1.2, 0],
    to: [0.45 * s, 1.19, 0],
    r: [0.145, 0, 0],
    end: 0.142,
    color: [1, 1, 1],
    k: 0.09,
  })),
];
const HEM = 0.655;
const CUFF = 0.475;

export interface MascotColors {
  shorts: Rgb;
  socks: Rgb;
  boots: Rgb;
}

export interface MascotGeometry {
  /** Kürk ve parlak parçalar (köşe renkli); `fur` niteliği kürkte 1. */
  body: THREE.BufferGeometry;
  /** Yalnızca kürk: tüy katmanları bunu kullanır. */
  fur: THREE.BufferGeometry;
  shirt: THREE.BufferGeometry;
}

/** `head` false: yüklenen görselli maskot, kafası ayrı takılır (mascot-image.ts). */
export function mascotGeometry(
  look: MascotLook,
  colors: MascotColors,
  low = false,
  head = true,
): MascotGeometry {
  const fine = low ? 0.031 : 0.021;
  const coarse = low ? 0.04 : 0.029;
  const { fur, stripes } = look;
  const paw = look.paw ?? fur;
  const side = (s: number): Blob[] => {
    const at = (x: number, y: number, z: number): Vec3 => [x * s, y, z];
    const bar = (a: Vec3, b: Vec3, r: number, end: number, color: Rgb, k = 0.04): Blob => ({
      c: a,
      to: b,
      r: [r, r, r],
      end,
      color,
      k,
    });
    return [
      bar(at(0.38, 1.19, 0), at(0.72, 1.19, 0), 0.105, 0.088, fur),
      { c: at(0.8, 1.185, 0), r: [0.105, 0.085, 0.1], color: paw, k: 0.03 },
      // Dört parmaklı eldiven el.
      bar(at(0.86, 1.19, 0.055), at(0.935, 1.185, 0.075), 0.041, 0.036, paw, 0.02),
      bar(at(0.87, 1.19, 0), at(0.955, 1.185, 0.0), 0.043, 0.037, paw, 0.02),
      bar(at(0.86, 1.19, -0.055), at(0.935, 1.185, -0.075), 0.041, 0.036, paw, 0.02),
      bar(at(0.77, 1.21, 0.075), at(0.81, 1.235, 0.145), 0.04, 0.034, paw, 0.02),
      bar(at(0.16, 0.5, 0), at(0.165, 0.42, 0), 0.128, 0.112, fur),
    ];
  };
  const paint = stripes
    ? (c: number[], x: number, y: number, z: number) => {
        const a = Math.abs(x);
        const u = y > 1 && z > -0.2 ? a * 11 : z < -0.25 ? (y - z) * 6.5 : y * 9;
        const band = smooth(0.62, 0.74, Math.sin(u * 6.283 * 0.95 + 2.2 * z * 10));
        if (a > 0.72 && y > 1) return;
        for (let i = 0; i < 3; i++) c[i] = c[i]! + (stripes[i]! - c[i]!) * band;
      }
    : undefined;
  const furry: THREE.BufferGeometry[] = [
    plush(side(1), "body", coarse, 1, undefined, paint),
    plush(side(-1), "body", coarse, 1, undefined, paint),
    plush(look.tail, "tail", coarse, 1, undefined, paint),
  ];
  if (look.back) furry.push(plush(look.back, "spine", coarse, 1));
  const hard: THREE.BufferGeometry[] = [];
  if (head) {
    // Boyun kafanın altını gövdeye bağlar.
    const skull: Blob[] = [
      ...look.head,
      {
        c: [0, -0.2, -0.03],
        to: [0, -0.36, -0.03],
        r: [0.16, 0, 0],
        end: 0.17,
        color: fur,
        k: 0.05,
      },
    ];
    furry.push(plush(skull, "head", fine, 1, [0, HEAD_Y, 0]));
    const skin = (x: number, y: number) => {
      let z = 0.75;
      for (let i = 0; i < 60; i++) {
        const d = distance(look.head, x, y, z);
        if (d < 0.0015 || z < -0.2) break;
        z -= Math.max(0.002, d * 0.7);
      }
      return z;
    };
    for (const s of [1, -1]) {
      hard.push(...eye(look.eyes, s, skin(look.eyes.x * s, look.eyes.y), fur));
      for (const t of look.tubes) if (s > 0 || t.mirror) hard.push(tube(t, s, skin, look.pile));
      for (const b of look.balls)
        if (s > 0 || b.mirror) hard.push(ball([b.c[0] * s, b.c[1], b.c[2]], b.r, b.color));
    }
  }
  const cloth: Blob[] = [
    { c: [0, 0.68, 0.005], r: [0.325, 0.17, 0.288], color: colors.shorts, k: 0.05 },
    ...[1, -1].map((s): Blob => ({
      c: [0.15 * s, 0.62, 0],
      to: [0.168 * s, 0.47, 0],
      r: [0.165, 0, 0],
      end: 0.158,
      color: colors.shorts,
      k: 0.05,
    })),
  ];
  hard.push(plush(cloth, "body", coarse, 0.5));
  for (const s of [1, -1]) {
    const x = 0.168 * s;
    hard.push(
      plush(
        [
          {
            c: [x, 0.33, 0],
            to: [x, 0.14, 0],
            r: [0.135, 0, 0],
            end: 0.114,
            color: colors.socks,
            k: 0.01,
          },
          // Kocaman krampon: kalın beyaz taban, yuvarlak burun.
          { c: [x, 0.095, 0.02], r: [0.128, 0.105, 0.155], color: colors.boots, k: 0.012 },
          { c: [x, 0.085, 0.15], r: [0.142, 0.1, 0.165], color: colors.boots, k: 0.05 },
          { c: [x, 0.03, 0.09], r: [0.15, 0.034, 0.245], color: [0.85, 0.85, 0.85], k: 0.008 },
        ],
        "body",
        coarse,
        0.2,
      ),
    );
  }
  const shirt = surface(
    (x, y, z) => Math.max(distance(SHIRT, x, y, z), HEM - y, Math.abs(x) - CUFF),
    [-0.6, 0.6, -0.36],
    [0.6, 1.42, 0.36],
    coarse,
  );
  const furGeometry = mergeGeometries(furry)!;
  const bodyGeometry = mergeGeometries([furGeometry, ...hard])!;
  for (const g of [...furry, ...hard]) g.dispose();
  return {
    body: bodyGeometry,
    fur: furGeometry,
    shirt: skinned(shirt, "body", () => [1, 1, 1], 0),
  };
}

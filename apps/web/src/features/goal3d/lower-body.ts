import * as THREE from "three";

/**
 * Oyuncunun belden aşağısı koddan üretilir (Burak, 2026-12-23: "bel bölgesinin altı çok kötü
 * duruyor"). Paket modelde uyluk boyanıp şişirilerek şort yapılıyordu: şort bisiklet taytı gibi
 * duruyor, koşuda balonlaşıyordu. Burada bacak (uyluk, diz, baldır, çorap) ile şort ayrı
 * yüzeylerdir; ikisi de modelin iskeletine kemiklenir ve bütün oyuncularda ortaktır.
 *
 * Ölçüler bağlanma pozunda, metre; y yukarı, +z ön, +x oyuncunun solu. Kalça eklemi y 0,971,
 * diz 0,542, bilek 0,086.
 */
export type BoneIndex = Record<"pelvis" | "thigh" | "calf" | "foot", readonly [number, number]>;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (a: number, b: number, v: number) => {
  const u = clamp01((v - a) / (b - a));
  return u * u * (3 - 2 * u);
};
const bell = (d: number, width: number) => Math.exp(-(d * d) / (width * width));

/** Satırları yüksekliğe göre okur: ilk sütun y (yukarıdan aşağı), araları yumuşak eğri. */
function sample(rows: readonly (readonly number[])[], y: number): number[] {
  let i = 0;
  while (i < rows.length - 2 && y < rows[i + 1]![0]!) i++;
  const [a, b] = [rows[i]!, rows[i + 1]!];
  const before = rows[Math.max(0, i - 1)]!;
  const after = rows[Math.min(rows.length - 1, i + 2)]!;
  const span = b[0]! - a[0]!;
  const u = clamp01((y - a[0]!) / span);
  return a.slice(1).map((p, k) => {
    const q = b[k + 1]!;
    const slope = (lo: readonly number[], hi: readonly number[]) =>
      hi[0] === lo[0] ? 0 : ((hi[k + 1]! - lo[k + 1]!) / (hi[0]! - lo[0]!)) * span;
    const [m0, m1] = [slope(before, b), slope(a, after)];
    const [u2, u3] = [u * u, u * u * u];
    return (
      (2 * u3 - 3 * u2 + 1) * p + (u3 - 2 * u2 + u) * m0 + (3 * u2 - 2 * u3) * q + (u3 - u2) * m1
    );
  });
}

/**
 * Kalçada bir noktanın uyluklara bağlılığı: [kendi bacağı, öteki bacak]; kalanı leğen. Önde kasık
 * çizgisinden, arkada kalça kıvrımından kırılır. Orta çizgide iki bacağın payı eşittir, böylece
 * sol ve sağ yarının dikişi hiçbir adımda açılmaz. Şort, bacak ve formanın eteği aynı kuralı
 * kullandığı için birbirinin içine geçmez.
 */
export function hipWeights(x: number, y: number, z: number): [number, number] {
  const side = Math.abs(x);
  const back = 1 - smooth(-0.13, 0.05, z);
  const low = 0.85 - 0.08 * back;
  const high = 0.99 - 0.015 * back + 0.03 * smooth(0.1, 0.18, side);
  const bend = 1 - smooth(low, high, y);
  const own = 0.5 + 0.5 * smooth(0, 0.085, side + 0.35 * Math.max(0, 0.815 - y));
  return [bend * own, bend * (1 - own)];
}

interface Part {
  position: number[];
  loose: number[];
  index: number[];
  skin: number[];
  weight: number[];
}
const part = (): Part => ({ position: [], loose: [], index: [], skin: [], weight: [] });

function put(
  out: Part,
  bones: BoneIndex,
  side: number,
  [x, y, z]: [number, number, number],
  loose: number,
  knee: number,
  ankle: number,
) {
  const own = side > 0 ? 0 : 1;
  const [mine, other] = hipWeights(x, y, z);
  out.position.push(side * x, y, z);
  out.loose.push(loose);
  // Dizin altında yalnızca baldır ve ayak; dört kemik yeter.
  if (knee > 0) {
    out.skin.push(bones.thigh[own], bones.calf[own], bones.foot[own], 0);
    out.weight.push(1 - knee, knee * (1 - ankle), knee * ankle, 0);
  } else {
    out.skin.push(bones.thigh[own], bones.thigh[1 - own]!, bones.pelvis[0], 0);
    out.weight.push(mine, other, 1 - mine - other, 0);
  }
}

/** İki halka arasını örer; `skip` verilen yüzler çizilmez. */
function weave(
  out: Part,
  side: number,
  first: number,
  rings: number,
  n: number,
  skip?: (ring: number, j: number) => boolean,
  /** Halkanın açısı azalarak dönüyorsa yüzler ters örülür ki dışarı baksın. */
  clockwise = false,
) {
  for (let r = 0; r + 1 < rings; r++)
    for (let j = 0; j < n; j++) {
      if (skip?.(r, j)) continue;
      const a = first + r * n + j;
      const b = first + r * n + ((j + 1) % n);
      const [c, d] = [a + n, b + n];
      if (side > 0 !== clockwise) out.index.push(a, b, c, b, d, c);
      else out.index.push(a, c, b, b, c, d);
    }
}

function finish(out: Part): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(out.position, 3));
  g.setAttribute("loose", new THREE.Float32BufferAttribute(out.loose, 1));
  g.setAttribute("skinIndex", new THREE.Uint8BufferAttribute(out.skin, 4));
  g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(out.weight, 4));
  g.setIndex(out.index);
  g.computeVertexNormals();
  return g;
}

/** Çorabın üst kenarı: diz kapağının hemen altı. */
export const SOCK_TOP = 0.474;

// y, eksen x, eksen z, yanal yarıçap, ön, arka. Uyluk önde ve dışta dolgun, diz dar, baldır
// arkada ve yukarıda, bilek ince: 1,82 m'lik bir kanat oyuncusunun çevre ölçüleri.
const LEG = [
  // Şortun içinde kalan üst uyluk bilerek ince: kumaşı içeriden delmesin.
  [0.88, 0.1, -0.03, 0.055, 0.055, 0.06],
  [0.8, 0.108, -0.032, 0.068, 0.066, 0.066],
  [0.72, 0.116, -0.034, 0.074, 0.075, 0.068],
  [0.66, 0.119, -0.036, 0.071, 0.073, 0.064],
  [0.61, 0.12, -0.039, 0.062, 0.064, 0.057],
  [0.575, 0.12, -0.042, 0.057, 0.06, 0.052],
  [0.54, 0.12, -0.044, 0.055, 0.059, 0.049],
  [0.505, 0.12, -0.049, 0.052, 0.054, 0.049],
  [0.47, 0.12, -0.055, 0.05, 0.048, 0.052],
  [0.43, 0.121, -0.06, 0.053, 0.045, 0.061],
  [0.385, 0.121, -0.064, 0.0555, 0.044, 0.0665],
  [0.34, 0.121, -0.068, 0.053, 0.042, 0.062],
  [0.29, 0.12, -0.072, 0.047, 0.04, 0.052],
  [0.24, 0.119, -0.076, 0.041, 0.0375, 0.043],
  [0.19, 0.1185, -0.08, 0.0365, 0.036, 0.0385],
  [0.14, 0.119, -0.084, 0.0345, 0.036, 0.0375],
  [0.1, 0.1205, -0.085, 0.0365, 0.04, 0.037],
  [0.05, 0.122, -0.08, 0.033, 0.046, 0.034],
] as const;

/** Kasların silüeti: açı 0 dış yan, π/2 ön, π iç yan, −π/2 arka. */
function muscle(angle: number, y: number): number {
  const at = (a: number, width: number) =>
    bell(Math.atan2(Math.sin(angle - a), Math.cos(angle - a)), width);
  return (
    // Dış ve iç uyluk kası; içteki dizin hemen üstünde damla biçiminde biter.
    0.0045 * at(0.75, 0.55) * bell(y - 0.7, 0.075) +
    0.0065 * at(2.25, 0.5) * bell(y - 0.622, 0.036) +
    // Diz kapağı ve altındaki kiriş, iki yanındaki çukurlar.
    0.0055 * at(1.57, 0.42) * bell(y - 0.55, 0.026) +
    0.0045 * at(1.57, 0.28) * bell(y - 0.492, 0.018) -
    0.0035 * (at(0.62, 0.3) + at(2.52, 0.3)) * bell(y - 0.535, 0.035) -
    // Diz arkasındaki oluk ve kirişler.
    0.004 * at(-1.57, 0.4) * bell(y - 0.55, 0.045) +
    // Baldırın iki başı: dıştaki yukarıda, içteki aşağıda ve daha dolgun.
    0.0045 * at(-0.75, 0.55) * bell(y - 0.4, 0.06) +
    0.0065 * at(-2.35, 0.55) * bell(y - 0.372, 0.06) -
    // Kaval kemiği önde düz iner; aşilin iki yanı içeri çekilir.
    0.0025 * (at(0.7, 0.35) + at(2.44, 0.35)) * bell(y - 0.33, 0.12) -
    0.004 * (at(-0.72, 0.4) + at(-2.42, 0.4)) * bell(y - 0.17, 0.05) +
    // Bilek kemikleri.
    0.004 * (at(0, 0.35) + at(3.14, 0.35)) * bell(y - 0.105, 0.018)
  );
}

function buildLegs(bones: BoneIndex): THREE.BufferGeometry {
  const out = part();
  const n = 24;
  // Diz ve çorap kenarında sık, düz yerlerde seyrek halkalar.
  const levels = [
    0.86, 0.8, 0.75, 0.71, 0.68, 0.655, 0.635, 0.617, 0.6, 0.583, 0.567, 0.552, 0.537, 0.522, 0.507,
    0.493, 0.482,
  ].map((y) => [y, 0] as const);
  const sock = [
    // Çorabın kıvrık üst kenarı tenden bir iki milim dışarıda başlar.
    [SOCK_TOP + 0.0005, 0.0008],
    [SOCK_TOP, 0.003],
    [SOCK_TOP - 0.004, 0.0042],
    ...[
      0.455, 0.435, 0.415, 0.395, 0.373, 0.35, 0.325, 0.3, 0.27, 0.24, 0.21, 0.185, 0.165, 0.148,
      0.132, 0.117, 0.102, 0.085, 0.05,
    ].map((y) => [y, 0.0026] as const),
  ] as const;
  const rings = [...levels, ...sock];
  for (const side of [1, -1]) {
    const first = out.position.length / 3;
    for (const [y, grow] of rings) {
      const [cx, cz, rx, rf, rb] = sample(LEG, y) as [number, number, number, number, number];
      // Uzun çorap bilekte iki üç halka hâlinde toplanır.
      const crumple =
        grow > 0 ? 0.0016 * bell(y - 0.155, 0.035) * Math.sin(y * 260 + side * 1.3) : 0;
      for (let j = 0; j < n; j++) {
        const a = (j / n) * Math.PI * 2;
        const [c, s] = [Math.cos(a), Math.sin(a)];
        const bulge = muscle(a, y) + grow + crumple * (1 + 0.5 * Math.sin(3 * a));
        const x = cx + (rx + bulge) * c;
        const z = cz + ((s > 0 ? rf : rb) + bulge) * s;
        // Diz önde geniş, arkada dar bir kuşakta kırılır.
        const knee = 1 - smooth(0.49 - 0.012 * s, 0.6 + 0.012 * s, y);
        const ankle = 1 - smooth(0.07, 0.135, y);
        put(out, bones, side, [x, y, z], 0, knee, ankle);
      }
    }
    weave(out, side, first, rings.length, n);
  }
  return finish(out);
}

interface Garment {
  /** y, dış yan, iç yan, ön, arka: kumaşın bacağa göre durduğu yer. */
  shape: readonly (readonly number[])[];
  levels: readonly number[];
  /** Paçaya doğru büyüyen dalga (m). */
  flute: number;
}

const HIP_ROWS = [
  [1.03, 0.146, 0, 0.076, -0.1],
  [0.98, 0.163, 0, 0.086, -0.122],
  [0.93, 0.18, 0, 0.086, -0.14],
  [0.88, 0.19, 0, 0.079, -0.144],
  [0.83, 0.196, 0, 0.069, -0.135],
] as const;
/** Kasık dikişinin yüksekliği: üstünde iki yarı birleşik, altında iki ayrı paça. */
const CROTCH = 0.812;

const SHORTS: Garment = {
  shape: [
    ...HIP_ROWS,
    [0.78, 0.201, 0.003, 0.062, -0.127],
    [0.72, 0.206, 0.012, 0.057, -0.122],
    [0.66, 0.21, 0.021, 0.054, -0.12],
    [0.61, 0.213, 0.026, 0.053, -0.12],
  ],
  levels: [
    1.03,
    1.0,
    0.97,
    0.94,
    0.91,
    0.885,
    0.86,
    0.835,
    CROTCH,
    0.798,
    0.78,
    0.758,
    0.735,
    0.71,
    0.685,
    0.662,
    0.645,
    0.63,
  ],
  flute: 0.0062,
};
const TROUSERS: Garment = {
  shape: [
    ...HIP_ROWS,
    [0.78, 0.198, 0.004, 0.06, -0.125],
    [0.7, 0.198, 0.02, 0.054, -0.118],
    [0.6, 0.192, 0.034, 0.044, -0.112],
    [0.5, 0.187, 0.046, 0.03, -0.114],
    [0.38, 0.184, 0.054, 0.01, -0.13],
    [0.25, 0.18, 0.059, -0.008, -0.14],
    [0.12, 0.178, 0.064, -0.014, -0.147],
    [0.04, 0.18, 0.066, -0.006, -0.15],
  ],
  levels: [
    1.03,
    1.0,
    0.97,
    0.94,
    0.91,
    0.885,
    0.86,
    0.835,
    CROTCH,
    0.798,
    0.78,
    0.75,
    0.71,
    0.67,
    0.63,
    0.6,
    0.57,
    0.54,
    0.51,
    0.48,
    0.44,
    0.39,
    0.34,
    0.29,
    0.24,
    0.19,
    0.15,
    0.115,
    0.085,
    0.055,
  ],
  flute: 0.0022,
};

const N = 34;
/** Halkanın kaç noktası dışarıda (ön dikişten arka dikişe); kalanı paçanın iç yüzü. */
const OUTER = 24;
/** Ön ve arka dikişin paçadaki açısı. */
const SEAM = (128 / 180) * Math.PI;

function garmentRing({ shape, flute }: Garment, side: number, y: number): [number, number][] {
  const [outer, inner, front, back] = sample(shape, y) as [number, number, number, number];
  const split = 1 - smooth(0.748, CROTCH, y);
  const cx = (outer + inner) / 2;
  const cz = (front + back) / 2;
  const [rx, rz] = [(outer - inner) / 2, (front - back) / 2];
  const wave = flute * (1 - smooth(0.64, 0.86, y));
  const ring: [number, number][] = [];
  for (let j = 0; j < N; j++) {
    const away = j > OUTER;
    const u = away ? (j - OUTER) / (N - OUTER) : j / OUTER;
    // Paça: tam halka.
    const a = away ? -SEAM - u * (2 * Math.PI - 2 * SEAM) : SEAM - u * 2 * SEAM;
    const fold =
      wave *
      (Math.sin(5 * a + 1.1 * side) + 0.6 * Math.sin(8 * a - 0.7 + 2 * side)) *
      (0.35 + 0.65 * smooth(-1, 0.4, Math.cos(a)));
    const legX = cx + (rx + fold) * Math.cos(a);
    const legZ = cz + (rz + fold) * Math.sin(a);
    // Kalça: orta çizgiden orta çizgiye yarım halka; iç yüz orta düzlemdedir ve çizilmez.
    const h = Math.PI / 2 - u * Math.PI;
    const round = (v: number) => Math.sign(v) * Math.abs(v) ** 0.86;
    const hipX = away ? 0 : outer * round(Math.max(0, Math.cos(h)));
    const hipZ = away ? back + (front - back) * u : cz + rz * round(Math.sin(h));
    ring.push([hipX + (legX - hipX) * split, hipZ + (legZ - hipZ) * split]);
  }
  return ring;
}

function buildGarment(spec: Garment, bones: BoneIndex): THREE.BufferGeometry {
  const out = part();
  const hem = spec.levels.at(-1)!;
  const short = hem > 0.3;
  const top = spec.levels.length;
  // Paçanın kalınlığı: kenar içeri kıvrılır.
  const rings: [y: number, inset: number][] = [
    ...spec.levels.map((y): [number, number] => [y, 0]),
    [hem - 0.0015, 0.0022],
    [hem + 0.004, 0.0048],
    [hem + 0.03, 0.006],
  ];
  const seam: number[] = [];
  for (const side of [1, -1]) {
    const first = out.position.length / 3;
    for (const [r, [y, inset]] of rings.entries()) {
      const ring = garmentRing(spec, side, y);
      const mid = ring.reduce((s, p) => [s[0]! + p[0] / N, s[1]! + p[1] / N], [0, 0]);
      for (const [j, [x, z]] of ring.entries()) {
        const [dx, dz] = [x - mid[0]!, z - mid[1]!];
        const len = Math.max(0.01, Math.hypot(dx, dz));
        // Paça dış yanda bir parmak yukarıda, kenarı hafif dalgalı durur.
        const near = 1 - smooth(hem, hem + 0.07, y);
        const rise = short
          ? near *
            (0.012 * smooth(0.02, 0.09, dx) + 0.003 * Math.sin(2 * Math.atan2(dz, dx) + side))
          : near * 0.02 * smooth(0.02, 0.06, dz);
        const at: [number, number, number] = [
          x - (dx / len) * inset,
          y + rise,
          z - (dz / len) * inset,
        ];
        const loose = 1 - smooth(hem, 0.86, y);
        const knee = short ? 0 : 1 - smooth(0.485, 0.605, y);
        if (at[0] < 1e-5 && r < top) seam.push(out.position.length / 3);
        put(out, bones, side, at, loose, knee, 0);
      }
    }
    weave(
      out,
      side,
      first,
      rings.length,
      N,
      (r, j) => rings[r + 1]![0] >= CROTCH && r + 1 < top && j >= OUTER,
      true,
    );
  }
  const g = finish(out);
  // İki yarının orta dikişi tek yüzey gibi ışık alır.
  const normal = g.getAttribute("normal");
  for (const i of seam) {
    const [y, z] = [normal.getY(i), normal.getZ(i)];
    const len = Math.hypot(y, z) || 1;
    normal.setXYZ(i, 0, y / len, z / len);
  }
  return g;
}

/** Aynı iskelet sırası için bir kez üretilir. */
const cache = new Map<string, THREE.BufferGeometry>();
export function lowerBodyGeometry(
  kind: "legs" | "shorts" | "trousers",
  bones: BoneIndex,
): THREE.BufferGeometry {
  const key = kind + JSON.stringify(bones);
  let g = cache.get(key);
  if (!g) {
    g =
      kind === "legs"
        ? buildLegs(bones)
        : buildGarment(kind === "shorts" ? SHORTS : TROUSERS, bones);
    cache.set(key, g);
  }
  return g;
}

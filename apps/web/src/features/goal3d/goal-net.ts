import * as THREE from "three";

// Kale ağının biçimi, topla dinamiği ve çizimi. Bütün ölçüler kalenin kendi eksenindedir (metre):
// d çizginin arkasına, y yukarı, z kale boyunca. Hareket yalnızca geçen süreden hesaplanır:
// geri sarınca ve ağır çekimde aynı dalga görünür.
export type Vec = readonly [d: number, y: number, z: number];

/** Direk ortası, üst direk ortası, arka üst köşenin derinliği, taban çubuğunun derinliği. */
export const POST_Z = 3.72,
  BAR_Y = 2.5,
  HEAD_D = 1.95,
  BASE_D = 2.35;
/** Arka üst köşe: gergi ipi buradan direğe gider. */
export const CORNER: Vec = [HEAD_D, 2.36, POST_Z + 0.14];
/** Yayında top yakına göre biraz iri çizilir (scene.ts); ağ iki boyu da içine alır. */
const BALL = 0.125;
const { smoothstep, lerp, clamp } = THREE.MathUtils;
const bow = (t: number) => 4 * t * (1 - t);
const middle = (z: number) => 1 - Math.min(1, (z / POST_Z) ** 2);

/** Tavan ağı: üst direkten arka halata iner, iki köşe arasında kendi ağırlığıyla sarkar. */
export function roofAt(d: number, z: number) {
  const k = clamp(d / HEAD_D, 0, 1.2);
  return lerp(BAR_Y - 0.05, CORNER[1], k) - middle(z) * (0.17 * k + 0.05 * bow(Math.min(1, k)));
}
/** Arka ağ: halattan tabana dökülür, ortası hafif karın yapar. */
export function backAt(y: number, z: number) {
  const head = HEAD_D - 0.1 * middle(z);
  const v = clamp(y / roofAt(HEAD_D, z), 0, 1);
  return lerp(BASE_D, head, v) + 0.15 * bow(v) * (0.55 + 0.45 * middle(z));
}
/** Yan ağ: direkten arka köşeye gerilir. */
export function sideAt(d: number, y: number) {
  const k = clamp(d / HEAD_D, 0, 1),
    v = clamp(y / BAR_Y, 0, 1);
  return POST_Z + (CORNER[2] - POST_Z) * k * v + 0.07 * bow(k) * bow(v);
}

/** Bir noktanın ne kadar serbest olduğu: direğe, yere ve gergili köşelere bağlı yer az oynar. */
function looseness(d: number, y: number, z: number) {
  const corner = Math.hypot(d - CORNER[0], y - CORNER[1], Math.abs(z) - CORNER[2]);
  return (
    smoothstep(d, 0, 0.5) * smoothstep(y, 0.01, 0.34) * (0.12 + 0.88 * smoothstep(corner, 0, 1))
  );
}

/** Direğe yakın ip gergindir: sert golün fazladan esnemesi orada söner. */
const inner = (z: number) => 1 - smoothstep(Math.abs(z), 2.5, 3.35);

/** Topun çizgiyi geçtiği andaki yeri ve hızı (m, m/sn). */
export interface Entry {
  at: Vec;
  speed: Vec;
  /** Şutun şiddeti, 0–1. Ağın gerilmesini ve yayılan dalganın genliğini etkiler. */
  force?: number;
}
// Sabit eğriler 1/512 aralıkla örneklenir. Arada doğrusal geçiş uygulanır.
// Tablolar iki kale ve bütün tekrarlar için ortaktır.
const GRID = 512;
const core = Float64Array.from(
  { length: 20 * GRID + 1 },
  (_, i) => 0.79 / (1 + (i / GRID) ** 1.85),
);
const skirt = Float64Array.from(
  { length: 20 * GRID + 1 },
  (_, i) => 0.21 * Math.exp(-((i / GRID) ** 2) / 2.15),
);
function lookup(table: Float64Array, x: number) {
  const at = x * GRID;
  const i = Math.floor(at);
  if (i >= table.length - 1)
    return table === core ? 0.79 / (1 + x ** 1.85) : 0.21 * Math.exp((-x * x) / 2.15);
  return lerp(table[i]!, table[i + 1]!, at - i);
}
const STEP = 1 / 480;
const SECONDS = 5;
const FIELDS = 9;
const COUNT = Math.round(SECONDS / STEP);
type Front = { t: number; q: Vec; power: number; axis: number };

/** Top, temas ettiği her yüzü ayrı gerer. Yükleme ve boşalma farklıdır.
 * Sabit adım yalnızca gol başına bir kez çalışır. Geri sarma durum tutmaz. */
export function catchBall({ at, speed, force = 0 }: Entry) {
  const p = [...at],
    v = [...speed];
  const net = [0, 0, 0],
    swing = [0, 0, 0],
    on = [false, false, false];
  const touch = [...at],
    fronts: Front[] = [];
  const track = new Float32Array((COUNT + 1) * FIELDS);
  for (let n = 0; n <= COUNT; n++) {
    const k = n * FIELDS;
    const side = Math.sign(p[2]!) || 1;
    const pen = [
      p[0]! + BALL - backAt(p[1]!, p[2]!),
      p[1]! + BALL - roofAt(p[0]!, p[2]!),
      Math.abs(p[2]!) + BALL - sideAt(p[0]!, p[1]!),
    ];
    const d = p[0]! - Math.max(0, pen[0]!),
      y = p[1]! - Math.max(0, pen[1]!),
      z = p[2]! - side * Math.max(0, pen[2]!);
    const free = looseness(d, y, z);
    let held = false;
    for (let i = 0; i < 3; i++) {
      const way = i === 2 ? side : 1;
      const x = pen[i]!,
        vn = v[i]! * way;
      // Gergi noktalarında hareket alanı daha dar. Esnemeyi hız belirler.
      const soft =
        i === 0
          ? 0.19 + 0.81 * free * (0.69 + 0.31 * inner(z)) * (0.74 + 0.26 * force)
          : 0.28 + 0.52 * free;
      if (x > 0 && (on[i] || x >= net[i]! * way - 0.0001)) {
        if (!on[i] && (!fronts.length || vn > 1) && fronts.length < 6) {
          fronts.push({
            t: n * STEP,
            q: [d, y, z],
            axis: i,
            power: Math.min(0.159, 0.0054 * vn) * (0.87 + 0.13 * force),
          });
          // Düz ve sert vuruşu, arka ağın eğimi ivmesinin bir bölümünü yukarı çevirerek karşılar.
          if (i === 0 && vn > 12) {
            const level = 1 - smoothstep(Math.abs(speed[1]), 0, 0.65);
            const lift =
              smoothstep(vn, 12, 28) *
              inner(z) *
              force *
              free *
              level *
              (1 - smoothstep(y, 1, 1.88));
            v[1] = v[1]! + 4.9 * lift;
          }
          // Alçak şutta eğimli dip ipi topu hafifçe kaldırır.
          if (i === 0 && y < 0.23 && vn > 6)
            v[1] = Math.max(v[1]!, Math.min(1.48, vn * 0.071) * (1 - smoothstep(y, 0.14, 0.23)));
        }
        held = true;
        on[i] = true;
        // Yük bindiğinde lifler sertleşir, geri dönüşte enerjinin büyük kısmı kaybolur.
        const e = x / soft;
        const accel =
          vn > 0
            ? (144 * e + 472 * e ** 3 + 9 * vn) / soft
            : Math.max(0, 58 * e + 14 * vn) / Math.sqrt(soft);
        v[i] = way * (vn - STEP * accel);
        net[i] = way * x;
        swing[i] = v[i]!;
      } else {
        on[i] = false;
        // Serbest ip topu takip etmez.
        swing[i] = swing[i]! - STEP * (116 * net[i]! + 6.4 * swing[i]!);
        net[i] = net[i]! + STEP * swing[i]!;
      }
    }
    if (held) {
      touch[0] = d;
      touch[1] = y;
      touch[2] = z;
      for (let i = 0; i < 3; i++)
        if (!on[i]) v[i] = v[i]! * Math.exp(-STEP * (i === 1 ? 1.8 : 4.3));
    }
    track.set(p, k);
    track.set(net, k + 3);
    track.set(touch, k + 6);
    v[1] = v[1]! - 9.81 * STEP;
    for (let i = 0; i < 3; i++) p[i] = p[i]! + v[i]! * STEP;
    if (p[1]! <= BALL) {
      p[1] = BALL;
      const bounce = v[1]! < -0.7;
      v[1] = bounce ? -0.43 * v[1]! : 0;
      const pace = Math.hypot(v[0]!, v[2]!);
      const keep = bounce ? 0.79 : Math.max(0, 1 - (2.35 * STEP) / Math.max(0.00001, pace));
      v[0] = v[0]! * keep;
      v[2] = v[2]! * keep;
    }
    if (p[0]! < 0.65 && v[0]! < 0) v[0] = v[0]! * Math.exp(-16 * STEP);
  }
  function field(t: number, i: number) {
    const n = clamp(t / STEP, 0, COUNT),
      a = Math.min(Math.floor(n), COUNT - 1),
      k = a * FIELDS + i;
    return lerp(track[k]!, track[k + FIELDS]!, n - a);
  }
  const impact = fronts[0]?.t ?? SECONDS;
  // İlk dalga ve taban/üst halattan ters fazlı yansıma.
  function wave(dt: number, r: number) {
    const a = dt - r / 13.5;
    return a <= 0 || a > 1.65 ? 0 : Math.sin(27 * a) * Math.exp(-4.45 * a - 0.57 * r);
  }
  // Aynı karede tüm düğümlerin paylaştığı değerler. Geri sarınca da t üzerinden yenilenir.
  let sampled = -1,
    cd = 0,
    cy = 0,
    cz = 0,
    anchor = 1,
    fade = 1,
    slant = 0;
  return {
    impact,
    axis: fronts[0]?.axis ?? 0,
    ball: (t: number): Vec => [field(t, 0), field(t, 1), field(t, 2)],
    push(q: Vec, t: number, out: THREE.Vector3, slack = looseness(...q)) {
      out.set(0, 0, 0);
      if (t < impact || t >= SECONDS || q[0] <= 0 || q[1] <= 0.02) return;
      if (sampled !== t) {
        sampled = t;
        cd = field(t, 6);
        cy = field(t, 7);
        cz = field(t, 8);
        anchor = Math.max(0.045, looseness(cd, cy, cz) * 0.79);
        fade = 1 - smoothstep(t, SECONDS - 1.2, SECONDS - 0.2);
        // Çapraz gelişte uzak kenara doğru cep genişler.
        slant = Math.max(
          smoothstep(Math.abs(cz), 1.9, 3.35),
          smoothstep(cd, 1.65, 2.1) * smoothstep(Math.abs(field(t, 5)), 0, 0.14),
        );
      }
      const dx = q[0] - cd,
        dy = q[1] - cy,
        dz = q[2] - cz;
      const r = Math.sqrt(dx * dx + dy * dy + dz * dz);

      const tie = Math.min(1, slack / anchor);
      // Darbe noktasında top çapında cep. İpler temasın çevresine doğru toplanır.
      const far = Math.max(0, r - 0.175 - 0.14 * slant);
      const then = t - far / (23 + 19 * slant);
      const profile = tie * fade * (lookup(core, far / (0.53 + 0.26 * slant)) + lookup(skirt, far));
      const sample = clamp(then / STEP, 0, COUNT);
      const left = Math.min(Math.floor(sample), COUNT - 1);
      const k = left * FIELDS + 3;
      const f0 = sample - left;
      out
        .set(
          lerp(track[k]!, track[k + FIELDS]!, f0),
          lerp(track[k + 1]!, track[k + FIELDS + 1]!, f0),
          lerp(track[k + 2]!, track[k + FIELDS + 2]!, f0),
        )
        .multiplyScalar(profile);
      const pull = Math.min(0.25, out.length() * 0.34) * smoothstep(r, 0.12, 0.4);
      out.x -= dx * pull;
      out.y -= dy * pull;
      out.z -= dz * pull;
      for (const f of fronts) {
        const dt = t - f.t;
        if (dt <= 0 || dt > 2.25) continue;
        const a = q[0] - f.q[0],
          b = q[1] - f.q[1],
          c = q[2] - f.q[2];
        const span = a * a + c * c,
          radius = Math.sqrt(span + b * b);
        if (radius > dt * 13.5) continue;
        const mirror = Math.sqrt(span + Math.min((q[1] + f.q[1]) ** 2, (4.8 - q[1] - f.q[1]) ** 2));
        const pulse =
          f.power *
          (wave(dt, radius) - 0.48 * wave(dt, mirror)) *
          Math.min(1, slack * 3) *
          smoothstep(r, 0.22, 0.68) *
          fade;
        out.x += pulse * (f.axis === 0 ? 1 : 0.52) * smoothstep(q[0], 1.15, 1.9);
        out.y += pulse * (f.axis === 1 ? 1 : 0.68) * smoothstep(q[1], 1.77, 2.3);
        out.z +=
          pulse *
          (f.axis === 2 ? 1 : 0.68) *
          Math.sign(q[2]) *
          smoothstep(Math.abs(q[2]), 3.15, 3.72);
      }
      // Seyrek ağda bile temasın merkezindeki ipleri topun dışında tut.
      if (r < 0.72 && t < SECONDS - 0.25) {
        const bd = field(t, 0),
          by = field(t, 1),
          bz = field(t, 2);
        const x = q[0] + out.x - bd,
          h = q[1] + out.y - by,
          w = q[2] + out.z - bz;
        const radius = 0.145;
        const shell = (squared: number, signed: number) => {
          const cap = Math.sqrt(Math.max(0, radius * radius - squared));
          return Math.max(0, cap - signed) * (1 - smoothstep(squared, 0.013, 0.034)) * fade;
        };
        if (q[0] > 1.55 && field(t, 3) > 0) out.x += shell(h * h + w * w, x);
        if (q[1] > 2 && field(t, 4) > 0) out.y += shell(x * x + w * w, h);
        if (Math.abs(q[2]) > 3.42 && field(t, 5) * q[2] > 0)
          out.z += Math.sign(q[2]) * shell(x * x + h * h, Math.sign(q[2]) * w);
      }
    },
  };
}
export type Catch = ReturnType<typeof catchBall>;
export const NET_SECONDS = SECONDS;

/** Ağa yaslanan gövde ya da tavanda yuvarlanan top. `r`: yarıçap, `top`: boyu. */
export interface Body {
  d: number;
  z: number;
  r: number;
  top: number;
  /** Tavan ağının üstünde duran top. */
  roof?: boolean;
}

/** Gövdenin ağı ittiği yön ve miktar; ağa değmiyorsa null. */
function lean(b: Body): Vec | null {
  if (b.roof) return [0, -0.1, 0];
  if (b.d < 0.25 || b.d > BASE_D + 0.8 || Math.abs(b.z) > POST_Z + 0.8) return null;
  const y = 0.9;
  const side = Math.sign(b.z) || 1;
  const past = b.d - backAt(y, b.z),
    wide = Math.abs(b.z) - sideAt(b.d, y);
  const press = (gap: number) => (Math.abs(gap) >= b.r ? 0 : gap < 0.05 ? gap + b.r : gap - b.r);
  const back = wide < 0.1 ? press(past) : 0,
    flank = past < 0.1 ? press(wide) * side : 0;
  return back || flank ? [back, 0, flank] : null;
}

/** İki sıra altıgenlik döşemenin eni ve boyu (m): göz 14,5 cm. */
const CELL = 0.084;
const TILE_W = Math.sqrt(3) * CELL,
  TILE_H = 3 * CELL;

/**
 * Düğümlü altıgen örgü. Doku küçültüldükçe (mipmap) ipler kaynamadan ortalama bir tüle dönüşür;
 * tek piksellik teller gibi titremez.
 */
function meshTexture(width: number, anisotropy: number) {
  const height = Math.round((width * TILE_H) / TILE_W / 4) * 4;
  const data = new Uint8Array(width * height * 4);
  const centers: [number, number][] = [];
  for (let j = -1; j <= 3; j++)
    for (let i = -1; i <= 2; i++)
      centers.push([(i + (j % 2 ? 0.5 : 0)) * TILE_W, (j * TILE_H) / 2]);
  // Merkezler tüm doku boyunca sabit. Piksel başına dizi oluşturma veya sıralama.
  const count = centers.length;
  const xs = centers.map(([x]) => x);
  const ys = centers.map(([, y]) => y);
  const inv = new Float64Array(count * count);
  for (let a = 0; a < count; a++)
    for (let b = 0; b < a; b++)
      inv[a * count + b] = inv[b * count + a] = 0.5 / Math.hypot(xs[a]! - xs[b]!, ys[a]! - ys[b]!);
  const rope = 0.0042,
    soft = TILE_W / width;
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const x = ((i + 0.5) / width) * TILE_W,
        y = ((j + 0.5) / height) * TILE_H;
      let d0 = Infinity,
        d1 = Infinity,
        d2 = Infinity;
      let i0 = 0,
        i1 = 0,
        i2 = 0;
      for (let a = 0; a < count; a++) {
        const d = (x - xs[a]!) ** 2 + (y - ys[a]!) ** 2;
        if (d >= d2) continue;
        if (d >= d1) {
          d2 = d;
          i2 = a;
          continue;
        }
        d2 = d1;
        i2 = i1;
        if (d >= d0) {
          d1 = d;
          i1 = a;
        } else {
          d1 = d0;
          i1 = i0;
          d0 = d;
          i0 = a;
        }
      }
      const line = (d1 - d0) * inv[i0 * count + i1]!;
      const knot = Math.hypot(line, (d2 - d0) * inv[i0 * count + i2]!) * 0.62;
      const cover = Math.min(line / rope, knot / (rope * 1.25));
      const twist = 0.9 + 0.1 * Math.sin(((x * 0.7 + y) / 0.0085) * Math.PI * 2);
      const round = Math.sqrt(Math.max(0, 1 - Math.min(1, cover) ** 2));
      const k = (j * width + i) * 4;
      data.fill(Math.round(255 * (0.56 + 0.44 * round) * twist), k, k + 3);
      data[k + 3] = Math.round(255 * clamp(0.5 + ((1 - cover) * rope) / soft, 0, 1));
    }
  const tex = new THREE.DataTexture(data, width, height);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Örgüyü okuyan ortak parça. `aRope`: 1 kenar halatı (dolu çizilir), 0–0,6 ipin gerginliği. Uzakta
 * tül biraz güçlenir.
 */
function woven(material: THREE.Material, far: number, vertex = "") {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "void main() {",
        "attribute float aRope;\nvarying float vRope;\nvoid main() {\nvRope=aRope;",
      )
      .replace("#include <begin_vertex>", vertex || "#include <begin_vertex>");
    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", "varying float vRope;\nvoid main() {")
      .replace(
        "#include <map_fragment>",
        `vec4 weave=texture2D(map,vMapUv);
        vec2 cell=fwidth(vMapUv);
        float veil=smoothstep(.12,.75,max(cell.x,cell.y));
        weave.a=min(1.,weave.a*mix(1.,${far.toFixed(2)},veil));
        // Gerilen ip parlar: şişen cep önden bakınca da seçilir.
        float tension=clamp(vRope/.6,0.,1.);
        weave.a=min(1.,weave.a*(1.+mix(1.14,.36,veil)*tension));
        diffuseColor.rgb*=mix(weave.rgb,vec3(1.),max(smoothstep(.02,.42,vRope),veil*.6));
        diffuseColor.a*=max(weave.a,step(.95,vRope));`,
      );
  };
  material.customProgramCacheKey = () => `net-${far}-${vertex.length}`;
}

/** Ağ yüzeyi: tavan, arka, yanlar, yere yayılan etek ve kenar halatları tek geometride. */
function netGeometry(fine: boolean) {
  const rest: number[] = [],
    uv: number[] = [],
    rope: number[] = [],
    index: number[] = [];
  function panel(
    cols: number,
    rows: number,
    at: (u: number, v: number) => Vec,
    width: number,
    height: number,
    ease = 1,
  ) {
    const base = rest.length / 3;
    for (let i = 0; i <= cols; i++)
      for (let j = 0; j <= rows; j++) {
        const v = (j / rows) ** ease;
        rest.push(...at(i / cols, v));
        uv.push(((i / cols) * width) / TILE_W, (v * height) / TILE_H);
        rope.push(0);
        if (i < cols && j < rows) {
          const k = base + i * (rows + 1) + j;
          index.push(k, k + rows + 1, k + 1, k + 1, k + rows + 1, k + rows + 2);
        }
      }
  }
  // Ağ halkalara asıldığı için boydan boya hafif kıvrımlıdır; ortada belirgin, bağda sıfır.
  const fold = (s: number, v: number) =>
    0.022 * bow(v) * (Math.sin(s * 9.3) + 0.6 * Math.sin(s * 15.7 + 1.3));
  const wide = fine ? 76 : 48,
    high = fine ? 26 : 16,
    deep = fine ? 22 : 13;
  const backPoint = (u: number, v: number): Vec => {
    const flat = (2 * u - 1) * POST_Z;
    const y = v * roofAt(HEAD_D, flat);
    const d = backAt(y, flat);
    return [d + fold(flat, v) * bow(u), y, (2 * u - 1) * sideAt(d, y)];
  };
  // Telefonda sıralar dibe doğru sıklaşır: düşen top seyrek ağın köşesinden taşmaz.
  const ease = fine ? 1 : 1.5;
  panel(wide, high, backPoint, 2 * POST_Z, 2.5, ease);
  panel(
    wide,
    deep,
    (u, v) => {
      const flat = (2 * u - 1) * POST_Z;
      const z = (2 * u - 1) * sideAt(v * HEAD_D, roofAt(v * HEAD_D, flat));
      const d = v * (HEAD_D - 0.1 * middle(flat));
      return [d, roofAt(v * HEAD_D, flat) + 0.6 * fold(z, v) * bow(u), z];
    },
    2 * POST_Z,
    HEAD_D,
  );
  const sidePoint =
    (s: number) =>
    (u: number, v: number): Vec => {
      const y0 = v * roofAt(u * HEAD_D, POST_Z);
      const d = u * backAt(y0, POST_Z);
      return [d, y0, s * (sideAt(d, y0) + 0.7 * fold(d * 1.4, v) * bow(u))];
    };
  for (const s of [-1, 1]) panel(deep, high, sidePoint(s), 2.2, 2.45, ease);
  // Etek: ağın fazlası taban çubuğunun arkasında çime serilir, kenarı düzensizdir.
  const hem = (s: number) => 0.26 + 0.07 * Math.sin(s * 3.1) + 0.05 * Math.sin(s * 7.7 + 2);
  const lay = (s: number, v: number) => 0.035 + 0.03 * bow(v) * (1 + Math.sin(s * 11));
  panel(
    wide,
    2,
    (u, v) => {
      const z = (2 * u - 1) * (POST_Z + 0.02 + 0.12 * v);
      return [BASE_D + v * hem(z), lay(z, v), z];
    },
    2 * POST_Z,
    0.4,
  );
  if (fine)
    for (const s of [-1, 1])
      panel(
        10,
        2,
        (u, v) => [0.1 + u * (BASE_D + 0.1), lay(u * 2, v), s * (POST_Z + 0.6 * v * hem(u * 2.3))],
        2.3,
        0.3,
      );
  // Kenar halatları: üç yüzlü ince boru. Ağla aynı noktalardan geçer, onunla birlikte sallanır.
  function cord(steps: number, r: number, at: (u: number) => Vec) {
    const base = rest.length / 3;
    const dir = new THREE.Vector3(),
      a = new THREE.Vector3(),
      b = new THREE.Vector3();
    for (let i = 0; i <= steps; i++) {
      const p = at(i / steps);
      dir
        .fromArray(at(Math.min(1, (i + 0.5) / steps)))
        .sub(a.fromArray(at(Math.max(0, (i - 0.5) / steps))))
        .normalize();
      a.set(0.3, 1, 0.2).cross(dir).normalize();
      b.crossVectors(dir, a);
      for (let j = 0; j < 3; j++) {
        const c = (j / 3) * Math.PI * 2;
        for (let i = 0; i < 3; i++)
          rest.push(
            p[i]! + r * (Math.cos(c) * a.getComponent(i) + Math.sin(c) * b.getComponent(i)),
          );
        uv.push(0, 0);
        rope.push(1);
      }
      if (i < steps)
        for (let j = 0; j < 3; j++) {
          const k = base + i * 3 + j,
            m = base + i * 3 + ((j + 1) % 3);
          index.push(k, m, k + 3, m, m + 3, k + 3);
        }
    }
  }
  const long = wide;
  cord(long, 0.013, (u) => backPoint(u, 1));
  for (const s of [-1, 1]) {
    cord(deep, 0.012, (u) => sidePoint(s)(u, 1));
    cord(high, 0.012, (u) => backPoint((s + 1) / 2, u ** ease));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(index);
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(rest, 3).setUsage(THREE.DynamicDrawUsage),
  );
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute(
    "aRope",
    new THREE.Float32BufferAttribute(rope, 1).setUsage(THREE.DynamicDrawUsage),
  );
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  // En sert golde bile ağ kadrajdan erken silinmesin.
  geometry.boundingSphere!.radius += 2;
  return { geometry, rest };
}

/** Projektörün gölge yönü: yükseklik başına yerdeki kayma (scene.ts › sunOffset). */
const CAST: readonly [number, number] = [0.97, -0.67];
/** Geometriyi yere yansıtan köşe kodu; ağ sallanınca gölgesi de sallanır. */
export const flatten = (sign: number) =>
  `vec3 transformed=vec3(position.x+position.y*${(CAST[0] * sign).toFixed(3)},0.,position.z+position.y*${(CAST[1] * sign).toFixed(3)});`;

const textures: { fine?: THREE.DataTexture; plain?: THREE.DataTexture } = {};

/** `sign`: kalenin sahadaki ucu (−1 sol). `low`: telefon; seyrek örgü ve küçük doku. */
export function createNet(sign: number, low: boolean) {
  const map = low
    ? (textures.plain ??= meshTexture(256, 8))
    : (textures.fine ??= meshTexture(512, 16));
  const { geometry, rest } = netGeometry(!low);
  const material = new THREE.MeshStandardMaterial({
    color: 0xf4f7f8,
    map,
    roughness: 0.9,
    // İnce ip her yönden ışık alır; yüzey ışığa ters dönünce kararmaz.
    emissive: 0x636d76,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
  });
  // Uzaktan üst üste binen iki ağ katmanı topu perdelemesin.
  woven(material, 1.86);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "net";
  // Top ve oyuncu temas gölgelerinden sonra çizilir.
  mesh.renderOrder = 2;
  const dark = new THREE.MeshBasicMaterial({
    color: 0x03110a,
    map,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  woven(dark, 1.7, flatten(sign));
  const shadow = new THREE.Mesh(geometry, dark);
  shadow.name = "net-shadow";
  shadow.renderOrder = 1;

  const positions = geometry.getAttribute("position") as THREE.BufferAttribute;
  const tension = geometry.getAttribute("aRope") as THREE.BufferAttribute;
  const slack = tension.array.slice();
  const shift = new THREE.Vector3();
  // Düğümlerin sabit konum ve bağlarını her karede yeniden hesaplama.
  const knots: Vec[] = [];
  const freedom = new Float64Array(rest.length / 3);
  for (let i = 0; i < rest.length; i += 3) {
    const q: Vec = [rest[i]!, rest[i + 1]!, rest[i + 2]!];
    knots.push(q);
    freedom[i / 3] = looseness(...q);
  }
  let lastRun: Catch | undefined;
  let lastAge = -1;
  let moved = false;
  /** Durağan biçime topun çarpmasını ve ağa yaslananları ekler. */
  function pose(hit?: { run: Catch; age: number }, bodies: readonly Body[] = []) {
    const leans = bodies.flatMap((body) => {
      const way = lean(body);
      return way ? [{ body, way }] : [];
    });
    const live = hit && hit.age >= hit.run.impact && hit.age < SECONDS ? hit : undefined;
    if (!live && !leans.length) {
      if (moved) settle();
      return;
    }
    if (live && !leans.length && lastRun === live.run && lastAge === live.age) return;
    lastRun = leans.length ? undefined : live?.run;
    lastAge = live?.age ?? -1;
    const a = positions.array;
    for (let i = 0; i < rest.length; i += 3) {
      const q = knots[i / 3]!;
      if (live) live.run.push(q, live.age, shift, freedom[i / 3]!);
      else shift.set(0, 0, 0);
      for (const { body, way } of leans) {
        const beside = Math.hypot(q[0] - body.d, q[2] - body.z) / (body.r + 0.25);
        const above = body.roof
          ? smoothstep(q[1], 1.7, 2.1)
          : 1 - smoothstep(q[1], body.top - 0.3, body.top + 0.5);
        const k = Math.exp(-(beside ** 2)) * above * freedom[i / 3]!;
        shift.x += way[0] * k;
        shift.y += way[1] * k;
        shift.z += way[2] * k;
      }
      const n = i / 3;
      if (slack[n]! < 1) tension.array[n] = Math.min(0.6, 0.9 * shift.length());
      a[i] = q[0] + shift.x;
      a[i + 1] = Math.max(0, q[1] + shift.y);
      a[i + 2] = q[2] + shift.z;
    }
    positions.needsUpdate = tension.needsUpdate = true;
    geometry.computeVertexNormals();
    moved = true;
  }
  function settle() {
    positions.array.set(rest);
    tension.array.set(slack);
    positions.needsUpdate = tension.needsUpdate = true;
    geometry.computeVertexNormals();
    lastRun = undefined;
    moved = false;
  }
  return { mesh, shadow, pose };
}

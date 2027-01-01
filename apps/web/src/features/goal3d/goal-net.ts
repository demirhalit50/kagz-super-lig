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
  /** Şutun şiddeti, 0–1: sert vuruşta ağ daha derin gerilir ve top ağa tırmanır. */
  force?: number;
}
const STEP = 1 / 240;
const SECONDS = 5;
/** Kayıt başına: topun yeri, ağın itilmesi ve temasın yeri. */
const FIELDS = 9;
/** Dalganın ağda yayılma hızı (m/sn). */
const WAVE = 8.5;

/**
 * Topun ağla karşılaşması: ağ yumuşak bir yay gibi topu durdurur, top düşer, sekip yuvarlanarak
 * durur. Ağ, top bırakınca sönen salınımla yerine döner. Sabit adımla hesaplanır (belirlenimci).
 */
export function catchBall({ at, speed, force = 0 }: Entry) {
  const p = [...at],
    v = [...speed];
  const net = [0, 0, 0],
    swing = [0, 0, 0],
    pen = [0, 0, 0],
    touch = [...at];
  // Sert top arka ağa saplanınca eğimi boyunca yukarı sarar; bir kez, ilk temasta.
  let climb = force > 0 ? 5.2 * force * smoothstep(speed[0], 12, 26) : 0;
  // İlk temasın yeri sabit kalır. Ağın ikinci dalgası yuvarlanan topu takip etmez.
  let origin: Vec | undefined;
  let impact = 0,
    amplitude = 0;
  const count = SECONDS / STEP;
  const track = new Float32Array((count + 1) * FIELDS);
  for (let n = 0; n <= count; n++) {
    track.set([...p, ...net, ...touch], n * FIELDS);
    const side = Math.sign(p[2]!) || 1;
    pen[0] = p[0]! + BALL - backAt(p[1]!, p[2]!);
    pen[1] = p[1]! + BALL - roofAt(p[0]!, p[2]!);
    pen[2] = Math.abs(p[2]!) + BALL - sideAt(p[0]!, p[1]!);
    // İpin durağan yeri: top cebi derinleştirse de temas aynı ilmektedir.
    const rest = p.map((n, i) => n - Math.max(0, pen[i]!) * (i === 2 ? side : 1));
    const loose = looseness(rest[0]!, rest[1]!, rest[2]!);
    const stiff = 1 / Math.max(0.3, loose);
    // Direğe yakın ip sert golde de aynı gerginliktedir.
    const soft = 1 - 0.28 * force * loose * inner(rest[2]!);
    let held = false;
    for (let i = 0; i < 3; i++) {
      const way = i === 2 ? side : 1;
      // Direğe ve tabana yakın ip esnemez: top düştükçe cebin eğiminde içeri kayar.
      // Arkada gergi direğine varmadan durur.
      const spare = Math.max(pen[i]! - (1.9 * loose ** 2 + 0.02), i === 0 ? p[0]! - 3.45 : 0);
      if (spare > 0) {
        p[i] = p[i]! - way * spare;
        pen[i] = pen[i]! - spare;
        if (v[i]! * way > 0) v[i] = 0;
        // İp de topla birlikte durur: serbest kalıp topun ötesine savrulmaz.
        swing[i] = 0;
        net[i] = Math.sign(net[i]!) * Math.min(Math.abs(net[i]!), pen[i]! + 0.1);
      }
      const reach = pen[i]!;
      held ||= reach > 0;
      if (reach > 0 && reach >= net[i]! * way - 0.002) {
        const out = v[i]! * way;
        // Geri itiş zayıftır: ağ topu yakalar, sahaya geri fırlatmaz.
        const deep = i === 2 ? 0 : force * smoothstep(reach, 0.12, 0.4);
        const spring = 20 * reach + 480 * reach ** 3;
        const push =
          out > 0
            ? (i === 0 ? soft : 1) * (spring + 9 * out)
            : (0.22 - 0.16 * deep) * spring + (9 + 5 * deep) * out;
        v[i] = v[i]! - way * push * stiff * STEP;
        net[i] = reach * way;
        swing[i] = v[i]!;
      } else {
        // Serbest kalan ağ sönerek sallanır; sert golde daha uzun.
        swing[i] = swing[i]! - (52 * net[i]! + (2 - 0.8 * force) * swing[i]!) * STEP;
        net[i] = net[i]! + swing[i]! * STEP;
      }
    }
    if (climb && pen[0]! > 0.05) {
      v[1] = v[1]! + climb * loose * inner(p[2]!) * (1 - smoothstep(p[1]!, 1, 1.9));
      climb = 0;
    }
    if (held && !origin) {
      origin = [rest[0]!, rest[1]!, rest[2]!];
      impact = n * STEP;
      amplitude = Math.min(0.215, 0.037 + 0.006 * Math.hypot(...speed) + force * 0.048);
    }
    if (held) {
      for (let i = 0; i < 3; i++) {
        touch[i] = rest[i]!;
        // İplere sürtünen top ağ boyunca da yavaşlar.
        if (pen[i]! <= 0) v[i] = v[i]! * (1 - 3.2 * STEP);
      }
    }
    v[1] = v[1]! - 9.81 * STEP;
    for (let i = 0; i < 3; i++) p[i] = p[i]! + v[i]! * STEP;
    if (p[1]! <= BALL) {
      p[1] = BALL;
      const hard = v[1]! < -0.7;
      v[1] = hard ? -0.42 * v[1]! : 0;
      const pace = Math.hypot(v[0]!, v[2]!);
      const keep = hard ? 0.78 : Math.max(0, 1 - (2.4 * STEP) / Math.max(pace, 1e-4));
      v[0] = v[0]! * keep;
      v[2] = v[2]! * keep;
    }
    // Ağdan dönen top çizgiye varmadan durur.
    if (p[0]! < 0.55 && v[0]! < 0) v[0] = v[0]! * (1 - 14 * STEP);
  }
  /** `t` anındaki alanlar; iki adım arasında düz geçiş. */
  function field(t: number, i: number) {
    if (t <= 0) return i > 2 && i < 6 ? 0 : track[i]!;
    const n = Math.min(count - 0.001, t / STEP),
      k = Math.floor(n);
    return lerp(track[k * FIELDS + i]!, track[(k + 1) * FIELDS + i]!, n - k);
  }
  return {
    ball: (t: number): Vec => [field(t, 0), field(t, 1), field(t, 2)],
    /** Durağan yeri `q` olan ip noktasının itilmesi; uzak noktaya geç ve sönerek ulaşır. */
    push(q: Vec, t: number, out: THREE.Vector3) {
      const cd = field(t, 6),
        cy = field(t, 7),
        cz = field(t, 8);
      // Sert şutta cep dikey uzar: ağ dipten tavana kadar topa sarılır.
      const gap = Math.hypot(q[0] - cd, (q[1] - cy) * (1 - 0.6 * force * inner(cz)), q[2] - cz);
      const far = Math.max(0, gap - 0.36);
      // Bağlı ip yerinde kalır; topun hemen çevresi topla birlikte gider.
      const slack = looseness(q[0], q[1], q[2]);
      const share = Math.min(1, slack / Math.max(0.02, looseness(cd, cy, cz) * 0.8));
      const tied = Math.min(1, slack / 0.12) * lerp(1, share, smoothstep(gap, 0.25, 0.8));
      const reach = tied * (0.72 / (1 + (far / 0.5) ** 2) + 0.28 * Math.exp(-((far / 2.1) ** 2)));
      // Topun açtığı cep birlikte gerilir, ötesine dalga gecikerek yayılır.
      const then = t - Math.max(0, gap - 0.9) / WAVE;
      // Son saniyede salınım tamamen diner, ağ sıçramadan durağan hâline geçer.
      const fade = reach * (1 - smoothstep(t, SECONDS - 1.2, SECONDS - 0.2));
      // İçeri salınım kısadır: ağ, dibinde duran topun üstünden geçmez.
      const sway = (i: number, way: number) => {
        const pull = field(then, i);
        return pull * fade * (pull * way < 0 ? 0.3 : 1);
      };
      out.set(sway(3, 1), sway(4, 1), sway(5, Math.sign(cz) || 1));
      if (!origin || t <= impact || t > impact + 2.6 || gap < 0.23 || slack <= 0) return;
      const dz = q[2] - origin[2];
      const radius = Math.hypot(q[0] - origin[0], 1.12 * (q[1] - origin[1]), dz);
      const age = t - impact - radius / 11;
      if (age <= 0 || age >= 1.85) return;
      const pulse =
        amplitude *
        Math.sin(age * 17) *
        Math.exp(-age * 2.8 - radius * 0.49) *
        smoothstep(gap, 0.23, 0.65) *
        Math.min(1, slack * 3) *
        (1 - smoothstep(age, 1.3, 1.85)) *
        (1 - smoothstep(t, SECONDS - 1, SECONDS));
      out.x += pulse * smoothstep(q[0], 1.3, 1.9);
      out.y += pulse * smoothstep(q[1], 1.94, 2.35);
      out.z += pulse * Math.sign(q[2]) * smoothstep(Math.abs(q[2]), 3.24, 3.7);
      // Geriye çekilen arka ağ tavanı da kaldırıp indirir.
      out.y += 0.22 * force * out.x * smoothstep(q[1], cy + 0.35, 2.5);
      return out;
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
  const rope = 0.0042,
    soft = TILE_W / width;
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const x = ((i + 0.5) / width) * TILE_W,
        y = ((j + 0.5) / height) * TILE_H;
      const near = centers
        .map(([cx, cy]) => ({ cx, cy, d: (x - cx) ** 2 + (y - cy) ** 2 }))
        .sort((a, b) => a.d - b.d);
      // İki hücreye eşit uzaklık ip, üç hücreye eşit uzaklık düğümdür.
      const edge = (n: number) => {
        const a = near[0]!,
          b = near[n]!;
        return (b.d - a.d) / (2 * Math.hypot(b.cx - a.cx, b.cy - a.cy));
      };
      const line = edge(1),
        knot = Math.hypot(line, edge(2)) * 0.62;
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
  const wide = fine ? 44 : 24;
  const backPoint = (u: number, v: number): Vec => {
    const flat = (2 * u - 1) * POST_Z;
    const y = v * roofAt(HEAD_D, flat);
    const d = backAt(y, flat);
    return [d + fold(flat, v), y, (2 * u - 1) * sideAt(d, y)];
  };
  // Telefonda sıralar dibe doğru sıklaşır: düşen top seyrek ağın köşesinden taşmaz.
  const ease = fine ? 1 : 1.5;
  panel(wide, fine ? 14 : 9, backPoint, 2 * POST_Z, 2.5, ease);
  panel(
    wide,
    fine ? 9 : 4,
    (u, v) => {
      const z = (2 * u - 1) * sideAt(v * HEAD_D, BAR_Y);
      const d = v * (HEAD_D - 0.1 * middle(z));
      return [d, roofAt(v * HEAD_D, z) + 0.6 * fold(z, v), z];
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
  for (const s of [-1, 1]) panel(fine ? 12 : 6, fine ? 14 : 9, sidePoint(s), 2.2, 2.45, ease);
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
  const long = fine ? 36 : 16;
  cord(long, 0.013, (u) => backPoint(u, 1));
  for (const s of [-1, 1]) {
    cord(fine ? 12 : 6, 0.012, (u) => sidePoint(s)(u, 1));
    cord(fine ? 12 : 6, 0.012, (u) => backPoint((s + 1) / 2, u));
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
  geometry.boundingSphere!.radius += 1;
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
    ? (textures.plain ??= meshTexture(128, 4))
    : (textures.fine ??= meshTexture(288, 12));
  const { geometry, rest } = netGeometry(!low);
  const material = new THREE.MeshStandardMaterial({
    color: 0xf4f7f8,
    map,
    roughness: 0.9,
    // İnce ip her yönden ışık alır; yüzey ışığa ters dönünce kararmaz.
    emissive: 0x727c84,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
  });
  woven(material, 2.35);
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
  let moved = false;
  /** Durağan biçime topun çarpmasını ve ağa yaslananları ekler. */
  function pose(hit?: { run: Catch; age: number }, bodies: readonly Body[] = []) {
    const leans = bodies.flatMap((body) => {
      const way = lean(body);
      return way ? [{ body, way }] : [];
    });
    const live = hit && hit.age >= 0 && hit.age < SECONDS ? hit : undefined;
    if (!live && !leans.length) {
      if (moved) settle();
      return;
    }
    const a = positions.array;
    for (let i = 0; i < rest.length; i += 3) {
      const q: Vec = [rest[i]!, rest[i + 1]!, rest[i + 2]!];
      shift.set(0, 0, 0);
      if (live) live.run.push(q, live.age, shift);
      for (const { body, way } of leans) {
        const beside = Math.hypot(q[0] - body.d, q[2] - body.z) / (body.r + 0.25);
        const above = body.roof
          ? smoothstep(q[1], 1.7, 2.1)
          : 1 - smoothstep(q[1], body.top - 0.3, body.top + 0.5);
        const k = Math.exp(-(beside ** 2)) * above * looseness(q[0], q[1], q[2]);
        shift.x += way[0] * k;
        shift.y += way[1] * k;
        shift.z += way[2] * k;
      }
      const n = i / 3;
      if (slack[n]! < 1) tension.array[n] = Math.min(0.6, 0.9 * shift.length());
      a[i] = q[0] + shift.x;
      a[i + 1] = Math.max(0.02, q[1] + shift.y);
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
    moved = false;
  }
  return { mesh, shadow, pose };
}

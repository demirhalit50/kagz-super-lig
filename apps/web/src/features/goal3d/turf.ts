import * as THREE from "three";
import { daylight } from "./daylight";

/**
 * Çim (Burak, 2026-12-23: "çimler daha da gerçekçi olsun"). Dört parça aynı renk kuralından çalışır:
 * - `bladeTexels`: kodla üretilen, döşenebilir yaprak dokusu (parlaklık, yükseklik, kuruluk).
 * - `fieldTexels`: sahanın bütününü kaplayan harita (ton farkı, yıpranma, kuru yamalar).
 * - `tuftTexels`: karış boyu öbekler; yayın kamerasındaki kabartmayı ve yıpranmanın tanesini verir.
 * - `turfBlades`: yakın planda kameranın önünü dolduran gerçek yapraklar.
 * Uzakta yalnızca doku okunur. Rastgelelik sabit tohumdan gelir.
 */

const HALF_L = 52.5;
const HALF_W = 34;
/** Zeminin çizildiği yükseklik; oyuncunun tabanı 0'dadır, yapraklar aradan çıkar. */
export const TURF_LEVEL = -0.02;
/** Yaprak dokusunun bir karesi kaç metre. */
const BLADE_TILE = 1.5;
/** Öbek dokusunun bir karesi kaç metre, kaç teksel. */
const TUFT_TILE = 6;
const TUFT_PX = 512;
/** Yaprakları ezen en çok ayak sayısı. */
const FEET = 12;
/** Saha haritasının kapladığı alan (m) ve boyutu (teksel). */
const FIELD_L = 128;
const FIELD_W = 96;
const FIELD_PX = 512;
const FIELD_PY = 384;

function lehmer(seed: number) {
  let s = seed;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

const smooth = (a: number, b: number, v: number) => {
  const u = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/** Döşenebilir değer gürültüsü: `cells` ızgarası, `u` ve `v` 0–1 arasında döner. */
function noise(cellsX: number, cellsY: number, seed: number) {
  const random = lehmer(seed);
  const grid = Float32Array.from({ length: cellsX * cellsY }, random);
  return (u: number, v: number) => {
    const x = u * cellsX;
    const y = v * cellsY;
    const i = Math.floor(x);
    const j = Math.floor(y);
    const fx = smooth(0, 1, x - i);
    const fy = smooth(0, 1, y - j);
    const at = (a: number, b: number) =>
      grid[(((b % cellsY) + cellsY) % cellsY) * cellsX + (((a % cellsX) + cellsX) % cellsX)]!;
    const top = at(i, j) + (at(i + 1, j) - at(i, j)) * fx;
    const bottom = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * fx;
    return top + (bottom - top) * fy;
  };
}

/**
 * Üstten bakılan çim: binlerce kısa yaprak yükseklik sırasına göre birbirini örter. R parlaklık
 * (dipte karanlık, uçta aydınlık), G yükseklik, B kuru yaprak. `mean`: R'nin ortalaması; uzakta
 * mip seviyeleri ona iner, renk uzaklıkla değişmez.
 */
export function bladeTexels(size: number): { data: Uint8Array; mean: number } {
  const random = lehmer(4711);
  const clump = noise(9, 9, 17);
  const fine = noise(27, 27, 29);
  const n = size * size;
  const height = new Float32Array(n);
  const data = new Uint8Array(n * 4);
  const metre = size / BLADE_TILE;
  // Dip: yaprakların arasında kalan karanlık keçe.
  for (let i = 0; i < n; i++) {
    const w = 0.7 * clump((i % size) / size, Math.floor(i / size) / size) + 0.3 * random();
    data[i * 4] = 46 + 34 * w;
    data[i * 4 + 1] = 20 * w;
    data[i * 4 + 2] = 40;
    data[i * 4 + 3] = 255;
  }
  const blades = Math.round(17000 * BLADE_TILE * BLADE_TILE);
  for (let b = 0; b < blades; b++) {
    const u = random();
    const v = random();
    const tuft = 0.62 * clump(u, v) + 0.38 * fine(u, v);
    // Biçme silindiri yaprakları +v yönüne yatırır; dağılım geniş.
    const lean = (random() + random() + random() - 1.5) * 1.75;
    const long = (0.016 + 0.026 * random()) * (0.75 + 0.5 * tuft) * metre;
    const wide = Math.max(1, (0.0032 + 0.0026 * random()) * metre);
    const top = 0.3 + 0.36 * random() + 0.42 * tuft;
    const dry = random();
    const hue = dry > 0.955 ? 235 : 40 + 90 * dry;
    const tint = 0.8 + 0.34 * random() + (dry > 0.955 ? 0.16 : 0);
    const [dx, dy] = [Math.sin(lean), Math.cos(lean)];
    const steps = Math.ceil(long * 1.3);
    for (let s = 0; s <= steps; s++) {
      const k = s / steps;
      const h = top * (0.25 + 0.75 * k);
      const half = (wide * (1 - 0.75 * k * k)) / 2;
      for (let o = -half; o <= half; o += 0.8) {
        const x = Math.floor(u * size + dx * k * long + dy * o);
        const y = Math.floor(v * size + dy * k * long - dx * o);
        const i = (((y % size) + size) % size) * size + (((x % size) + size) % size);
        if (height[i]! > h) continue;
        height[i] = h;
        // Yaprağın bir yanı ışıkta, damarın öbür yanı biraz gölgede.
        const face = 1 + 0.13 * Math.sign(o);
        data[i * 4] = Math.min(255, (62 + 152 * h) * tint * face);
        data[i * 4 + 1] = Math.min(255, 255 * h);
        data[i * 4 + 2] = hue;
      }
    }
  }
  let sum = 0;
  for (let i = 0; i < n; i++) sum += data[i * 4]!;
  return { data, mean: sum / n / 255 };
}

/**
 * Çim öbekleri: 8–20 cm'lik kubbeler ve aralarındaki çukurlar. Yaprak dokusu yayın kamerasında
 * mip'e gömülüp düz halıya dönüyordu; bu ölçek 2–5 cm'lik pikselde de seçilir. R yükseklik
 * (ortalaması yarım: uzakta renk kaymaz), G ve B eğim (x, z), A krampon söküğü.
 */
export function tuftTexels(size = TUFT_PX): Uint8Array<ArrayBuffer> {
  const random = lehmer(90210);
  const n = size * size;
  const metre = size / TUFT_TILE;
  const wrap = (v: number) => ((v % size) + size) % size;
  const height = new Float32Array(n);
  const fine = noise(120, 120, 41);
  const small = noise(46, 46, 43);
  const broad = noise(9, 9, 47);
  for (let i = 0; i < n; i++) {
    const [u, v] = [(i % size) / size, Math.floor(i / size) / size];
    height[i] = 0.34 * fine(u, v) + 0.36 * small(u, v) + 0.42 * broad(u, v);
  }
  const domes = new Float32Array(n);
  for (let d = 0; d < 5200; d++) {
    const [cx, cy] = [random() * size, random() * size];
    const radius = (0.035 + 0.06 * random() * random()) * metre;
    const top = 0.35 + 0.65 * random();
    for (let y = Math.floor(cy - radius); y <= cy + radius; y++)
      for (let x = Math.floor(cx - radius); x <= cx + radius; x++) {
        const far = ((x - cx) ** 2 + (y - cy) ** 2) / (radius * radius);
        if (far >= 1) continue;
        const i = wrap(y) * size + wrap(x);
        domes[i] = Math.max(domes[i]!, top * (1 - far));
      }
  }
  let mean = 0;
  for (let i = 0; i < n; i++) mean += height[i]! += 0.62 * domes[i]!;
  mean /= n;
  let spread = 0;
  for (let i = 0; i < n; i++) spread += (height[i]! - mean) ** 2;
  spread = Math.sqrt(spread / n);
  // Krampon sökükleri: hilal biçimli, birkaç santimlik kopuklar.
  const scuff = new Float32Array(n);
  for (let d = 0; d < 46; d++) {
    const [cx, cy, turn] = [random() * size, random() * size, random() * Math.PI * 2];
    const long = (0.045 + 0.075 * random()) * metre;
    const wide = long * (0.3 + 0.25 * random());
    const reach = Math.ceil(long + 1);
    const [c, k] = [Math.cos(turn), Math.sin(turn)];
    for (let y = -reach; y <= reach; y++)
      for (let x = -reach; x <= reach; x++) {
        const a = (x * c + y * k) / long;
        const b = (y * c - x * k) / wide - 0.6 * a * a;
        const i = wrap(Math.floor(cy + y)) * size + wrap(Math.floor(cx + x));
        scuff[i] = Math.max(scuff[i]!, Math.min(1, 1.6 * (1 - a * a - b * b)));
      }
  }
  const data = new Uint8Array(n * 4);
  const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const at = (dx: number, dy: number) => height[wrap(y + dy) * size + wrap(x + dx)]!;
      const k = (y * size + x) * 4;
      data[k] = byte(127.5 + (44 * (at(0, 0) - mean)) / spread);
      data[k + 1] = byte(127.5 + (58 * (at(1, 0) - at(-1, 0))) / spread);
      data[k + 2] = byte(127.5 + (58 * (at(0, 1) - at(0, -1))) / spread);
      data[k + 3] = byte(255 * scuff[y * size + x]!);
    }
  return data;
}

/**
 * Bir noktanın yıpranması, 0–1 (metre, orta nokta 0,0): kale ağzı ve altıpas, penaltı noktası,
 * orta yuvarlak, yan hakemlerin koştuğu şerit, köşeler; ortada hafif bir koridor.
 */
export function turfWear(x: number, z: number): number {
  const gx = HALF_L - Math.abs(x);
  const az = Math.abs(z);
  const bell = (d: number, w: number) => Math.exp(-(d / w) * (d / w));
  const mouth = 0.66 * bell(gx - 1.4, 1.5) * bell(z, 3.2) + 0.34 * bell(gx - 4.6, 3) * bell(z, 6.5);
  // Kalecinin yan adımlarında aşınan iki itiş bölgesi. Sadece kale önünde hesapla.
  const plants = gx < 4 && az < 4 ? 0.31 * bell(gx - 0.8, 0.54) * bell(az - 1.2, 0.77) : 0;
  const spot = 0.62 * bell(Math.hypot(gx - 11, z), 0.7);
  const centre = 0.5 * bell(Math.hypot(x, z), 1.3) + 0.2 * bell(Math.hypot(x, z), 8);
  // Yan hakemler (assistants.ts): üst çizgide sağ yarı, altta sol yarı.
  const flank = x * z < 0 ? 0.6 : 0.16;
  const line = flank * bell(az - (HALF_W + 1.25), 0.42) * smooth(-1, 4, Math.abs(x));
  const corner = 0.4 * bell(Math.hypot(gx - 0.2, HALF_W - az), 1.2);
  const middle = 0.16 * bell(z, 15) * bell(x, 42);
  // Altıpas önü ve penaltı çevresindeki dönüşlerde krampon izleri.
  const arc =
    gx < 18 && az < 13 ? 0.24 * bell(Math.hypot(gx - 6, az * 0.72) - 5.6, 1.1) * bell(az, 8) : 0;
  const shuffle = gx < 8 ? 0.26 * bell(gx - 2.2 - 0.29 * Math.cos(z * 2), 0.5) * bell(az, 4.5) : 0;
  return Math.min(1, mouth + plants + spot + centre + line + corner + middle + arc + shuffle);
}

/** Saha haritası: R ton (koyu gür → açık), G yıpranma, B kuru yama. */
export function fieldTexels(): Uint8Array<ArrayBuffer> {
  const data = new Uint8Array(FIELD_PX * FIELD_PY * 4);
  const broad = noise(7, 5, 3);
  const mid = noise(23, 17, 5);
  const small = noise(71, 53, 7);
  const tiny = noise(190, 143, 11);
  const dryness = noise(11, 8, 13);
  for (let j = 0; j < FIELD_PY; j++)
    for (let i = 0; i < FIELD_PX; i++) {
      const u = (i + 0.5) / FIELD_PX;
      const v = (j + 0.5) / FIELD_PY;
      const x = (u - 0.5) * FIELD_L;
      const z = (v - 0.5) * FIELD_W;
      const [b, m, s, t] = [broad(u, v), mid(u, v), small(u, v), tiny(u, v)];
      const tone = 0.34 * b + 0.3 * m + 0.22 * s + 0.14 * t;
      // Yıpranma düz bir leke değil: öbek öbek dökülür.
      const wear = turfWear(x, z) * (0.35 + 0.75 * s + 0.6 * t);
      const dry = smooth(0.5, 0.95, 0.55 * dryness(u, v) + 0.25 * s + 0.2 * t + 0.1 * m);
      const k = (j * FIELD_PX + i) * 4;
      data[k] = 255 * smooth(0.2, 0.8, tone);
      data[k + 1] = 255 * Math.min(1, wear);
      data[k + 2] = 255 * dry;
      data[k + 3] = 255;
    }
  return data;
}

/** Saha çizgileri (105×68 m), tek kanal: 0 çim, 1 kireç. Çizgi 12 cm. */
function linesTexture(low: boolean, limit: number): THREE.CanvasTexture {
  const scale = Math.min(low ? 24 : 38, Math.floor(limit / (HALF_L * 2)));
  const c = document.createElement("canvas");
  c.width = HALF_L * 2 * scale;
  c.height = HALF_W * 2 * scale;
  const g = c.getContext("2d")!;
  g.fillStyle = "black";
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = g.strokeStyle = "white";
  g.lineWidth = 0.12 * scale;
  const m = (v: number) => v * scale;
  const dot = (x: number, r: number) => {
    g.beginPath();
    g.arc(x, m(HALF_W), m(r), 0, Math.PI * 2);
    g.fill();
  };
  const arc = (x: number, y: number, r: number, from = 0, to = Math.PI * 2) => {
    g.beginPath();
    g.arc(x, y, m(r), from, to);
    g.stroke();
  };
  g.strokeRect(m(0.1), m(0.1), c.width - m(0.2), c.height - m(0.2));
  g.beginPath();
  g.moveTo(m(HALF_L), 0);
  g.lineTo(m(HALF_L), c.height);
  g.stroke();
  arc(m(HALF_L), m(HALF_W), 9.15);
  dot(m(HALF_L), 0.13);
  for (const left of [true, false]) {
    const x = (d: number) => m(left ? d : HALF_L * 2 - d);
    g.strokeRect(Math.min(x(0), x(16.5)), m(HALF_W - 20.16), m(16.5), m(40.32));
    g.strokeRect(Math.min(x(0), x(5.5)), m(HALF_W - 9.16), m(5.5), m(18.32));
    const angle = Math.acos(5.5 / 9.15);
    const middle = left ? 0 : Math.PI;
    arc(x(11), m(HALF_W), 9.15, middle - angle, middle + angle);
    for (const y of [0, c.height]) arc(x(0), y, 1);
    dot(x(11), 0.2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.format = THREE.RedFormat;
  tex.anisotropy = low ? 4 : 12;
  return tex;
}

function dataTexture(data: Uint8Array<ArrayBuffer>, width: number, height: number, sharp: number) {
  const tex = new THREE.DataTexture(data, width, height);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = sharp;
  tex.needsUpdate = true;
  return tex;
}

/** Zeminin ve yaprakların ortak kuralı: biçme şeridi ve taban rengi (doğrusal renk). */
const RULES = /* glsl */ `
  uniform sampler2D uField;
  uniform sampler2D uMarks;
  // Şeritler ceza sahasına oturur: çizgiden 16,5 m'ye kadar 5,5 m'lik üç şerit, ortada 6 m'lik on
  // iki. Kenar bir karıştan dar: silindir çimi bir hatta öbür yana yatırır.
  float turfEdge(float u, float w, float soft){
    float f=fract(u);
    return (mod(floor(u),2.)*2.-1.)*smoothstep(0.,soft,min(f,1.-f)*w);
  }
  float turfLane(vec2 p, float soft){
    float d=${HALF_L.toFixed(1)}-abs(p.x);
    bool box=d<16.5;
    float u=box?d/5.5:3.+(d-16.5)/6.;
    return turfEdge(p.x>0.?18.-u:u, box?5.5:6., soft);
  }
  float turfCross(vec2 p, float soft){ return turfEdge(p.y/5.667+20., 5.667, soft); }
  vec4 turfField(vec2 p){ return texture2D(uField, p/vec2(${FIELD_L}.,${FIELD_W}.)+.5); }
  vec3 turfColour(vec2 p, vec4 field, float lane, float across, vec3 toCam){
    // Yaprak biçildiği yöne yatar: kameraya doğru yatan şerit koyu (yaprağın arası görünür), uzağa
    // yatan açık (yaprağın sırtı parlar). Desen iki yönlüdür; yayın kamerası boyuna şeridi, kale
    // arkası enine şeridi daha çok seçer.
    float graze=1.-.45*clamp(toCam.y,0.,1.);
    float mow=(lane*(.095+.245*toCam.z)+across*(.075+.17*toCam.x))*graze;
    vec3 c=mix(vec3(.044,.173,.046),vec3(.069,.218,.053),field.r);
    // Koyu şerit mavimsi yeşile, açık şerit sarıya döner.
    c*=vec3(1.+1.25*mow,1.+mow,1.+.5*mow);
    c=mix(c,vec3(.122,.186,.042),field.b*.24);
    // Yıpranan çim önce sararır ve seyrelir; toprağı zemin tane tane açar (groundColour).
    return mix(c,vec3(.150,.168,.062),smoothstep(.16,.85,field.g)*.52);
  }
`;

export interface Turf {
  maps: { field: Uint8Array; tuft: Uint8Array };
  ground: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  /**
   * Yakın plan yapraklarını kameraya ve baktığı yere (`focus`) göre yerleştirir; yaprak
   * seçilmeyecek kadar uzaksa gizler.
   */
  update(
    camera: THREE.PerspectiveCamera,
    pixelHeight: number,
    focus: THREE.Vector3,
    time: number,
  ): void;
  /** Yere basan ayak: çevresindeki yapraklar bu karede ezilir. `weight` 0–1. */
  press(x: number, z: number, weight: number): void;
  /** Yapraklar ayaktayken temas gölgeleri onların üstüne çıkar (m); yoksa 0. */
  readonly pile: number;
  dispose(): void;
}

export function createTurf(
  size: number,
  opts: { lowPower: boolean; maxTexture: number; blades: number },
): Turf {
  const { lowPower } = opts;
  const px = lowPower ? 512 : 1024;
  const { data, mean } = bladeTexels(px);
  const sharp = lowPower ? 4 : 8;
  const blade = dataTexture(data as Uint8Array<ArrayBuffer>, px, px, sharp);
  blade.wrapS = blade.wrapT = THREE.RepeatWrapping;
  const maps = { field: fieldTexels(), tuft: tuftTexels() };
  const field = dataTexture(maps.field, FIELD_PX, FIELD_PY, 4);
  const tuft = dataTexture(maps.tuft, TUFT_PX, TUFT_PX, sharp);
  tuft.wrapS = tuft.wrapT = THREE.RepeatWrapping;
  const marks = linesTexture(lowPower, opts.maxTexture);
  const uniforms = {
    uBlade: { value: blade },
    uTuft: { value: tuft },
    uField: { value: field },
    uMarks: { value: marks },
  };

  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.98 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms = Object.assign(shader.uniforms ?? {}, uniforms);
    shader.fragmentShader =
      `uniform sampler2D uBlade;\nuniform sampler2D uTuft;\n${lowPower ? "#define TURF_LOW\n" : ""}${RULES}` +
      shader.fragmentShader
        .replace("#include <map_fragment>", groundColour(mean))
        .replace("#include <roughnessmap_fragment>", GROUND_ROUGHNESS)
        .replace("#include <normal_fragment_maps>", GROUND_BUMP)
        .replace("#include <lights_physical_fragment>", WET_GLOSS)
        .replace("#include <lights_fragment_begin>", deepShadows())
        .replace("#include <lights_fragment_end>", SHADOW_DEPTH);
  };
  material.customProgramCacheKey = () => "turf" + Number(lowPower);
  daylight(material);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(size, size), material);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = TURF_LEVEL;
  ground.receiveShadow = true;

  let blades: ReturnType<typeof turfBlades> | undefined;
  const feet = Array.from({ length: FEET }, () => new THREE.Vector3());
  // Boş kalan temas yuvalarında eski izleri kısa süre tut. GPU döngüsü aynı boyda.
  const previous = feet.map(() => new THREE.Vector3());
  let lastTime = -Infinity;
  let pressed = 0;
  return {
    ground,
    maps,
    get pile() {
      return blades?.mesh.visible ? 0.014 : 0;
    },
    press(x, z, weight) {
      if (pressed < FEET) feet[pressed++]!.set(x, z, weight);
    },
    update(camera, pixelHeight, focus, time) {
      const elapsed = time - lastTime;
      lastTime = time;
      if (elapsed >= 0 && elapsed < 0.65) {
        const fade = Math.exp(-elapsed * 5);
        for (const mark of previous) {
          if (pressed === FEET) break;
          if (mark.z * fade < 0.06) continue;
          let covered = false;
          for (let i = 0; i < pressed; i++) {
            const f = feet[i]!;
            if ((f.x - mark.x) ** 2 + (f.y - mark.y) ** 2 < 0.009) {
              covered = true;
              break;
            }
          }
          if (!covered) feet[pressed++]!.set(mark.x, mark.y, mark.z * fade);
        }
      }
      for (let i = pressed; i < FEET; i++) feet[i]!.z = 0;
      for (let i = 0; i < FEET; i++) previous[i]!.copy(feet[i]!);
      pressed = 0;
      const near = nearGround(camera, pixelHeight);
      if (!near) {
        if (blades) blades.mesh.visible = false;
        return;
      }
      if (!blades) {
        blades = turfBlades(opts.blades, { ...uniforms, uFeet: { value: feet } }, material.color);
        ground.parent?.add(blades.mesh);
      }
      blades.place(near, focus, time);
    },
    dispose() {
      blade.dispose();
      field.dispose();
      tuft.dispose();
      marks.dispose();
    },
  };
}

/**
 * Havanın rengi: gündüz güneşi sıcak olduğu için çimin sarısı kısılır. Yağmurda çim biraz koyulaşır
 * ama griye dönmez, yeşili derinleşir.
 */
const WEATHER = "mix(vec3(.80,1.,1.22),vec3(1.),uNight)*mix(vec3(1.),vec3(.86,.94,.88),uWet)";

const groundColour = (mean: number) => /* glsl */ `
  vec3 turfAt=pitchPosition();
  vec2 p=turfAt.xz;
  vec3 toCam=normalize(cameraPosition-turfAt);
  float detail=length(fwidth(p));
  // Yakında yaprak dokusu, yayın uzaklığında öbek dokusu.
  float close=1.-smoothstep(.014,.075,detail);
  vec4 field=turfField(p);
  float outside=max(abs(p.x)-${HALF_L.toFixed(1)},abs(p.y)-${HALF_W.toFixed(1)});
  // Tekrar eden kareyi kırmak için ikinci okuma döndürülmüş ve büyük.
  vec4 tuft=texture2D(uTuft,p/${TUFT_TILE}.,.95);
  vec4 wide=texture2D(uTuft,mat2(.83,.56,-.56,.83)*p/19.7);
  float real=1.-smoothstep(5.7,5.9,outside);
  vec2 slope=((tuft.gb-.5)+.45*(wide.gb-.5)*mat2(.83,.56,-.56,.83))*real;
  // Şerit kenarı öbek öbek geçer, cetvelle çekilmiş gibi durmaz.
  vec2 wavy=p+.05*(field.rb-.5)+.10*(tuft.r-.5)+.07*(wide.rg-.5);
  float soft=.07+1.2*detail;
  float lane=turfLane(wavy,soft);
  vec4 leaf=texture2D(uBlade,p/${BLADE_TILE.toFixed(1)});
  float shade=leaf.r/${mean.toFixed(4)};
  vec3 grass=turfColour(p,field,lane,turfCross(wavy,soft),toCam);
  // Kabartma: öbeğin tepesi ışıkta, arası gölgede; kameraya dönük yüzü biraz koyu.
  float relief=(tuft.r-.5)*.62+(wide.r-.5)*.17-dot(slope,toCam.xz)*.36;
  grass*=1.+relief*mix(1.,.62,close);
  // Uzun çimen tepede sarıya, dipte koyu yeşile döner.
  grass*=1.+vec3(.16,.02,-.08)*(.9*tuft.r+.3*wide.r-.6);
  #ifndef TURF_LOW
    // Biçme makinesinin yan yana geçişleri: şeridin içinde yer yer seçilen ince hatlar.
    float pass=abs(fract(wavy.x/1.1)-.5)*1.1;
    grass*=1.-.085*(1.-smoothstep(.02,.07+detail,pass))*smoothstep(.4,.62,wide.r)*(.07/(.07+detail));
  #endif
  // Uzakta yaprak dokusu yalnızca titrer; dokuyu orada öbekler taşır.
  grass*=mix(1.,shade,.06+.94*close);
  grass=mix(grass,grass*vec3(1.75,1.2,1.05),smoothstep(.72,.95,leaf.b)*close*.7);
  // Alçak bakışta yaprak uçları ışığı yansıtır: uzaktaki çim biraz açılır.
  float graze=pow(1.-clamp(toCam.y,0.,1.),5.);
  grass+=vec3(.014,.020,.009)*graze;
  // Çiy: karşı çatıdaki projektörlerin yaprak uçlarındaki parıltısı. Eğimi ve yatışı izler, bu yüzden
  // düz bir süt tabakası değil, açık şeritte ve öbek tepelerinde dolaşan bir ışıktır.
  vec3 tilt=normalize(vec3(-slope.x*.9,1.,-slope.y*.9-lane*.05));
  vec3 bounce=reflect(-toCam,tilt);
  vec3 lampA=normalize(vec3(-44.,30.,-58.*sign(cameraPosition.z))-turfAt);
  vec3 lampB=normalize(vec3(44.,30.,-58.*sign(cameraPosition.z))-turfAt);
  float dew=pow(max(dot(bounce,lampA),0.),9.)+pow(max(dot(bounce,lampB),0.),9.);
  dew*=(.55+.9*tuft.r)*(.6+.8*field.r)*(1.+.35*lane);
  dew*=mix(.35,1.,uNight)*mix(1.,1.7,uWet);
  grass+=vec3(.016,.030,.012)*dew*mix(1.,.45+1.1*leaf.g*leaf.g*2.,close);
  // Yıpranma: çimin seyreldiği yerde öbeklerin arasından kumlu toprak görünür.
  float grain=.5*leaf.g+.5*leaf.r;
  float crumb=tuft.r;
  #ifndef TURF_LOW
    crumb=texture2D(uTuft,mat2(.39,-.92,.92,.39)*p/2.3).r;
  #endif
  float cover=.50+.92*(.38*tuft.r+.27*wide.r+.35*crumb)+.20*(grain-.45)*close;
  float bare=smoothstep(-.10-detail,.10+detail,field.g-cover);
  bare=max(bare,tuft.a*smoothstep(.05,.30,field.g+.12*(wide.r-.5))*.85);
  // Toprağın çevresinde ezilip samana dönmüş, seyrek çim halkası.
  float thin=smoothstep(-.30-detail,.12+detail,field.g-cover);
  grass=mix(grass,vec3(.150,.150,.066)*(.55+.9*crumb)*mix(1.,shade,close),thin*real*.42);
  vec3 soil=mix(vec3(.070,.068,.036),vec3(.170,.156,.090),clamp(.55*wide.r+.45*crumb+.9*(leaf.b-.35)*close,0.,1.));
  grass=mix(grass,soil*mix(1.,.62+.38*shade,close)*(1.+.5*relief),bare*real*.62);
  // Saha dışı bandı biraz koyu biçilmiş, 5,8 m'den sonra yapay çim.
  grass*=mix(1.,.84,smoothstep(-.1,.1,outside));
  vec3 artificial=vec3(.030,.076,.022)*(.75+.25*shade);
  grass=mix(artificial,grass,real);
  // Kireç yaprağın üstüne püskürtülür: kenarı öbek öbek saçılır, aralarda yeşil kalır.
  vec2 at=vec2(p.x/${(HALF_L * 2).toFixed(1)}+.5,.5-p.y/${(HALF_W * 2).toFixed(1)});
  at+=(tuft.gb-.5)*vec2(.00012,.00018);
  vec2 inside=step(vec2(0.),at)*step(at,vec2(1.));
  float paint=texture2D(uMarks,at).r*inside.x*inside.y;
  float ragged=mix(.5,.16,close);
  paint=smoothstep(.5-ragged,.5+ragged,paint+(leaf.g-.42)*.62*close+(tuft.r-.5)*.2);
  paint*=(.92-.14*field.r-.30*smoothstep(.4,.9,field.g))*(1.-.5*bare)*(.80+.36*tuft.r);
  paint*=mix(1.,smoothstep(.02,.30,leaf.g),close*.8);
  grass=mix(grass,vec3(.76,.80,.74)*mix(1.,.62+.38*shade,close),clamp(paint,0.,1.));
  // Projektörlerin kesiştiği merkezden taç çizgisine doğru yumuşak düşüş.
  vec2 span=p/vec2(52.5,34.);
  float falloff=smoothstep(.32,1.65,dot(span,span));
  grass*=1.+uNight*(.045-.16*falloff-.08*smoothstep(-1.,4.,outside));
  diffuseColor.rgb*=grass*${WEATHER};
`;

/**
 * Projektör gölgesi: çimde yaprakların arası da karanlıkta kaldığı için gölge düz bir zemindekinden
 * derindir. Işıkların gölge payı burada toplanır, yayılan ışığın tümünden bir pay daha alır. Yalnızca
 * çimde; oyuncunun üstündeki ışık değişmez.
 */
function deepShadows(): string {
  const chunk = THREE.ShaderChunk.lights_fragment_begin.replace(
    /directLight\.color \*= \( directLight\.visible && receiveShadow \) \? (getShadow\( directionalShadowMap[^;]*) : 1\.0;/,
    `{ float seen=(directLight.visible&&receiveShadow)?$1:1.;
       directLight.color*=seen; turfSeen*=mix(${SHADOW_FLOOR},1.,seen); }`,
  );
  return "float turfSeen=1.;\n" + chunk;
}
/** Gölgenin göbeğinde kalan ışık payı (ışığın kendisi ayrıca kesilir). */
const SHADOW_FLOOR = "mix(.86,.66,uNight)";
const SHADOW_DEPTH = /* glsl */ `
  #include <lights_fragment_end>
  reflectedLight.directDiffuse*=turfSeen;
  // Gölgede gökyüzünden gelen dolgu ışığı gündüz biraz daha soğuk.
  vec3 skyFill=mix(vec3(.91,.99,1.12),vec3(1.),uNight);
  reflectedLight.indirectDiffuse*=turfSeen*mix(skyFill,vec3(1.),turfSeen);
`;

/**
 * Islak çim: yaprak uçları suyla parlar, yer yer daha çok; kuruda gece çiyi hafif. Parlaklığın gücü
 * ayrıca kısılır (WET_GLOSS), yoksa projektörün yansıması sahayı süt gibi örtüyor.
 */
const GROUND_ROUGHNESS = /* glsl */ `
  #include <roughnessmap_fragment>
  roughnessFactor=mix(roughnessFactor-.10*uNight*leaf.g,.62-.14*field.r-.14*leaf.g*close,uWet*(1.-.6*paint));
`;

const WET_GLOSS = /* glsl */ `
  #include <lights_physical_fragment>
  material.specularColor*=mix(vec3(1.),vec3(.10,.15,.09)*(.7+.6*field.r),uWet);
  // Alçak bakışta Fresnel payı f0'dan bağımsız 1'e gider: asıl sütü o yapıyordu.
  material.specularF90*=mix(1.,.28,uWet);
`;

/** Yaprakların yüzeyi ışığı kırar: ekran türevinden ucuz kabartma, uzakta söner. */
const GROUND_BUMP = /* glsl */ `
  #include <normal_fragment_maps>
  #ifndef TURF_LOW
    normal=normalize(normal-(viewMatrix*vec4(slope.x,0.,slope.y,0.)).xyz*.30);
    if(close>.01){
      vec3 sx=dFdx(-vViewPosition), sy=dFdy(-vViewPosition);
      vec3 r1=cross(sy,normal), r2=cross(normal,sx);
      float det=dot(sx,r1);
      vec3 slope=sign(det)*(dFdx(leaf.g)*r1+dFdy(leaf.g)*r2);
      normal=normalize(abs(det)*normal-slope*.0045*close);
    }
  #endif
`;

export interface NearGround {
  /** Kameranın yerdeki izi ve yatay bakış yönü. */
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  /** Kadrajın altında görünen en yakın yer (m). */
  from: number;
  /** Bir metre uzaktaki bir pikselin boyu (m). */
  pixel: number;
  /** 0–1: yaprak ekranda ne kadar seçiliyor. */
  grow: number;
}

const direction = new THREE.Vector3();

/** Kadrajın dibindeki çimde yaprak seçilecek kadar yakın mıyız? Değilse `null`. */
export function nearGround(
  camera: THREE.PerspectiveCamera,
  pixelHeight: number,
): NearGround | null {
  camera.getWorldDirection(direction);
  const half = THREE.MathUtils.degToRad(camera.getEffectiveFOV() / 2);
  const down = Math.asin(THREE.MathUtils.clamp(-direction.y, -1, 1)) + half;
  const y = camera.position.y - TURF_LEVEL;
  if (down < 0.03 || y <= 0) return null;
  const from = down >= Math.PI / 2 ? 0 : y / Math.tan(down);
  const pixel = (2 * Math.tan(half)) / Math.max(1, pixelHeight);
  // Üç santimlik yaprak kaç piksel?
  const grow = THREE.MathUtils.smoothstep(0.03 / (pixel * Math.hypot(from, y)), 2.6, 5.2);
  if (grow <= 0) return null;
  const flat = Math.hypot(direction.x, direction.z) || 1;
  return {
    x: camera.position.x,
    z: camera.position.z,
    dirX: direction.x / flat,
    dirZ: direction.z / flat,
    from,
    pixel,
    grow,
  };
}

/**
 * Yaprak kümelerinin ızgara boyu (m) ve payı. İlki kameranın baktığı oyuncunun ayaklarının
 * çevresinde sık (krampon ve top çime gömülür), öbürleri kameranın önünde ve gitgide seyrek.
 */
const LATTICE = [
  { period: 5, share: 0.5 },
  { period: 9, share: 0.32 },
  { period: 20, share: 0.18 },
] as const;
/** Bakılan nokta bundan uzaktaysa (m) sık küme de kameranın önüne gelir. */
const FOCUS_REACH = 14;

/**
 * Gerçek yapraklar: kökleri dünya ızgarasına sabit (kamera kayınca yerinde kalır), her kümenin
 * kenarında her yaprak kendi sırasında kısalıp zemine karışır; sınır görünmez. Rengi köşe
 * gölgelendiricisinde zeminle aynı kuraldan gelir, çizgiye denk gelen yaprak kireçlidir.
 */
export function turfBlades(
  count: number,
  shared: Record<string, THREE.IUniform>,
  tint = new THREE.Color(0xffffff),
) {
  const random = lehmer(2026);
  const position = new Float32Array(count * 9);
  const traits = new Uint8Array(count * 12);
  let group = 0;
  let until = LATTICE[0].share * count;
  for (let i = 0; i < count; i++) {
    if (i >= until && group < LATTICE.length - 1) until += LATTICE[++group]!.share * count;
    const x = random() - 0.5;
    const z = random() - 0.5;
    const trait = [random() * 255, random() * 255, random() * 255, random() * 255];
    for (let corner = 0; corner < 3; corner++) {
      position.set([x, group * 4 + corner, z], i * 9 + corner * 3);
      traits.set(trait, i * 12 + corner * 4);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute("traits", new THREE.BufferAttribute(traits, 4, true));
  const uniforms = {
    ...shared,
    uCentre: { value: LATTICE.map(() => new THREE.Vector2()) },
    uPixel: { value: 0.001 },
    uGrow: { value: 1 },
    uTime: { value: 0 },
  };
  const material = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.92 });
  // Hava ön ayarı zeminin rengini değiştirir; yapraklar aynı renk nesnesini paylaşır.
  material.color = tint;
  material.onBeforeCompile = (shader) => {
    shader.uniforms = Object.assign(shader.uniforms ?? {}, uniforms);
    shader.vertexShader =
      `attribute vec4 traits;
       uniform vec2 uCentre[${LATTICE.length}];
       uniform float uPixel;
       uniform float uGrow;
       uniform float uTime;
       uniform vec3 uFeet[${FEET}];
       varying vec3 vTurf;
       varying vec3 vLeaf;
       ${RULES}` +
      shader.vertexShader
        .replace("#include <beginnormal_vertex>", "vec3 objectNormal=vec3(0.,1.,0.);")
        .replace("#include <begin_vertex>", BLADE_VERTEX);
    shader.fragmentShader =
      "varying vec3 vTurf;\nvarying vec3 vLeaf;\n" +
      shader.fragmentShader
        .replace("#include <color_fragment>", `diffuseColor.rgb*=vTurf*${WEATHER};`)
        .replace(
          "#include <roughnessmap_fragment>",
          "#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.8,uWet);",
        )
        .replace("#include <lights_fragment_begin>", deepShadows())
        .replace("#include <lights_fragment_end>", SHADOW_DEPTH)
        // Işık çoğunlukla zeminin yönüne göre (zeminle aynı parlaklık), biraz da yaprağın yüzüne.
        .replace(
          "#include <normal_fragment_begin>",
          "#include <normal_fragment_begin>\nnormal=normalize((viewMatrix*vec4(vLeaf,0.)).xyz);",
        );
  };
  daylight(material);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "TurfBlades";
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return {
    mesh,
    place(near: NearGround, focus: THREE.Vector3, time: number) {
      mesh.visible = true;
      uniforms.uTime.value = time;
      LATTICE.forEach(({ period }, i) => {
        const centre = uniforms.uCentre.value[i]!;
        const reach = near.from + period * 0.36;
        centre.set(near.x + near.dirX * reach, near.z + near.dirZ * reach);
        if (i === 0 && Math.hypot(focus.x - near.x, focus.z - near.z) < near.from + FOCUS_REACH)
          centre.set(focus.x, focus.z);
      });
      uniforms.uPixel.value = near.pixel;
      uniforms.uGrow.value = near.grow;
    },
  };
}

const BLADE_VERTEX = /* glsl */ `
  float cluster=floor(position.y/4.);
  float corner=position.y-4.*cluster;
  float period=cluster<.5?${LATTICE[0].period}.:cluster<1.5?${LATTICE[1].period}.:${LATTICE[2].period}.;
  vec2 centre=cluster<.5?uCentre[0]:cluster<1.5?uCentre[1]:uCentre[2];
  vec2 root=centre+mod(position.xz*period-centre+.5*period,period)-.5*period;
  float rim=length(root-centre)/(.5*period);
  float keep=1.-smoothstep(.40+.45*traits.w,.55+.45*traits.w,rim);
  vec4 field=turfField(root);
  float outside=max(abs(root.x)-${HALF_L.toFixed(1)},abs(root.y)-${HALF_W.toFixed(1)});
  float lane=turfLane(root,.22);
  vec3 toCam=cameraPosition-vec3(root.x,0.,root.y);
  float away=length(toCam);
  toCam/=away;
  float bare=smoothstep(.35,.95,field.g);
  float grown=keep*uGrow*(1.-.75*bare)*(1.-smoothstep(5.2,5.6,outside));
  float tall=(.036+.030*traits.x)*(.85+.4*field.r)*grown;
  // Yaprak hiçbir uzaklıkta bir pikselden ince çizilmez: kamera kayarken titremesin.
  float broad=max(.0032+.0026*traits.y,.62*uPixel*away);
  float turn=(traits.z-.5)*2.2;
  vec2 view=normalize(toCam.xz+vec2(1e-4));
  vec2 side=vec2(-view.y,view.x)*cos(turn)+view*sin(turn);
  // Biçildiği yöne yatar, rastgele de dağılır.
  vec2 lean=vec2(sin(traits.w*40.),cos(traits.y*37.))*.55+vec2(0.,-lane*.35);
  // Rüzgâr dalga dalga geçer (tam maç üç kat hızlı akar; dalga yavaş tutulur).
  float gust=sin(dot(root,vec2(1.1,.6))-uTime*1.3+traits.w*1.8);
  lean+=vec2(.20,.08)*gust;
  // Basan ayak yaprağı yatırır ve dışa iter.
  for(int i=0;i<${FEET};i++){
    vec2 off=root-uFeet[i].xy;
    float push=uFeet[i].z*(1.-smoothstep(.045,.169,length(off)));
    lean+=normalize(off+vec2(1e-4))*push*1.55;
    tall*=1.-.64*push;
  }
  vLeaf=normalize(vec3(side.y*(traits.x-.5)*1.1+lean.x*.25,1.,-side.x*(traits.x-.5)*1.1+lean.y*.25));
  vec3 transformed=vec3(root.x,${TURF_LEVEL.toFixed(2)},root.y);
  if(corner>1.5) transformed+=vec3(lean.x*tall,tall,lean.y*tall);
  else transformed.xz+=side*broad*(corner*2.-1.)*step(.001,grown);
  vec3 colour=turfColour(root,field,lane,turfCross(root,.22),toCam);
  colour=mix(colour,colour*vec3(1.9,1.25,1.1),step(.955,traits.z));
  colour*=mix(1.,.84,smoothstep(-.1,.1,outside));
  vec2 at=vec2(root.x/${(HALF_L * 2).toFixed(1)}+.5,.5-root.y/${(HALF_W * 2).toFixed(1)});
  float paint=step(.5,textureLod(uMarks,at,0.).r)*step(outside,0.)*step(.12,traits.x);
  colour=mix(colour,vec3(.70,.74,.68),paint*.9);
  float tip=step(1.5,corner);
  // Dip gölgede, uç ışıkta; uzaklaştıkça zeminin düz rengine iner.
  float strong=grown*(1.-.6*smoothstep(10.,26.,away));
  // Uç incedir, karşı projektörün ışığı içinden sarı-yeşil geçer.
  vec3 glow=mix(vec3(1.),vec3(1.38,1.12,.72),tip*(.35+.65*traits.y)*(1.-paint));
  vTurf=colour*mix(vec3(1.),mix(vec3(.40,.46,.42),(1.30+.62*traits.y)*glow,tip),strong);
`;

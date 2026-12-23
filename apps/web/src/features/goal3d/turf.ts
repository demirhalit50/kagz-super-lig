import * as THREE from "three";
import { daylight } from "./daylight";

/**
 * Çim (Burak, 2026-12-23: "çimler daha da gerçekçi olsun"). Üç parça aynı renk kuralından çalışır:
 * - `bladeTexels`: kodla üretilen, döşenebilir yaprak dokusu (parlaklık, yükseklik, kuruluk).
 * - `fieldTexels`: sahanın bütününü kaplayan harita (ton farkı, yıpranma, kuru yamalar).
 * - `turfBlades`: yakın planda kameranın önünü dolduran gerçek yapraklar.
 * Uzakta yalnızca doku okunur. Rastgelelik sabit tohumdan gelir.
 */

const HALF_L = 52.5;
const HALF_W = 34;
/** Zeminin çizildiği yükseklik; oyuncunun tabanı 0'dadır, yapraklar aradan çıkar. */
export const TURF_LEVEL = -0.02;
/** Yaprak dokusunun bir karesi kaç metre. */
const BLADE_TILE = 1.5;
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
 * Bir noktanın yıpranması, 0–1 (metre, orta nokta 0,0): kale ağzı ve altıpas, penaltı noktası,
 * orta yuvarlak, yan hakemlerin koştuğu şerit, köşeler; ortada hafif bir koridor.
 */
export function turfWear(x: number, z: number): number {
  const gx = HALF_L - Math.abs(x);
  const az = Math.abs(z);
  const bell = (d: number, w: number) => Math.exp(-(d / w) * (d / w));
  const mouth = 0.95 * bell(gx - 1.6, 1.9) * bell(z, 3.9) + 0.42 * bell(gx - 4.6, 3) * bell(z, 6.5);
  const spot = 0.62 * bell(Math.hypot(gx - 11, z), 0.7);
  const centre = 0.5 * bell(Math.hypot(x, z), 1.3) + 0.2 * bell(Math.hypot(x, z), 8);
  // Yan hakemler (assistants.ts): üst çizgide sağ yarı, altta sol yarı.
  const flank = x * z < 0 ? 0.6 : 0.16;
  const line = flank * bell(az - (HALF_W + 1.25), 0.42) * smooth(-1, 4, Math.abs(x));
  const corner = 0.4 * bell(Math.hypot(gx - 0.2, HALF_W - az), 1.2);
  const middle = 0.16 * bell(z, 15) * bell(x, 42);
  return Math.min(1, mouth + spot + centre + line + corner + middle);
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
  tex.anisotropy = low ? 4 : 8;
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
  // iki. Kenar yumuşak ve biraz dalgalı (biçme makinesinin izi), blok gibi kesilmez.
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
    // Yaprak biçildiği yöne yatar: kameraya doğru yatan şerit koyu, uzağa yatan parlak görünür.
    // Şerit sahayı enine keser; en çok yayın kamerasından seçilir, kale arkasından enine izler.
    float graze=1.-.45*clamp(toCam.y,0.,1.);
    float mow=lane*(.09+.17*toCam.z)*graze+across*(.022+.09*toCam.x)*graze;
    vec3 c=mix(vec3(.049,.160,.031),vec3(.068,.196,.035),field.r);
    c*=1.+mow;
    c.r*=1.+.18*mow;
    c=mix(c,vec3(.112,.196,.046),field.b*.34);
    // Yıpranma: önce sararan ve seyrelen çim, sonra toprak.
    c=mix(c,vec3(.122,.150,.052),smoothstep(.10,.60,field.g)*.7);
    c=mix(c,vec3(.116,.106,.052),smoothstep(.5,1.05,field.g)*.6);
    return c;
  }
`;

export interface Turf {
  ground: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  /**
   * Yakın plan yapraklarını kameraya ve baktığı yere (`focus`) göre yerleştirir; yaprak
   * seçilmeyecek kadar uzaksa gizler.
   */
  update(camera: THREE.PerspectiveCamera, pixelHeight: number, focus: THREE.Vector3): void;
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
  const field = dataTexture(fieldTexels(), FIELD_PX, FIELD_PY, 4);
  const marks = linesTexture(lowPower, opts.maxTexture);
  const uniforms = {
    uBlade: { value: blade },
    uField: { value: field },
    uMarks: { value: marks },
  };

  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.98 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms = Object.assign(shader.uniforms ?? {}, uniforms);
    shader.fragmentShader =
      `uniform sampler2D uBlade;\n${lowPower ? "#define TURF_LOW\n" : ""}${RULES}` +
      shader.fragmentShader
        .replace("#include <map_fragment>", groundColour(mean))
        .replace("#include <roughnessmap_fragment>", GROUND_ROUGHNESS)
        .replace("#include <normal_fragment_maps>", GROUND_BUMP)
        .replace("#include <lights_physical_fragment>", WET_GLOSS);
  };
  material.customProgramCacheKey = () => "turf" + Number(lowPower);
  daylight(material);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(size, size), material);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = TURF_LEVEL;
  ground.receiveShadow = true;

  let blades: ReturnType<typeof turfBlades> | undefined;
  return {
    ground,
    get pile() {
      return blades?.mesh.visible ? 0.014 : 0;
    },
    update(camera, pixelHeight, focus) {
      const near = nearGround(camera, pixelHeight);
      if (!near) {
        if (blades) blades.mesh.visible = false;
        return;
      }
      if (!blades) {
        blades = turfBlades(opts.blades, uniforms, material.color);
        ground.parent?.add(blades.mesh);
      }
      blades.place(near, focus);
    },
    dispose() {
      blade.dispose();
      field.dispose();
      marks.dispose();
    },
  };
}

/**
 * Havanın rengi: gündüz güneşi sıcak olduğu için çimin sarısı kısılır. Yağmurda çim biraz koyulaşır
 * ama griye dönmez, yeşili derinleşir.
 */
const WEATHER = "mix(vec3(.80,1.,1.22),vec3(1.),uNight)*mix(vec3(1.),vec3(.82,.95,.76),uWet)";

const groundColour = (mean: number) => /* glsl */ `
  vec3 turfAt=pitchPosition();
  vec2 p=turfAt.xz;
  vec3 toCam=normalize(cameraPosition-turfAt);
  float detail=length(fwidth(p));
  // Yakında yaprak dokusu, orta uzaklıkta aynı dokunun büyütülmüş hali (karış boyu öbekler).
  float close=1.-smoothstep(.014,.075,detail);
  vec4 field=turfField(p);
  float outside=max(abs(p.x)-${HALF_L.toFixed(1)},abs(p.y)-${HALF_W.toFixed(1)});
  float soft=.22+detail;
  vec2 wavy=p+.09*(field.rb-.5);
  float lane=turfLane(wavy,soft);
  vec4 leaf=texture2D(uBlade,p/${BLADE_TILE.toFixed(1)});
  float shade=leaf.r/${mean.toFixed(4)};
  vec3 grass=turfColour(p,field,lane,turfCross(wavy,soft),toCam);
  #ifndef TURF_LOW
    // Tekrar eden kareyi kırmak için ikinci okuma döndürülmüş ve büyük.
    float patchy=texture2D(uBlade,mat2(.83,.56,-.56,.83)*p/8.7,.6).r/${mean.toFixed(4)}-1.;
    grass*=1.+patchy*mix(.34,.22,close);
    // Silindirin sürüş yönünde bıraktığı ince uzun izler.
    float roller=texture2D(uBlade,vec2(p.x/4.3,p.y/61.)).r/${mean.toFixed(4)}-1.;
    grass*=1.+roller*.24*(1.-smoothstep(4.,5.5,outside));
  #endif
  grass*=mix(1.,shade,.40+.60*close);
  grass=mix(grass,grass*vec3(1.75,1.2,1.05),smoothstep(.72,.95,leaf.b)*close*.7);
  // Alçak bakışta yaprak uçları ışığı yansıtır: uzaktaki çim biraz açılır.
  float graze=pow(1.-clamp(toCam.y,0.,1.),5.);
  grass+=vec3(.012,.020,.010)*graze;
  // Saha dışı bandı biraz koyu biçilmiş, 5,8 m'den sonra yapay çim.
  grass*=mix(1.,.84,smoothstep(-.1,.1,outside));
  vec3 artificial=vec3(.023,.080,.022)*(.75+.25*shade);
  grass=mix(grass,artificial,smoothstep(5.7,5.9,outside));
  // Kireç yaprakların üstünde durur: kenarı yaprak boyunca tırtıklı, dipte yeşil kalır.
  vec2 at=vec2(p.x/${(HALF_L * 2).toFixed(1)}+.5,.5-p.y/${(HALF_W * 2).toFixed(1)});
  vec2 inside=step(vec2(0.),at)*step(at,vec2(1.));
  float paint=texture2D(uMarks,at).r*inside.x*inside.y;
  float ragged=mix(.5,.16,close);
  paint=smoothstep(.5-ragged,.5+ragged,paint+(leaf.g-.42)*.62*close);
  paint*=(.93-.10*field.r-.22*smoothstep(.4,.9,field.g))*mix(1.,smoothstep(.02,.30,leaf.g),close*.8);
  grass=mix(grass,vec3(.72,.76,.70)*mix(1.,.62+.38*shade,close),paint);
  diffuseColor.rgb*=grass*${WEATHER};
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
       varying vec3 vTurf;
       ${RULES}` +
      shader.vertexShader
        .replace("#include <beginnormal_vertex>", "vec3 objectNormal=vec3(0.,1.,0.);")
        .replace("#include <begin_vertex>", BLADE_VERTEX);
    shader.fragmentShader =
      "varying vec3 vTurf;\n" +
      shader.fragmentShader
        .replace("#include <color_fragment>", `diffuseColor.rgb*=vTurf*${WEATHER};`)
        .replace(
          "#include <roughnessmap_fragment>",
          "#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.8,uWet);",
        )
        // Işık yaprağın yüzüne değil zeminin yönüne göre: zeminle aynı parlaklık.
        .replace(
          "#include <normal_fragment_begin>",
          "#include <normal_fragment_begin>\nnormal=normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz);",
        );
  };
  daylight(material);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "TurfBlades";
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return {
    mesh,
    place(near: NearGround, focus: THREE.Vector3) {
      mesh.visible = true;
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
  float tall=(.032+.024*traits.x)*(.85+.4*field.r)*grown;
  // Yaprak hiçbir uzaklıkta bir pikselden ince çizilmez: kamera kayarken titremesin.
  float broad=max(.0032+.0026*traits.y,.62*uPixel*away);
  float turn=(traits.z-.5)*2.2;
  vec2 view=normalize(toCam.xz+vec2(1e-4));
  vec2 side=vec2(-view.y,view.x)*cos(turn)+view*sin(turn);
  // Biçildiği yöne yatar, rastgele de dağılır.
  vec2 lean=vec2(sin(traits.w*40.),cos(traits.y*37.))*.55+vec2(0.,-lane*.35);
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
  float strong=grown*(1.-.6*smoothstep(6.,20.,away));
  vTurf=colour*mix(1.,mix(.5,1.35+.5*traits.y,tip),strong);
`;

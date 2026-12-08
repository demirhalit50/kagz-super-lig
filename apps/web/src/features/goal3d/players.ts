import type { KitCollar, KitPattern, Side } from "@kagz/shared";
import * as THREE from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { KNOCKDOWN, KNOCKDOWN_SECONDS, type ActionKind, type ClipAction } from "./clip";

/**
 * 3D tekrarın oyuncuları. Model varsa forma renginde iskeletli oyuncu ve animasyonlar; yoksa
 * kapsül. Hareketler maç saatine bağlıdır: ağır çekimde yavaşlar, durunca durur, aynı an hep
 * aynı görünür.
 */

export interface Kit {
  primary: string;
  secondary: string;
  pattern?: KitPattern;
  /** Kol rengi; yoksa zemin (GAME_DESIGN › Forma tasarımı). */
  sleeve?: string;
  collar?: KitCollar;
  /** Yaka rengi; yoksa desen rengi. */
  collarColor?: string;
  /** Sırt numarasının rengi; yoksa numara çizilmez. */
  numberColor?: string;
}

export interface PlayerRig {
  group: THREE.Group;
  /** Konum ve maç saati değişince çağrılır; `dt` maç saniyesi (0: durdu, `snap`: atladı). */
  update(x: number, z: number, t: number, dt: number, ball: THREE.Vector3, snap: boolean): void;
}

/** Kalecinin forması: iki takımın ana renginden en uzak aday (kaleciler de birbirinden ayrı). */
const KEEPER_COLORS = ["#22c55e", "#facc15", "#a855f7", "#111827", "#06b6d4", "#f472b6"];
export function keeperKits(home: Kit, away: Kit): Record<Side, Kit> {
  const dist = (a: string, b: string) => {
    const x = new THREE.Color(a);
    const y = new THREE.Color(b);
    return Math.hypot(x.r - y.r, x.g - y.g, x.b - y.b);
  };
  const pick = (avoid: string[]) =>
    KEEPER_COLORS.filter((c) => !avoid.includes(c)).reduce((best, c) => {
      const d = (k: string) => Math.min(...avoid.map((a) => dist(k, a)));
      return d(c) > d(best) ? c : best;
    });
  const h = pick([home.primary, away.primary]);
  const a = pick([home.primary, away.primary, h]);
  return {
    home: { primary: h, secondary: "#111827" },
    away: { primary: a, secondary: "#111827" },
  };
}

const PATTERN_ID: Record<KitPattern, number> = {
  plain: 0,
  verticalStripes: 1,
  horizontalStripes: 2,
  halves: 3,
  sash: 4,
  chestBand: 5,
};

const COLLAR_ID: Record<KitCollar, number> = { round: 0, v: 1, polo: 2 };

/**
 * Forma gölgelendiricide: bağlanma pozundaki (metre; y yukarı, +z göğüs) yere göre zemin, desen,
 * kol, yaka ve sırt numarası. Gövde yarı genişliği ~0.18 m, kollar |x| > 0.2, yaka y > 1.47.
 */
const KIT_GLSL = /* glsl */ `
uniform vec3 uPrimary;
uniform vec3 uSecondary;
uniform vec3 uSleeve;
uniform vec3 uCollarColor;
uniform vec3 uNumberColor;
uniform int uPattern;
uniform int uCollar;
uniform int uNumber;
varying vec3 vKitPos;
const int SEGMENTS[10] = int[10](63, 6, 91, 79, 102, 109, 125, 7, 127, 111);
float digitMask(vec2 q, int d) {
  if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) return 0.0;
  int m = SEGMENTS[d];
  float t = 0.2;
  float hit = 0.0;
  if ((m & 1) != 0 && q.y > 1.0 - t) hit = 1.0;
  if ((m & 2) != 0 && q.x > 1.0 - t && q.y > 0.5) hit = 1.0;
  if ((m & 4) != 0 && q.x > 1.0 - t && q.y < 0.5) hit = 1.0;
  if ((m & 8) != 0 && q.y < t) hit = 1.0;
  if ((m & 16) != 0 && q.x < t && q.y < 0.5) hit = 1.0;
  if ((m & 32) != 0 && q.x < t && q.y > 0.5) hit = 1.0;
  if ((m & 64) != 0 && abs(q.y - 0.5) < t * 0.5) hit = 1.0;
  return hit;
}
float numberMask(vec3 p) {
  if (uNumber < 0 || p.z > -0.05 || abs(p.x) > 0.17) return 0.0;
  // Arkadan bakan için sağ, -x yönüdür.
  float u = -p.x;
  float v = (p.y - 1.1) / 0.17;
  float w = 0.075;
  float gap = 0.02;
  if (uNumber < 10) return digitMask(vec2((u + w * 0.5) / w, v), uNumber);
  float left = -(w + gap * 0.5);
  return max(
    digitMask(vec2((u - left) / w, v), uNumber / 10),
    digitMask(vec2((u - gap * 0.5) / w, v), uNumber - (uNumber / 10) * 10)
  );
}
float collarMask(vec3 p) {
  if (abs(p.x) > 0.15) return 0.0;
  if (uCollar == 1 && p.z > 0.0) {
    return step(abs(p.y - (1.38 + abs(p.x) * 1.2)), 0.02) * step(abs(p.x), 0.12);
  }
  if (uCollar == 2) {
    float placket = step(abs(p.x), 0.012) * step(1.34, p.y) * step(0.0, p.z);
    return max(step(1.44, p.y), placket);
  }
  return step(1.47, p.y);
}
vec3 kitColor(vec3 p) {
  if (abs(p.x) > 0.2) return uSleeve;
  float s = 0.0;
  if (uPattern == 1) s = step(0.5, fract(p.x / 0.14 + 0.25));
  else if (uPattern == 2) s = step(0.5, fract(p.y / 0.14));
  else if (uPattern == 3) s = step(0.0, p.x);
  else if (uPattern == 4) s = step(abs(p.x + (p.y - 1.24) * 0.9), 0.06);
  else if (uPattern == 5) s = step(abs(p.y - 1.3), 0.055);
  vec3 c = mix(uPrimary, uSecondary, s);
  c = mix(c, uCollarColor, collarMask(p));
  return mix(c, uNumberColor, numberMask(p));
}
`;

function shirtMaterial(
  base: THREE.MeshStandardMaterial,
  kit: Kit,
  bind: THREE.Matrix4,
  shirtNumber: number | undefined,
) {
  const m = base.clone();
  m.color.set(0xffffff);
  const showNumber =
    kit.numberColor !== undefined &&
    shirtNumber !== undefined &&
    shirtNumber >= 0 &&
    shirtNumber < 100;
  const uniforms = {
    uPrimary: { value: new THREE.Color(kit.primary) },
    uSecondary: { value: new THREE.Color(kit.secondary) },
    uSleeve: { value: new THREE.Color(kit.sleeve ?? kit.primary) },
    uCollarColor: { value: new THREE.Color(kit.collarColor ?? kit.secondary) },
    uNumberColor: { value: new THREE.Color(kit.numberColor ?? kit.secondary) },
    uPattern: { value: PATTERN_ID[kit.pattern ?? "plain"] },
    uCollar: { value: COLLAR_ID[kit.collar ?? "round"] },
    uNumber: { value: showNumber ? Math.round(shirtNumber) : -1 },
    uKit: { value: bind },
  };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader =
      "uniform mat4 uKit;\nvarying vec3 vKitPos;\n" +
      s.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvKitPos = (uKit * vec4(position, 1.0)).xyz;",
      );
    s.fragmentShader =
      KIT_GLSL +
      s.fragmentShader.replace(
        "#include <color_fragment>",
        "#include <color_fragment>\ndiffuseColor.rgb = kitColor(vKitPos);",
      );
  };
  m.customProgramCacheKey = () => "kit";
  return m;
}

const SKIN_TONES = ["#f1c7a5", "#d9a37e", "#a86f4c", "#6e4630"];
const HAIR_COLORS = ["#1c1410", "#3b2416", "#6b4a2b", "#0d0d0d"];

/** Koşu hızları (m/sn): her animasyonun doğal adım hızı; aradakiler karıştırılır. */
const LOCO = [
  { clip: "idle", speed: 0 },
  { clip: "walk", speed: 1.5 },
  { clip: "jog", speed: 3.6 },
  { clip: "sprint", speed: 6.5 },
] as const;
/**
 * Sekiz yönlü koşu (Mixamo; oyuncu topa bakarken). Açı oyuncunun önüne göre, sola artı (radyan).
 * Kalecide yana koşu yerine yana adım. Dosya yoksa oyuncular hep koştukları yöne bakar.
 */
const DIRS = [
  { clip: "jogF", angle: 0 },
  { clip: "jogFL", angle: Math.PI / 4 },
  { clip: "jogL", angle: Math.PI / 2, keeper: "keeperStepL" },
  { clip: "jogBL", angle: (3 * Math.PI) / 4 },
  { clip: "jogB", angle: Math.PI },
  { clip: "jogBR", angle: (-3 * Math.PI) / 4 },
  { clip: "jogR", angle: -Math.PI / 2, keeper: "keeperStepR" },
  { clip: "jogFR", angle: -Math.PI / 4 },
] as const;
/** Mixamo koşularının doğal hızı (m/sn; kaynaktaki adım uzunluğundan, ~2,2–2,9). */
const DIR_SPEED = 2.6;
/** Bu hızın altında oyuncu topa bakarak koşar (geri geri, yana); üstünde koştuğu yöne bakar. */
export const FACE_BALL_MAX_SPEED = 4.5;

/**
 * Sekiz yönün ağırlıkları: hareket yönü oyuncunun önüne göre `angle` (radyan, sola artı); iki
 * komşu yön açıya göre karışır, toplamı 1.
 */
export function dirWeights(angle: number): number[] {
  const step = Math.PI / 4;
  let a = angle % (2 * Math.PI);
  if (a < 0) a += 2 * Math.PI;
  const i = Math.floor(a / step) % 8;
  const k = a / step - Math.floor(a / step);
  const w = new Array<number>(8).fill(0);
  w[i] = 1 - k;
  w[(i + 1) % 8] = k;
  // DIRS sırası: 0, +45, +90, +135, 180, -135, -90, -45 → açı artınca indeks artar.
  return w;
}
/** Bir hareketin animasyonu ve süresi (sn). */
export interface ShotDef {
  /** Animasyon; `null`: animasyonsuz (elle vuruş ya da hiçbir şey). */
  clip: string | null;
  duration: number;
  /** `clip` yoksa oynayan yedek. */
  alt?: string;
  /** İki yönlü hareket; `clip` + `Left` / `Right` (kalecinin uçtuğu yan). */
  sided?: boolean;
  /** Aynı türün öteki hareketleri; hangisi `ClipAction.variant`'tan (olay sırası) seçilir. */
  variants?: readonly string[];
  /** Hareketin `at` saniyesinde sıradaki animasyona geçilir (yere düşen yatar, sonra kalkar). */
  then?: readonly { clip: string; at: number }[];
  /** Animasyonsuz vuruş: bacak elle döner (`kickPose`). */
  manual?: boolean;
}
const MANUAL_KICK: ShotDef = { clip: null, duration: 0.5, manual: true };
/** Mixamo dosyası yoksa hareket hiç oynamaz. */
const NOTHING: ShotDef = { clip: null, duration: 0 };
const DIVE: ShotDef = {
  clip: "keeperDive",
  variants: ["keeperDive", "keeperDive2"],
  sided: true,
  alt: "dive",
  duration: 1.4,
};

/**
 * Harekete karşılık gelen animasyon ve süresi (sn); süre `build-3d-mixamo.mjs`'teki kırpmayla
 * (`before` + `after`) aynı. Mixamo hareketleri (`public/3d/private/mixamo.json`, repoda değil)
 * yalnızca dosya varsa yüklenir; yoksa `fallback` (eski hareket) ya da `alt` (yedek animasyon) oynar.
 */
export const ONE_SHOT: Record<ActionKind, ShotDef & { fallback?: ShotDef }> = {
  kick: MANUAL_KICK,
  strike: { clip: "strike", duration: 0.75, fallback: MANUAL_KICK },
  kickLong: { clip: "kickLong", duration: 0.6, fallback: MANUAL_KICK },
  penaltyKick: { clip: "penaltyKick", duration: 1, fallback: MANUAL_KICK },
  receive: { clip: "receive", duration: 0.9, fallback: NOTHING },
  header: { clip: "header", variants: ["header", "header2"], alt: "jump", duration: 1.1 },
  // Vole Mixamo'suz elle vuruş olur (aşağıda); rövaşata Mixamo'suz zıplama.
  volley: { clip: "volley", duration: 0.58 },
  bicycle: { clip: "bicycle", alt: "jump", duration: 1.8 },
  dive: DIVE,
  concede: { clip: "keeperMiss", sided: true, duration: 1.4, fallback: DIVE },
  catch: {
    clip: "keeperCatch",
    variants: ["keeperCatch", "keeperCatch2", "keeperCatch3", "keeperCatch4", "keeperScoop"],
    alt: "dive",
    duration: 1.2,
  },
  keeperBlock: {
    clip: "keeperBlock",
    variants: ["keeperBlock", "keeperBlock2", "keeperBlock3"],
    duration: 1.4,
    fallback: DIVE,
  },
  keeperThrow: { clip: "keeperThrow", duration: 1.3, fallback: NOTHING },
  keeperPass: { clip: "keeperPass", duration: 1.1, fallback: MANUAL_KICK },
  keeperPlace: { clip: "keeperPlace", duration: 3.4, fallback: NOTHING },
  throwIn: { clip: "throwIn", duration: 1.4, fallback: NOTHING },
  keeperDirect: {
    clip: "keeperDirect",
    variants: ["keeperDirect", "keeperDirect2"],
    duration: 3,
    fallback: NOTHING,
  },
  tackle: {
    clip: "slide",
    variants: ["slide", "slide2", "slide3"],
    duration: 1.2,
    fallback: { clip: "tackle", duration: 0.83 },
  },
  // Çelme: düşüş, yerde yatma, kalkma.
  trip: {
    clip: "trip",
    duration: 3.9,
    then: [
      { clip: "lying", at: 1.3 },
      { clip: "standUp", at: 2.3 },
    ],
    fallback: { clip: "fall", duration: 0.83 },
  },
  fall: { clip: "fall", duration: 0.83 },
  celebrate: { clip: "celebrate", duration: 2.5 },
  // Kavgada itme: animasyonsuz, kollar ve gövde elle (`shovePose`).
  shove: { clip: null, duration: 0.7 },
  // Kavgada yumruk (yalnızca doğrudan kırmızı gören başlatan) ve yumruğu yiyenin yere yığılması.
  punch: { clip: "punch", duration: 0.62 },
  knockdown: {
    clip: "knockdown",
    duration: KNOCKDOWN_SECONDS,
    then: [{ clip: "getup", at: KNOCKDOWN.fall + KNOCKDOWN.lie }],
  },
};

/** Hareketin bu oyuncuda oynayan tanımı: Mixamo animasyonu yüklüyse kendisi, yoksa yedeği. */
export function shotDef(kind: ActionKind, has: (clip: string) => boolean): ShotDef {
  const d = ONE_SHOT[kind];
  if (!d.fallback || !d.clip) return d;
  return has(d.sided ? `${d.clip}Left` : d.clip) ? d : d.fallback;
}

/** İki animasyon arasındaki geçiş (sn): yatıştan kalkışa. */
const SEGMENT_FADE = 0.25;

/**
 * Hareketin `el` saniyesinde hangi animasyon hangi ağırlık ve zamanda oynar. Başta ve sonda
 * `FADE` ile koşuya karışır; `then` varsa animasyonlar arasında `SEGMENT_FADE` ile geçilir.
 */
export function shotWeights(
  kind: ActionKind,
  el: number,
  pick: (clip: string) => string = (c) => c,
  def: ShotDef = ONE_SHOT[kind],
): { clip: string; weight: number; time: number }[] {
  const s = def;
  if (!s.clip) return [];
  const edge = Math.max(0, Math.min(1, el / FADE, (s.duration - el) / FADE));
  if (edge <= 0) return [];
  const segs = [{ clip: pick(s.clip), at: 0 }, ...(s.then ?? [])];
  let i = 0;
  while (i + 1 < segs.length && el >= segs[i + 1]!.at) i++;
  const cur = segs[i]!;
  if (i === 0) return [{ clip: cur.clip, weight: edge, time: el }];
  const before = segs[i - 1]!;
  const k = Math.min(1, (el - cur.at) / SEGMENT_FADE);
  return [
    { clip: before.clip, weight: edge * (1 - k), time: el - before.at },
    { clip: cur.clip, weight: edge * k, time: el - cur.at },
  ].filter((w) => w.weight > 0);
}
const FADE = 0.15;

const smooth = (a: number, b: number, x: number) => {
  const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};
/** Vuruş: geri salınım, vuruş anında (yarı süre) öne, sonra toparlanma. Radyan. */
function kickPose(p: number): { thigh: number; calf: number } {
  if (p < 0.45) return { thigh: -0.6 * smooth(0, 0.45, p), calf: 1.2 * smooth(0, 0.45, p) };
  if (p < 0.6) {
    const k = smooth(0.45, 0.6, p);
    return { thigh: -0.6 + 1.5 * k, calf: 1.2 - 1.1 * k };
  }
  const k = smooth(0.6, 1, p);
  return { thigh: 0.9 * (1 - k), calf: 0.1 * (1 - k) };
}

/**
 * İtme: kollar hızla öne uzanır, gövde öne eğilir, sonra toparlanır. Radyan; `p` 0–1 ilerleme.
 * Kemik eksenleri modelinkidir (bacakta olduğu gibi X ekseninde eksi öne).
 */
export function shovePose(p: number): { arm: number; elbow: number; lean: number } {
  const k = p < 0.3 ? smooth(0, 0.3, p) : 1 - smooth(0.45, 1, p);
  return { arm: SHOVE_ARM * k, elbow: SHOVE_ELBOW * k, lean: SHOVE_LEAN * k };
}
const SHOVE_ARM = 1.25;
const SHOVE_ELBOW = 0.5;
const SHOVE_LEAN = 0.22;

/** Hareket boyunca yönü sabit kalanlar (sevinç, yere düşüp kalkma). */
const FIXED_YAW = new Set<ActionKind>(["celebrate", "knockdown", "trip"]);
/** Kalecinin sahaya dönük yaptığı hareketler. */
const KEEPER_FACES_FIELD = new Set<ActionKind>([
  "dive",
  "concede",
  "catch",
  "keeperBlock",
  "keeperThrow",
  "keeperPass",
  "keeperPlace",
  "keeperDirect",
]);

/** Kalecinin sahaya bakışı: -x kalesindeyse +x'e, +x kalesindeyse -x'e (model +z'ye bakar). */
export function keeperYaw(x: number): number {
  return x < 0 ? Math.PI / 2 : -Math.PI / 2;
}

/**
 * Kaleci hangi yanına uçar: sahaya bakarken top solundaysa sola. Model +z'ye bakarken sol yanı
 * +x; `keeperYaw` ile döndürülünce sol yanı dünyada (cos yaw, -sin yaw).
 */
export function diveSideOf(x: number, z: number, ball: { x: number; z: number }): "Left" | "Right" {
  const yaw = keeperYaw(x);
  const dot = (ball.x - x) * Math.cos(yaw) - (ball.z - z) * Math.sin(yaw);
  return dot >= 0 ? "Left" : "Right";
}

/**
 * Kalecinin hazır duruşu (radyan, T-pozuna göre): dizler kırık, ayaklar omuz genişliğinde, gövde
 * öne eğik, eller önde ve aşağıda. Yere oturan ayaklar için kalça `drop` metre iner.
 */
export const KEEPER_READY = {
  hip: 0.45,
  knee: 0.9,
  spread: 0.1,
  lean: 0.42,
  look: 0.36,
  armDown: 0.95,
  armForward: 0.55,
  elbow: 0.75,
} as const;
export const KEEPER_READY_CLIP = "keeperReady";

const readyClips = new WeakMap<GLTF, THREE.AnimationClip | null>();

/**
 * Kalecinin hazır duruş animasyonu (tek kare): modelin T-pozundan, `KEEPER_READY` açılarıyla elle
 * kurulur (pakette kaleci duruşu yok). Diğer kemikler bekleme (`idle`) animasyonunun ilk karesinden
 * gelir; karışımda T-pozuna kayan kemik kalmasın diye bekleme animasyonunun bütün kanalları vardır.
 * Model ya da bekleme animasyonu yoksa `null`.
 */
export function keeperReadyClip(gltf: GLTF): THREE.AnimationClip | null {
  if (readyClips.has(gltf)) return readyClips.get(gltf)!;
  const idle = gltf.animations.find((a) => a.name === "idle");
  let clip: THREE.AnimationClip | null = null;
  if (idle) {
    const rest = cloneSkinned(gltf.scene);
    rest.updateMatrixWorld(true);
    const bones = new Map<string, THREE.Object3D>();
    rest.traverse((n) => bones.set(n.name, n));
    const R = KEEPER_READY;
    const X = new THREE.Vector3(1, 0, 0);
    const Z = new THREE.Vector3(0, 0, 1);
    /** Kemiğin T-pozdaki yerel dönüşü, sırayla yerel eksenler etrafında döndürülmüş. */
    const turned = (name: string, ...steps: [THREE.Vector3, number][]) => {
      const bone = bones.get(name);
      if (!bone) return null;
      const q = bone.quaternion.clone();
      for (const [axis, angle] of steps)
        q.multiply(new THREE.Quaternion().setFromAxisAngle(axis, angle));
      return q;
    };
    // T-pozda bacakların yerel X'i yanal eksen (eksi: öne), Z'si geriye; kolların Z'si öne bakar.
    const pose = new Map<string, THREE.Quaternion | null>([
      ["pelvis", turned("pelvis")],
      ["thigh_l", turned("thigh_l", [Z, -R.spread], [X, -R.hip])],
      ["thigh_r", turned("thigh_r", [Z, R.spread], [X, -R.hip])],
      ["calf_l", turned("calf_l", [X, R.knee])],
      ["calf_r", turned("calf_r", [X, R.knee])],
      ["foot_l", turned("foot_l", [X, R.hip - R.knee])],
      ["foot_r", turned("foot_r", [X, R.hip - R.knee])],
      ["spine_01", turned("spine_01", [X, R.lean])],
      ["spine_02", turned("spine_02")],
      ["spine_03", turned("spine_03")],
      ["clavicle_l", turned("clavicle_l")],
      ["clavicle_r", turned("clavicle_r")],
      ["neck_01", turned("neck_01", [X, -R.look])],
      ["upperarm_l", turned("upperarm_l", [Z, -R.armDown], [X, R.armForward])],
      ["upperarm_r", turned("upperarm_r", [Z, R.armDown], [X, R.armForward])],
      ["lowerarm_l", turned("lowerarm_l", [X, R.elbow])],
      ["lowerarm_r", turned("lowerarm_r", [X, R.elbow])],
    ]);
    // Kalça: dizler kırılınca bacak kısalır; ayaklar yerde kalsın diye iner.
    const thigh = bones.get("thigh_l");
    const calf = bones.get("calf_l");
    const foot = bones.get("foot_l");
    const pelvis = bones.get("pelvis");
    let pelvisPos: THREE.Vector3 | null = null;
    if (thigh && calf && foot && pelvis?.parent) {
      const w = (n: THREE.Object3D) => n.getWorldPosition(new THREE.Vector3());
      const upper = w(thigh).distanceTo(w(calf));
      const lower = w(calf).distanceTo(w(foot));
      const height = upper * Math.cos(R.hip) + lower * Math.cos(R.hip - R.knee);
      const drop = upper + lower - height * Math.cos(R.spread);
      const target = w(pelvis).add(new THREE.Vector3(0, -drop, 0));
      pelvisPos = pelvis.parent.worldToLocal(target);
    }
    const tracks = idle.tracks.map((track) => {
      const [name, prop] = [
        track.name.slice(0, track.name.lastIndexOf(".")),
        track.name.slice(track.name.lastIndexOf(".") + 1),
      ];
      const q = prop === "quaternion" ? pose.get(name) : undefined;
      if (q) return new THREE.QuaternionKeyframeTrack(track.name, [0], q.toArray());
      if (prop === "position" && name === "pelvis" && pelvisPos) {
        return new THREE.VectorKeyframeTrack(track.name, [0], pelvisPos.toArray());
      }
      const size = track.getValueSize();
      const Track = track.constructor as new (
        n: string,
        t: number[],
        v: number[],
      ) => THREE.KeyframeTrack;
      return new Track(track.name, [0], Array.from(track.values.slice(0, size)));
    });
    clip = new THREE.AnimationClip(KEEPER_READY_CLIP, 1, tracks);
  }
  readyClips.set(gltf, clip);
  return clip;
}

/** Kaleci top bu kadar yakınken (m) hazır duruşa geçer; uzaktaysa rahat bekler. */
export const KEEPER_READY_BALL = 35;
/** Kaleci bu hızdan (m/s) yavaşken hazır duruşta, yana adım alır; hızlanınca koşar. */
export const KEEPER_READY_SPEED = { full: 1.6, none: 3.6 } as const;
/** Kaleci bu hızın (m/s) altında koşarken bile topa bakar (yana ve geri adım). */
export const KEEPER_FACE_BALL_SPEED = 4.5;

/** Kalecinin hazır duruş ağırlığı (0–1): top yakın ve kaleci yavaşken tam. */
export function keeperReadyWeight(speed: number, ballDistance: number): number {
  if (ballDistance > KEEPER_READY_BALL) return 0;
  const { full, none } = KEEPER_READY_SPEED;
  return Math.max(0, Math.min(1, (none - speed) / (none - full)));
}

/** Açıyı (radyan) hedefe doğru kısa yoldan yaklaştırır. */
function turn(from: number, to: number, k: number): number {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return from + d * k;
}

interface RigOptions {
  side: Side;
  slot: number;
  kit: Kit;
  /** Sırt numarası; yoksa çizilmez. */
  shirtNumber?: number;
  actions: ClipAction[];
}

/** Model yoksa: kapsül gövde ve baş. */
export function capsuleRig(scene: THREE.Scene, kit: Kit): PlayerRig {
  const g = new THREE.Group();
  const b = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.33, 1.1, 4, 10),
    new THREE.MeshStandardMaterial({ color: new THREE.Color(kit.primary) }),
  );
  b.position.y = 0.88;
  b.castShadow = true;
  const h = new THREE.Mesh(
    new THREE.SphereGeometry(0.2, 12, 10),
    new THREE.MeshStandardMaterial({ color: 0xe0b48f }),
  );
  h.position.y = 1.83;
  h.castShadow = true;
  g.add(b, h);
  scene.add(g);
  return {
    group: g,
    update(x, z) {
      const dx = x - g.position.x;
      const dz = z - g.position.z;
      if (dx * dx + dz * dz > 1e-4) g.rotation.y = Math.atan2(dx, dz);
      g.position.set(x, 0, z);
    },
  };
}

/** Modelden forma renginde, animasyonlu oyuncu. */
export function modelRig(scene: THREE.Scene, gltf: GLTF, o: RigOptions): PlayerRig {
  const root = cloneSkinned(gltf.scene);
  const g = new THREE.Group();
  g.add(root);
  scene.add(g);
  g.updateMatrixWorld(true);

  const variant = o.slot * 7 + (o.side === "home" ? 0 : 3);
  const skin = SKIN_TONES[variant % SKIN_TONES.length]!;
  const hair = HAIR_COLORS[(variant >> 1) % HAIR_COLORS.length]!;
  const hairStyle = variant % 3; // 0 kazınmış, 1 kısa, 2 saçsız
  let thigh: THREE.Object3D | null = null;
  let calf: THREE.Object3D | null = null;
  // İtme (kavga) için kollar ve gövde.
  const arms: THREE.Object3D[] = [];
  const elbows: THREE.Object3D[] = [];
  let spine: THREE.Object3D | null = null;
  root.traverse((n) => {
    if (n.name === "thigh_r") thigh = n;
    if (n.name === "calf_r") calf = n;
    if (n.name === "upperarm_l" || n.name === "upperarm_r") arms.push(n);
    if (n.name === "lowerarm_l" || n.name === "lowerarm_r") elbows.push(n);
    if (n.name === "spine_02") spine = n;
    if (n.name === "hair_0") n.visible = hairStyle === 0;
    if (n.name === "hair_1") n.visible = hairStyle === 1;
    if (!(n instanceof THREE.Mesh)) return;
    n.castShadow = true;
    // Animasyonda gövde bağlanma kutusundan çıkabilir (uçuş, kayma).
    n.frustumCulled = false;
    const base = n.material as THREE.MeshStandardMaterial;
    let mat: THREE.MeshStandardMaterial;
    if (base.name === "shirt" && n instanceof THREE.SkinnedMesh) {
      // Konumlar sıkıştırılmış olabilir: bağlanma pozuna (metre) dönüş matrisi.
      const bone = n.skeleton.bones[0]!;
      const bind = bone.matrixWorld.clone().multiply(n.skeleton.boneInverses[0]!);
      mat = shirtMaterial(base, o.kit, bind, o.shirtNumber);
    } else {
      mat = base.clone();
      if (base.name === "shorts") mat.color.set(o.kit.secondary);
      else if (base.name === "socks") mat.color.set(o.kit.primary);
      else if (base.name === "skin") mat.color.set(skin);
      else if (base.name === "hair") mat.color.set(hair);
    }
    n.material = mat;
  });

  /** Bu karede elle eklenen açılar (bir sonraki karede geri alınır). */
  const posed: { bone: THREE.Object3D; angle: number }[] = [];
  const mixer = new THREE.AnimationMixer(root);
  const action = (name: string) => {
    const clip = gltf.animations.find((a) => a.name === name);
    if (!clip) return null;
    const a = mixer.clipAction(clip);
    a.play();
    a.setEffectiveWeight(0);
    return a;
  };
  const has = (name: string) => gltf.animations.some((a) => a.name === name);
  const keeper = o.slot === 0;
  // Bekleyiş Mixamo'da hazır duruş; orta hızda koşu Mixamo'nun koşusu. Kalecinin rahat beklemesi
  // eskisi gibi, top yakınken hazır duruşu aşağıda.
  const loco = LOCO.map((l) =>
    l.clip === "idle" && !keeper && has("readyIdle")
      ? { clip: "readyIdle", speed: 0, action: action("readyIdle") }
      : l.clip === "jog" && has("jogF")
        ? { clip: "jogF", speed: DIR_SPEED, action: action("jogF") }
        : { ...l, action: action(l.clip) },
  );
  // Kaleci: top yakınken hazır duruş. Mixamo'nun kaleci duruşu varsa o (nefes alır, ağırlık
  // aktarır), yoksa modelin T-pozundan elle kurulan duruş (dizler kırık, eller önde).
  const readyClip = keeper
    ? (gltf.animations.find((a) => a.name === "keeperIdle") ?? keeperReadyClip(gltf))
    : null;
  const readyAction = readyClip ? mixer.clipAction(readyClip) : null;
  readyAction?.play().setEffectiveWeight(0);
  let ready = 0;
  const dirs = DIRS.map((d) => {
    const name = keeper && "keeper" in d && has(d.keeper) ? d.keeper : d.clip;
    return { ...d, action: d.angle === 0 ? null : action(name) };
  });
  const directional = DIRS.every((d) => has(d.clip));
  const shots = new Map<string, THREE.AnimationAction>();
  for (const top of Object.values(ONE_SHOT)) {
    for (const s of [top, top.fallback]) {
      if (!s) continue;
      const bases = [s.clip, ...(s.variants ?? [])].filter((c): c is string => !!c);
      const sided = s.sided ? bases.flatMap((c) => [`${c}Left`, `${c}Right`]) : [];
      for (const name of [...bases, s.alt, ...(s.then ?? []).map((x) => x.clip), ...sided]) {
        if (!name || shots.has(name)) continue;
        const a = action(name);
        if (!a) continue;
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
        a.timeScale = 0; // zaman elle verilir (maç saatinden)
        shots.set(name, a);
      }
    }
  }
  const defs = Object.fromEntries(
    (Object.keys(ONE_SHOT) as ActionKind[]).map((k) => [k, shotDef(k, (c) => shots.has(c))]),
  ) as Record<ActionKind, ShotDef>;
  const mine = o.actions.filter((a) => a.side === o.side && a.slot === o.slot);
  /** Uçuşun yanı, hareket başlarken bir kez seçilir (hareketin başlangıç anına göre). */
  const diveSide = new Map<number, "Left" | "Right">();
  /**
   * Animasyon adı: hareketin çeşidi (olay sırasından) ya da kendisi, iki yönlüyse uçulan yan;
   * Mixamo'da yoksa yedeği.
   */
  const pick = (act: ClipAction) => (clip: string) => {
    const s = defs[act.kind];
    const variant = s.variants?.[(act.variant ?? 0) % s.variants.length];
    for (const base of variant ? [variant, clip] : [clip]) {
      const name = s.sided ? `${base}${diveSide.get(act.t) ?? "Left"}` : base;
      if (shots.has(name)) return name;
    }
    return s.alt ?? clip;
  };
  // Oyuncular aynı adımda yürümesin.
  mixer.setTime((variant % 10) * 0.13);

  let speed = 0;
  let yaw = 0;
  const last = new THREE.Vector2(NaN, NaN);
  /** Hareket yönü (yumuşatılmış birim vektör; x, z). */
  const heading = new THREE.Vector2(0, 1);

  return {
    group: g,
    update(x, z, t, dt, ball, snap) {
      const moved = Number.isNaN(last.x) ? 0 : Math.hypot(x - last.x, z - last.y);
      if (dt > 1e-4 && !snap) {
        const k = 1 - Math.exp(-dt * 4);
        speed += (moved / dt - speed) * k;
      } else if (snap) speed = 0;
      if (moved > 1e-4 && !snap) {
        const k = Math.min(1, moved / 0.5);
        heading.lerp(new THREE.Vector2((x - last.x) / moved, (z - last.y) / moved), k).normalize();
      }
      const ballDist = Math.hypot(ball.x - x, ball.z - z);
      // Koşarken koştuğu yöne, dururken topa bakar. Kaleci hızlı koşmuyorsa hep topa bakar (yana
      // ve geri adım alır, sırtını dönmez); sekiz yönlü koşu varsa oyuncular da orta hıza kadar
      // topa bakarak koşar (geri geri, yana).
      let want = yaw;
      const faceBall = keeper
        ? speed <= KEEPER_FACE_BALL_SPEED
        : directional
          ? speed <= FACE_BALL_MAX_SPEED
          : speed <= 0.8;
      if (!faceBall && moved > 1e-4) want = Math.atan2(heading.x, heading.y);
      else if (ballDist > 0.5) want = Math.atan2(ball.x - x, ball.z - z);
      last.set(x, z);

      const lasts = (a: ClipAction) => a.duration ?? defs[a.kind].duration;
      const act = mine.find((a) => t >= a.t && t < a.t + lasts(a));
      const def = act ? defs[act.kind] : null;
      // Kısaltılmış harekette (ör. aut öncesi topu koyma) animasyon hızlanır.
      const el = act && def ? (t - act.t) * (def.duration / lasts(act)) : 0;
      const dur = def ? def.duration : 1;
      // Hareketlerde topa döner; sevinçte, yere düşüp kalkarken yön sabit.
      if (act && !FIXED_YAW.has(act.kind) && ballDist > 0.5)
        want = Math.atan2(ball.x - x, ball.z - z);
      if (act && FIXED_YAW.has(act.kind) && act.kind !== "celebrate") want = yaw;
      // Kaleci hareketleri sahaya döner; topun hangi yanında olduğu uçuşun yönünü seçer.
      if (act && KEEPER_FACES_FIELD.has(act.kind)) {
        want = keeperYaw(x);
        if (defs[act.kind].sided && !diveSide.has(act.t))
          diveSide.set(act.t, diveSideOf(x, z, act.toward ?? ball));
      }
      yaw = snap ? want : turn(yaw, want, 1 - Math.exp(-Math.max(0, dt) * 8));
      g.rotation.y = yaw;
      g.position.set(x, 0, z);

      const playing = act && def ? shotWeights(act.kind, el, pick(act), def) : [];
      const shotW = playing.reduce((sum, w) => sum + w.weight, 0);
      if (readyAction) {
        const target = keeperReadyWeight(speed, Math.hypot(ball.x - x, ball.z - z));
        ready = snap ? target : ready + (target - ready) * (1 - Math.exp(-Math.max(0, dt) * 5));
        readyAction.setEffectiveWeight(ready * (1 - shotW));
      }
      for (const [name, a] of shots) {
        const on = playing.find((w) => w.clip === name);
        a.setEffectiveWeight(on ? on.weight : 0);
        if (on) a.time = on.time;
      }
      // Hız eşiklerine göre iki komşu koşu animasyonu karışır.
      const s = Math.min(speed, LOCO[LOCO.length - 1]!.speed);
      const locoW = loco.map((l, i) => {
        const prev = loco[i - 1];
        const next = loco[i + 1];
        if (prev && s >= prev.speed && s <= l.speed)
          return (s - prev.speed) / (l.speed - prev.speed);
        if (next && s >= l.speed && s < next.speed)
          return 1 - (s - l.speed) / (next.speed - l.speed);
        return !next && s >= l.speed ? 1 : 0;
      });
      // Sekiz yönlü koşu: hareketin (koşan kısmı) ileri payı koşu animasyonlarında, kalanı yana
      // ve geriye koşularda. Kalecinin hazır duruşu ikisinden de pay alır.
      const rest = (1 - shotW) * (1 - ready);
      let fwd = 1;
      if (directional) {
        const f = heading.x * Math.sin(yaw) + heading.y * Math.cos(yaw);
        const l = heading.x * Math.cos(yaw) - heading.y * Math.sin(yaw);
        const dw = dirWeights(Math.atan2(l, f));
        fwd = dw[0]!;
        const movingW = 1 - locoW[0]!;
        for (let i = 1; i < dirs.length; i++) {
          const a = dirs[i]!.action;
          if (!a) continue;
          a.setEffectiveWeight(movingW * dw[i]! * rest);
          a.timeScale = Math.min(1.5, Math.max(0.6, s / DIR_SPEED));
        }
      }
      for (let i = 0; i < loco.length; i++) {
        const l = loco[i]!;
        l.action?.setEffectiveWeight(locoW[i]! * (i === 0 ? 1 : fwd) * rest);
        if (l.action && l.speed > 0) l.action.timeScale = Math.min(1.5, Math.max(0.6, s / l.speed));
      }
      // Elle verilen açılar (vuruş, itme) önceki karede eklendiyse geri alınır: karışım kemiği
      // yalnızca değeri değişince yeniden yazar (durunca yazmaz), yoksa açı kare kare birikir.
      for (const o of posed) o.bone.rotateX(-o.angle);
      posed.length = 0;
      const pose = (bone: THREE.Object3D, angle: number) => {
        bone.rotateX(angle);
        posed.push({ bone, angle });
      };
      mixer.update(snap ? 0 : Math.max(0, dt));

      const manualKick = def?.manual || (act?.kind === "volley" && !shots.has("volley"));
      if (manualKick && thigh && calf) {
        const p = kickPose(el / dur);
        pose(thigh, -p.thigh);
        pose(calf, p.calf);
      }
      if (act?.kind === "shove") {
        const p = shovePose(el / dur);
        for (const a of arms) pose(a, -p.arm);
        for (const e of elbows) pose(e, p.elbow);
        if (spine) pose(spine, p.lean);
      }
    },
  };
}

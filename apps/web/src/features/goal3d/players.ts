import { refereeKit } from "./referee-kit";
import { CHEER_SECONDS, cheerPose, scorerCheer, wallPose } from "./cheer";
import type { Signal } from "./intent";
import { stepOffset } from "./placement";
import { MatchPosture } from "./match-posture";
import { LYING } from "./care";
import type { KitCrest } from "./kit";
import { kitWithImageNow } from "./kit-image";
import { shotSteps } from "./shot-steps";
import { airStep } from "./aerial";
import { fullSwing } from "./cross-kinds";
import { dribbleStep, runningStyle } from "./gait";
import { stanceClip } from "./stance";
import { PASS_STYLES, passGlance } from "./pass-kinds";
import { dressPlayer } from "./appearance";
import type { GuardCue } from "./defence";
import type { DuelCue } from "./duels";
import type { KitCollar, KitPattern, Side } from "@kagz/shared";
import * as THREE from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { leapStep, type SetAct } from "./set-play";
import { diveClock, landing, lastDive, riseProgress, walkBack } from "./keeper-rise";
import { driveHeight, drivePosition } from "./strike";
import { footballPose, strideLength } from "./football-pose";
import {
  ACTION_LEAD,
  KNOCKDOWN,
  KNOCKDOWN_SECONDS,
  type ActionKind,
  type ClipAction,
} from "./clip";

/**
 * 3D tekrarın oyuncuları. Model varsa forma renginde iskeletli oyuncu ve animasyonlar; yoksa
 * kapsül. Hareketler maç saatine bağlıdır: ağır çekimde yavaşlar, durunca durur, aynı an hep
 * aynı görünür.
 */

export interface Kit {
  sponsor?: string;
  sponsorMap?: THREE.Texture;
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
  /** Yüklenen ön ve arka yüz: varsa forma birebir bunlardan giydirilir (`kit-cloth.ts`). */
  imageUrl?: string;
  backImageUrl?: string;
  /** Forma dışındaki kıyafet (kenardakiler): takım elbise, eşofman, eşofman üstüne yelek. */
  wear?: Wear;
  /** Göğüsteki arma: kulübün arması ya da kısa adlı kalkan (`crest-texture.tsx`). */
  crest?: KitCrest;
}

export type Wear = "suit" | "track" | "bib";

export interface PlayerRig {
  group: THREE.Group;
  boots?: THREE.Mesh[];
  finishTouch?(ball: THREE.Vector3, influence: number): void;
  setIdentity?(id: string, position?: string): void;
  setDistant?(distant: boolean): void;
  setNumber?(number: number | undefined): void;
  setWear?(wear: Wear | undefined): void;
  /** Vuruş veya kurtarış anında kramponun ya da eldivenin dünya konumu. */
  contact?: {
    point: THREE.Vector3;
    weight: number;
    held: boolean;
    /** Kaleci topla yere düştü: top kayıttaki yerinden uzakta da olsa eldedir. */
    grip?: boolean;
    carrying?: boolean;
    launch?: ClipAction["launch"];
  };
  /** Görsel gövdenin yerel ötelemesi. */
  bodyOffset?: THREE.Vector3;
  shadowJoints?: THREE.Object3D[];
  pelvis?: THREE.Object3D;
  shirt?: THREE.Object3D;
  holdShirt?(shirt: THREE.Object3D, age: number): void;
  /** Konum ve maç saati değişince çağrılır; `dt` maç saniyesi (0: durdu, `snap`: atladı). */
  update(
    x: number,
    z: number,
    t: number,
    dt: number,
    ball: THREE.Vector3,
    snap: boolean,
    cue?: DuelCue,
    condition?: number,
    defending?: boolean,
    cut?: number,
    brake?: number,
    inPossession?: boolean,
    start?: number,
    gesture?: Signal,
    setPlay?: SetAct,
    guard?: GuardCue,
  ): void;
}

/** Kalecinin forması: iki takımın ana renginden ve hakemden en uzak aday (kaleciler de birbirinden ayrı). */
const KEEPER_COLORS = ["#22c55e", "#facc15", "#a855f7", "#111827", "#06b6d4", "#f472b6"];
export function keeperKits(home: Kit, away: Kit): Record<Side, Kit> {
  // Yüklenen forma şablondan başka renkteyse görülen renk esas alınır.
  home = kitWithImageNow(home);
  away = kitWithImageNow(away);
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
  // Hakemle de karışmaz: sarı hakem varken sarı, siyah hakem varken koyu kaleci olmaz.
  const referee = refereeKit(home, away).primary;
  const h = pick([home.primary, away.primary, referee]);
  const a = pick([home.primary, away.primary, referee, h]);
  return {
    home: { primary: h, secondary: "#111827", ...(home.crest ? { crest: home.crest } : {}) },
    away: { primary: a, secondary: "#111827", ...(away.crest ? { crest: away.crest } : {}) },
  };
}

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

/** Baraj zıplamasının süresi. */
const WALL_JUMP_SECONDS = 0.9;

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
    duration: 5.2,
    then: [
      { clip: "lying", at: 1.3 },
      { clip: "standUp", at: 3.6 },
    ],
    fallback: {
      clip: "knockdown",
      duration: KNOCKDOWN_SECONDS,
      then: [{ clip: "getup", at: KNOCKDOWN.fall + KNOCKDOWN.lie }],
    },
  },
  fall: { clip: "fall", duration: 0.83 },
  // Sevinç ve barajda sıçrama animasyonsuz: duruşlar cheer.ts'de.
  celebrate: { clip: null, duration: CHEER_SECONDS },
  // Kavgada itme: animasyonsuz, kollar ve gövde elle (`shovePose`).
  shove: { clip: null, duration: 0.7 },
  // Kavgada yumruk (yalnızca doğrudan kırmızı gören başlatan) ve yumruğu yiyenin yere yığılması.
  punch: { clip: "punch", duration: 0.62 },
  knockdown: {
    clip: "knockdown",
    duration: KNOCKDOWN_SECONDS,
    then: [{ clip: "getup", at: KNOCKDOWN.fall + KNOCKDOWN.lie }],
  },
  wallJump: { clip: null, duration: WALL_JUMP_SECONDS },
  injured: {
    clip: "trip",
    duration: LYING + 2.6,
    then: [
      { clip: "lying", at: 1.3 },
      { clip: "standUp", at: LYING + 0.8 },
    ],
    fallback: {
      clip: "knockdown",
      duration: LYING + 2.6,
      then: [{ clip: "getup", at: LYING + 1 }],
    },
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
  // Aynı klip yeniden başlıyorsa karışım yok (aynı eylem iki ağırlık alamaz).
  if (before.clip === cur.clip) return [{ clip: cur.clip, weight: edge, time: el - cur.at }];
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
const FIXED_YAW = new Set<ActionKind>(["celebrate", "knockdown", "trip", "wallJump", "injured"]);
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

/** Yüksek hızda omuzlar koşu yönünü daha geniş bir yayla yakalar. */
export function runningYaw(yaw: number, want: number, speed: number, dt: number) {
  if (dt <= 0) return yaw;
  const maxTurn = (6.8 - 3.4 * smooth(2, 7, speed)) * dt;
  const step = turn(yaw, want, 1 - Math.exp(-8 * dt)) - yaw;
  return yaw + THREE.MathUtils.clamp(step, -maxTurn, maxTurn);
}

/** Açıyı (radyan) hedefe doğru kısa yoldan yaklaştırır. */
function turn(from: number, to: number, k: number): number {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return from + d * k;
}

interface RigOptions {
  preciseFeet?: boolean;
  playerId?: string;
  position?: string;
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

// Bir sonraki konum örneği oyuncuyu topun öbür tarafına taşıyabilir.
// Hız ve yön de düzeltilmiş son adımı izlesin. Ters sahada stance
// zaten çevrilmiştir. Duran topta yalnız yerleşmeye zaman varsa geril.
function shootingStep(
  actions: ClipAction[],
  side: RigOptions["side"],
  slot: number,
  t: number,
  x: number,
  z: number,
) {
  for (const a of actions) {
    const p = a.preparation,
      stance = a.stance;
    if (!p || !stance || !fullSwing(a) || a.side !== side || a.slot !== slot) continue;
    const phase = t - p.release;
    if (phase < (p.runUp ? -2.45 : a.approachPlan ? -1.38 : -1.06) || phase > 1.34) continue;
    const foot = a.kick?.foot ?? -1;
    if (a.approachPlan && a.technique) {
      const steps = shotSteps(a.approachPlan, a.technique, phase, p.runUp);
      const sin = Math.sin(stance.yaw),
        cos = Math.cos(stance.yaw);
      return {
        action: a,
        steps,
        phase,
        heading: stance.yaw + foot * steps.angle,
        x: x + steps.weight * (stance.x + steps.forward * sin + foot * steps.across * cos - x),
        z: z + steps.weight * (stance.z + steps.forward * cos - foot * steps.across * sin - z),
      };
    }
    const before = phase < 0;
    const landing = smooth(0.01, 0.32, phase);
    const approach = p.runUp ? 1 - smooth(-1.35, -0.24, phase) : 1 - smooth(-0.66, -0.18, phase);
    const back = 0.43 + approach * (p.runUp ? 2.25 : 0.5) - 0.61 * landing;
    const across = foot * (0.16 + approach * (p.runUp ? 0.92 : 0.22) - 0.23 * landing);
    const sin = Math.sin(stance.yaw),
      cos = Math.cos(stance.yaw);
    const weight = before
      ? p.runUp
        ? smooth(-2.45, -1.57, phase)
        : smooth(-1.06, -0.52, phase)
      : 1 - smooth(0.23, 1.34, phase);
    return {
      x: x + weight * (stance.x - back * sin - across * cos - x),
      z: z + weight * (stance.z - back * cos + across * sin - z),
    };
  }
  return null;
}

/** Modelden forma renginde, animasyonlu oyuncu. */
export function modelRig(scene: THREE.Scene, gltf: GLTF, o: RigOptions): PlayerRig {
  const root = cloneSkinned(gltf.scene);
  const g = new THREE.Group();
  const body = new THREE.Group();
  body.add(root);
  g.add(body);
  const football = footballPose(root, body);
  scene.add(g);
  g.updateMatrixWorld(true);

  const variant = o.slot * 7 + (o.side === "home" ? 0 : 3);
  const appearance = dressPlayer(
    root,
    o.kit,
    o.slot === 0,
    o.playerId ?? o.side + "-" + o.slot,
    o.shirtNumber,
    o.position,
    2 * o.slot + (o.side === "home" ? 0 : 1),
  );
  // İtme (kavga) için kollar ve gövde.
  const arms: THREE.Object3D[] = [];
  const elbows: THREE.Object3D[] = [];
  let spine: THREE.Object3D | null = null;

  root.traverse((n) => {
    if (n.name === "upperarm_l" || n.name === "upperarm_r") arms.push(n);
    if (n.name === "lowerarm_l" || n.name === "lowerarm_r") elbows.push(n);
    if (n.name === "spine_02") spine = n;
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
  // Bekleyiş bağlanma pozundan kurulan duruş (stance.ts): top uzaktayken ağırlık bir bacakta,
  // yakındayken dizler yumuşak. Orta hızda koşu Mixamo'nun koşusu; kalecinin hazır duruşu aşağıda.
  const standing = (stance: Parameters<typeof stanceClip>[1]) => {
    const clip = stanceClip(gltf, stance);
    return clip && mixer.clipAction(clip).play().setEffectiveWeight(0);
  };
  const relaxed = standing(variant % 3 === 1 ? "right" : "left");
  const alert = standing("alert");
  let alertness = 0;
  const loco = LOCO.map((l) =>
    l.clip === "idle" && relaxed
      ? { clip: "stance", speed: 0, action: relaxed }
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

  /** Uçuşun yanı, hareket başlarken bir kez seçilir (hareketin başlangıç anına göre). */
  let diveStart: number | undefined;
  let diveSide: "Left" | "Right" = "Left";
  /**
   * Animasyon adı: hareketin çeşidi (olay sırasından) ya da kendisi, iki yönlüyse uçulan yan;
   * Mixamo'da yoksa yedeği.
   */
  const pick = (act: ClipAction) => (clip: string) => {
    const s = defs[act.kind];
    const variant = s.variants?.[(act.variant ?? 0) % s.variants.length];
    for (const base of variant ? [variant, clip] : [clip]) {
      const name = s.sided ? `${base}${diveSide}` : base;
      if (shots.has(name)) return name;
    }
    return s.alt ?? clip;
  };
  // Oyuncular aynı adımda yürümesin.
  mixer.setTime((variant % 10) * 0.13);

  const posture = new MatchPosture(o.playerId ?? o.side + o.slot);
  const initialStride = (variant % 10) / 10;
  let stride = initialStride;
  let identity = o.playerId;
  let style = identity ? runningStyle(identity) : undefined;
  let anticipation = 0;
  let braking = 0;
  let launch = 0;
  let gaze = 0;
  let acceleration = 0;
  let bank = 0;
  let speed = 0;
  let yaw = 0;
  const last = new THREE.Vector2(NaN, NaN);
  /** Yumuşatılmış hareket yönü, radyan. */
  let heading = 0;
  let trackingBall = true;
  /** Kaleci düştüğü yerden kalkıp yerine yürüyor. */
  let walked = false;
  let jockeyFacing = false;
  let jockeyWeight = 0;
  let jockeyPhase = initialStride;
  const locoW = new Float32Array(loco.length);
  const nativeStride = !has("jogF");
  const contact = {
    point: new THREE.Vector3(),
    weight: 0,
    held: false,
    grip: false,
    carrying: false,
    launch: undefined as ClipAction["launch"],
  };
  const otherHand = new THREE.Vector3();
  const boot = new THREE.Vector3();
  const hands = [root.getObjectByName("hand_l"), root.getObjectByName("hand_r")];
  const tips = [root.getObjectByName("middle_04_leaf_l"), root.getObjectByName("middle_04_leaf_r")];
  const toes = [root.getObjectByName("ball_l"), root.getObjectByName("ball_r")];

  // Ayak hedefi, iki takımın top düzeltmesi bittikten sonra çözülür.
  let tap = 0,
    tapSide = 1,
    tapLoad = 0;
  const aimed = new THREE.Vector3();
  /** Topun eldivene varacağı yer, kalecinin kendi ekseninde. */
  const ball3 = (a: ClipAction, t: number) => {
    const shot = o.actions.find((b) => b.drive && b.variant === a.shotSeq && b.side !== a.side);
    if (a.riseBy === undefined || !shot?.drive) return;
    const hit = Math.min(a.t + ACTION_LEAD[a.kind], shot.drive.end - 1e-3);
    if (t > hit + 0.5) return;
    const mirror = g.position.x < 0 === (o.side === "home") ? 1 : -1;
    const [bx, bz] = drivePosition(shot.drive, hit, mirror);
    const [dx, dz] = [bx - g.position.x, bz - g.position.z];
    const [c, s] = [Math.cos(g.rotation.y), Math.sin(g.rotation.y)];
    return aimed.set(dx * c - dz * s, driveHeight(shot.drive, hit) + 0.11, dx * s + dz * c);
  };

  return {
    contact,
    boots: o.preciseFeet
      ? ["foot_l", "foot_r"]
          .map((name) => root.getObjectByName(name)?.getObjectByName("Boot"))
          .filter((mesh): mesh is THREE.Mesh => mesh instanceof THREE.Mesh)
      : undefined,
    finishTouch(ball, influence) {
      if (!tap) return;
      const gap = ball.distanceTo(contact.point);
      const weight = tap * influence * (1 - smooth(0.12, 0.36, gap));
      football.tapBall(ball, yaw, tapSide, weight, tapLoad);
    },
    bodyOffset: body.position,
    pelvis: root.getObjectByName("pelvis"),
    shirt: root.getObjectByName("spine_03"),
    holdShirt: football.holdShirt,
    shadowJoints: [...toes, ...(keeper ? hands : [])].filter((n): n is THREE.Object3D => !!n),
    setDistant(distant) {
      football.detail(!distant);
      appearance.setDistant(distant);
    },
    setIdentity(id, position) {
      if (identity !== id) {
        identity = id;
        posture.identify(id);
        style = runningStyle(id);
        football.releaseFoot();
      }
      appearance.setIdentity(id, position);
    },
    setNumber: appearance.setNumber,
    setWear: appearance.setWear,
    group: g,
    update(
      x,
      z,
      t,
      dt,
      ball,
      snap,
      cue,
      condition = 100,
      defending = false,
      cut = 0,
      brake = 0,
      inPossession = false,
      start = 0,
      gesture,
      setPlay,
      guard,
    ) {
      tap = 0;
      // Seken topa ikinci vuruş, önceki hava mücadelesinin dönüşünden öncelikli.
      const step = !keeper && shootingStep(o.actions, o.side, o.slot, t, x, z);
      const aerial = keeper || step ? undefined : airStep(o.actions, o.side, o.slot, t, x, z);
      if (aerial) {
        x = aerial.cx;
        z = aerial.cz;
        if (aerial.weight) cue = undefined;
      }
      // Korner ve taç sahnesi (set-play.ts): vuruşun ve hava mücadelesinin kendi planı önceliklidir.
      const set = step || aerial?.weight ? undefined : setPlay;
      if (set) cue = undefined;
      if (step) {
        x = step.x;
        z = step.z;
      }
      if (keeper) {
        for (const a of o.actions) {
          if (a.side !== o.side || a.slot !== 0) continue;
          if (a.penaltySet) {
            // Çizgiye geri çekil ve şut çıktıktan sonra karşıla.
            const age = t - a.penaltySet.release;
            const reach = Math.max(0.08, a.t + ACTION_LEAD[a.kind] - a.penaltySet.release);
            const set = smooth(-2.1, -1.25, age) * (1 - smooth(0, reach, age));
            x += Math.sign(x) * Math.min(3.8, Math.max(0, 52.32 - Math.abs(x))) * set;
          }
          if (!a.sideStep) continue;
          // Devre değişiminde oyuncu ile top aynı yönde aynalanır.
          const mirror = x < 0 === (o.side === "home") ? 1 : -1;
          z += mirror * stepOffset(a.sideStep, t) * (1 - (a.keeperPlan?.reachShare ?? 0));
        }
      }
      // Uçan kaleci düştüğü yerde kalkar, kayıttaki yerine sonra yürür (keeper-rise.ts).
      const fallen = keeper ? lastDive(o.actions, o.side, t) : undefined;
      let walking = false;
      if (fallen?.saveOrigin) {
        const spot = landing(fallen);
        const from = keeperYaw(x);
        const hit = fallen.t + ACTION_LEAD[fallen.kind];
        const age = t - hit;
        const mirror = x < 0 === (o.side === "home") ? 1 : -1;
        const step = fallen.sideStep
          ? mirror * stepOffset(fallen.sideStep, hit) * (1 - (fallen.keeperPlan?.reachShare ?? 0))
          : 0;
        const base = { x: fallen.saveOrigin.x, z: fallen.saveOrigin.z + step };
        walking = age >= fallen.riseBy!;
        const dx = spot.x * Math.cos(from) + spot.z * Math.sin(from);
        const dz = spot.z * Math.cos(from) - spot.x * Math.sin(from);
        if (walking) {
          const far = Math.hypot(base.x + dx - x, base.z + dz - z);
          const back = smooth(0, walkBack(far), age - fallen.riseBy!);
          x = base.x + dx + (x - base.x - dx) * back;
          z = base.z + dz + (z - base.z - dz) * back;
          // Gövdenin payı ayaktaki konuma geçer; bu bir adım değildir.
          if (!walked) last.set(last.x + dx, last.y + dz);
        } else {
          x = base.x;
          z = base.z;
        }
      }
      walked = walking;
      const cadence = style?.cadence ?? 0.96 + (variant % 11) * 0.008;
      const fatigue = 1 - smooth(48, 94, condition);
      const moved = Number.isNaN(last.x) ? 0 : Math.hypot(x - last.x, z - last.y);
      // Duran top için yeni konuma ışınlanmayı sprint sayma.
      const reset = snap || (dt > 0 && moved > Math.max(2, dt * 13));
      if (dt > 1e-4 && !reset) {
        anticipation += ((keeper ? 0 : cut) - anticipation) * (1 - Math.exp(-dt * 23));
        const measured = Math.min(10, moved / dt);
        const old = speed;
        const impulse = keeper ? 0 : Math.max(start, smooth(0.95, 3.7, measured - old));
        launch += (impulse - launch) * (1 - Math.exp(-dt * (impulse > launch ? 20 : 6)));
        // Erken yüklen, hız düştüğünde dizleri bir süre daha bükülü tut.
        const stop = keeper ? 0 : Math.max(brake, smooth(1.1, 3.6, old - measured));
        braking += (stop - braking) * (1 - Math.exp(-dt * (stop > braking ? 22 : 5)));
        speed += (measured - speed) * (1 - Math.exp(-dt * 7));
        // İlk adımda gecikmeli gövde hızını kullanmak ayakların hızla patinaj yapmasına yol açar.
        // İlk birkaç adım ve frenleme adımları kısa ve sık olur.
        const burst = smooth(0.35, 2.8, Math.abs(measured - old));
        stride =
          (stride +
            (moved * cadence) /
              (strideLength(measured) *
                (1 -
                  0.14 * Math.max(burst, launch) -
                  0.095 * braking -
                  0.15 * Math.abs(anticipation) -
                  0.075 * fatigue -
                  (cue?.kind === "carry" ? 0.06 * cue.weight : 0)))) %
          1;
        const before = heading;
        if (moved > 1e-4) {
          const direction = Math.atan2(x - last.x, z - last.y);
          heading = old < 0.6 ? direction : turn(heading, direction, 1 - Math.exp(-dt * 16));
        }
        const k = 1 - Math.exp(-dt * 9);
        acceleration += (THREE.MathUtils.clamp((speed - old) / dt, -7, 7) - acceleration) * k;
        const lateral = old < 0.6 ? 0 : (speed * (turn(before, heading, 1) - before)) / dt;
        bank += (THREE.MathUtils.clamp(Math.atan(lateral / 9.81), -0.32, 0.32) - bank) * k;
      } else if (reset) {
        speed = acceleration = bank = anticipation = braking = launch = 0;
        heading = 0;
        stride = initialStride;
        gaze = 0;
      }
      const ballDist = Math.hypot(ball.x - x, ball.z - z);
      // Savunma duruşu vuruş, düşüş ve hava topuyla çakışmaz.
      if (keeper || step || aerial || set) guard = undefined;
      const guarded = guard?.weight ?? 0;
      // Koşarken koştuğu yöne, dururken topa bakar. Kaleci hızlı koşmuyorsa hep topa bakar (yana
      // ve geri adım alır, sırtını dönmez); sekiz yönlü koşu varsa oyuncular da orta hıza kadar
      // topa bakarak koşar (geri geri, yana).
      let want = yaw;
      const facing = Math.atan2(ball.x - x, ball.z - z);
      const retreat =
        !keeper &&
        !directional &&
        defending &&
        !cue &&
        ballDist < 17 &&
        ballDist > 0.8 &&
        Math.cos(heading - facing) < 0.4;
      if (reset) {
        jockeyFacing = false;
        jockeyPhase = initialStride;
        jockeyWeight = 0;
      } else if (dt > 0) {
        // Kısa adım döngüsünü kat edilen yola kilitle.
        jockeyPhase = (jockeyPhase + moved / (1.6 + speed * 0.24)) % 1;
        const target = set?.back
          ? 1
          : retreat && !guard
            ? (1 - smooth(3.4, 4.8, speed)) * (1 - smooth(13, 17, ballDist))
            : 0;
        jockeyWeight += (target - jockeyWeight) * (1 - Math.exp(-dt * 9));
        if (jockeyWeight > 0.56) jockeyFacing = true;
        if (jockeyWeight < 0.32) jockeyFacing = false;
      }
      const threshold = keeper ? KEEPER_FACE_BALL_SPEED : directional ? FACE_BALL_MAX_SPEED : 0.95;
      // Topa dönme ve sprint eşiğini ayır. Ufak hız değişimlerinde omuzlar
      // her adımda 180 derece dönmesin. Duraklatma da yönü değiştirmesin.
      const margin = directional || keeper ? 0.45 : 0.28;
      if (reset) trackingBall = true;
      else if (speed > threshold + margin) trackingBall = false;
      else if (speed < threshold - margin) trackingBall = true;
      if (!trackingBall && !jockeyFacing) want = heading + anticipation * (0.43 + 0.41 * braking);
      else if (ballDist > 0.5) want = turn(facing, heading, braking);
      last.set(x, z);

      const manual = (kind: ActionKind) =>
        defs[kind].manual || (kind === "volley" && !shots.has("volley"));
      const lasts = (a: ClipAction) =>
        (a.riseBy !== undefined ? ACTION_LEAD[a.kind] + a.riseBy : a.duration) ??
        (fullSwing(a)
          ? ACTION_LEAD[a.kind] + 0.48
          : manual(a.kind)
            ? ACTION_LEAD[a.kind] + 0.36
            : defs[a.kind].duration);
      const begins = (a: ClipAction) =>
        fullSwing(a) && a.kind === "kickLong"
          ? a.t + ACTION_LEAD.kickLong - 0.56
          : a.riseBy !== undefined
            ? Math.min(a.t, a.reactAt ?? a.t)
            : a.t;
      let act = o.actions.find(
        (a) =>
          !a.passedKeeper &&
          a.side === o.side &&
          a.slot === o.slot &&
          t >= begins(a) &&
          t < a.t + lasts(a),
      );
      // Yerdeki kaleci ayağa kalkmadan topu oyuna sokmaz.
      if (fallen && !walking) act = fallen;
      // Önceki düşüş klibi ikinci vuruşu perdelemesin. Geçişi maç
      // saatinden hesapla, geri sarınca önceki pozun belleğine ihtiyaç yok.
      if (keeper && act?.kind === "keeperDirect") {
        const save = o.actions.find(
          (a) => a.side === o.side && a.slot === 0 && a.reach && t >= a.t && t < a.t + lasts(a),
        );
        if (save) act = save;
      }
      const previous = act;
      if (keeper && previous?.reboundShot !== undefined) {
        const next = o.actions.find(
          (a) =>
            a.shotSeq === previous.reboundShot &&
            a.side === o.side &&
            a.slot === o.slot &&
            t >= (a.reactAt ?? a.t) &&
            t < a.t + lasts(a),
        );
        if (next) act = next;
      }
      // Şut öncesindeki kontrol klibi destek adımını gizlemesin.
      if (!keeper && act && !fullSwing(act) && (act.kind === "receive" || manual(act.kind))) {
        act =
          o.actions.find(
            (a) =>
              fullSwing(a) &&
              a.side === o.side &&
              a.slot === o.slot &&
              t >= begins(a) &&
              t < a.t + lasts(a),
          ) ?? act;
      }
      if (act?.kind === "receive") {
        act =
          o.actions.find(
            (a) =>
              a.stance &&
              a.side === o.side &&
              a.slot === o.slot &&
              t >= begins(a) &&
              t < a.t + lasts(a),
          ) ?? act;
      }
      // Genel karşılama klibi yerine kayıttaki gerçek ayak temasını izle.
      if (
        act?.kind === "receive" &&
        (cue?.kind === "control" || cue?.kind === "cut" || cue?.kind === "carry")
      )
        act = undefined;
      if (
        set &&
        (act?.kind === "throwIn" ||
          act?.kind === "receive" ||
          set.kind === "claim" ||
          set.kind === "chest")
      )
        act = undefined;
      const walk =
        step && step.steps?.pose && (!act || act === step.action || act.kind === "receive")
          ? step
          : undefined;
      if (walk) cue = undefined;
      const strikePhase = act && (act.target || act.stance) ? t - act.t - ACTION_LEAD[act.kind] : 0;
      const def = act ? defs[act.kind] : null;
      if (!act || snap) diveStart = undefined;
      // Kısaltılmış harekette (ör. aut öncesi topu koyma) animasyon hızlanır.
      let el =
        act && def
          ? act.riseBy !== undefined
            ? diveClock(t - act.t, ACTION_LEAD[act.kind])
            : (t - act.t) * (def.duration / lasts(act))
          : 0;
      if (act?.reactAt !== undefined) {
        const lead = ACTION_LEAD[act.kind];
        const hit = act.t + lead;
        if (t < hit) el = (lead * Math.max(0, t - act.reactAt)) / (hit - act.reactAt);
      }
      const dur = def ? def.duration : 1;
      // Hareketlerde topa döner; sevinçte, yere düşüp kalkarken yön sabit.
      if (act && !FIXED_YAW.has(act.kind) && ballDist > 0.5)
        want = Math.atan2(ball.x - x, ball.z - z);
      if (act?.toward && !KEEPER_FACES_FIELD.has(act.kind))
        want = Math.atan2(act.toward.x - x, act.toward.z - z);
      if (act && FIXED_YAW.has(act.kind) && act.kind !== "celebrate") want = yaw;
      // Kaleci hareketleri sahaya döner; topun hangi yanında olduğu uçuşun yönünü seçer.
      if (act && KEEPER_FACES_FIELD.has(act.kind)) {
        want = keeperYaw(x);
        if (diveStart !== act.t) {
          diveStart = act.t;
          const side = act.keeperPlan?.side ?? act.reach?.side;
          diveSide = side ? (side > 0 ? "Left" : "Right") : diveSideOf(x, z, act.toward ?? ball);
        }
      }
      if (cue && cue.kind !== "carry" && !act && !keeper)
        want = turn(want, cue.yaw + (cue.open ?? 0), cue.weight);
      if (act) guard = undefined;
      else if (guard) want = turn(want, guard.yaw, guarded);
      if (act?.stance) {
        const plant = fullSwing(act) ? -0.18 : -0.09;
        want =
          act.stance.yaw +
          (act.pass?.body ?? 0) +
          act.stance.approach * (1 - smooth(fullSwing(act) ? -0.49 : -0.23, plant, strikePhase));
      }
      if (reset) yaw = want;
      else if (guarded > 0.35 && !act && (!cue || cue.kind === "press"))
        // Karşılayan savunmacı koştuğu yöne değil rakibe dönüktür, geri geri ve yana kapatır.
        yaw = turn(yaw, want, 1 - Math.exp(-Math.max(0, dt) * 7));
      else if (act || (cue && cue.kind !== "carry") || keeper)
        yaw = turn(yaw, want, 1 - Math.exp(-Math.max(0, dt) * (act?.toward || cue ? 18 : 8)));
      else {
        // Dış tabana yüklenirken kalça dönüşe izin verir. Serbest sprintte
        // dönüş sınırı korunur. Kısa ilk adımda koşu yönüne daha erken açıl.
        const plant = Math.abs(anticipation) * (0.55 + 0.45 * braking);
        if (speed > 0.6 && !jockeyFacing && trackingBall)
          want = turn(want, heading + anticipation * 0.38, Math.max(plant, launch * 0.78));
        yaw = runningYaw(yaw, want, speed * (1 - 0.78 * plant), dt);
      }
      if (keeper && act?.reach) yaw = turn(yaw, keeperYaw(x), smooth(0, 0.22, el));
      if (act?.stance)
        yaw = turn(
          yaw,
          want,
          smooth(fullSwing(act) ? -0.39 : -0.21, fullSwing(act) ? -0.21 : -0.11, strikePhase),
        );
      if (walk) yaw = turn(yaw, walk.heading, walk.steps.pose);
      if (aerial) yaw = turn(yaw, aerial.yaw, aerial.weight);
      if (set && !act) yaw = turn(yaw, set.yaw, set.turn);
      appearance.updateExpression(
        t,
        speed,
        fatigue,
        ballDist,
        Math.atan2(ball.x - x, ball.z - z) - yaw,
        Math.atan2(ball.y - 1.62, Math.max(1, ballDist)),
        act?.kind,
        act ? (t - act.t) / lasts(act) : 0,
        stride,
      );
      g.rotation.y = yaw;
      g.position.set(x, 0, z);

      // Paket modelindeki "dive" bir takla. Kaleciyi bunun yerine hazır duruştan
      // hedefe uzat. Temas planı olmayan olaylarda özel klipleri koru.
      const proceduralSave =
        keeper &&
        act &&
        def?.clip &&
        (act.nearMiss ||
          act.keeperPlan ||
          act.kind === "concede" ||
          pick(act)(def.clip) === "dive" ||
          act.regrip ||
          act.reboundShot !== undefined ||
          act.followUp);
      // Top kornere giderken yeni hazır pozisyonun koordinatları hemen
      // ilerlemeye başlar. Önkol yerdeyken kaleciyi çimde sürükleme.
      const recovery =
        keeper && (!act || proceduralSave)
          ? o.actions.find((a) => {
              const age = t - a.t - ACTION_LEAD.dive;
              return (
                a.side === o.side &&
                a.slot === o.slot &&
                a.kind === "dive" &&
                a.saveOrigin &&
                (a.reach?.lateral ?? 0) >= 0.65 &&
                a.reboundShot === undefined &&
                a.riseBy === undefined &&
                (!act || act === a) &&
                (a.nearMiss || a.keeperPlan || pick(a)(defs.dive.clip ?? "dive") === "dive") &&
                age >= 0 &&
                age < 1.67
              );
            })
          : undefined;
      const recoveryAge = recovery ? t - recovery.t - ACTION_LEAD.dive : 0;
      if (recovery?.saveOrigin) {
        const dx = recovery.saveOrigin.x - x,
          dz = recovery.saveOrigin.z - z;
        const hold =
          (1 - smooth(0.48, 1.67, recoveryAge)) *
          Math.min(1, 2.15 / Math.max(0.001, Math.hypot(dx, dz)));
        g.position.x += dx * hold;
        g.position.z += dz * hold;
      }
      const playing =
        act && def && !proceduralSave && !fullSwing(act) && !act.air?.striker && !manual(act.kind)
          ? shotWeights(act.kind, el, pick(act), def)
          : [];
      const shotW = playing.reduce((sum, w) => sum + w.weight, 0);
      if (readyAction) {
        const target = proceduralSave
          ? 1
          : Math.max(
              recovery ? 1 - smooth(1.08, 1.67, recoveryAge) : 0,
              keeperReadyWeight(speed, ballDist),
            );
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
      for (let i = 0; i < loco.length; i++) {
        const l = loco[i]!;
        const prev = loco[i - 1];
        const next = loco[i + 1];
        if (prev && s >= prev.speed && s <= l.speed)
          locoW[i] = (s - prev.speed) / (l.speed - prev.speed);
        else if (next && s >= l.speed && s < next.speed)
          locoW[i] = 1 - (s - l.speed) / (next.speed - l.speed);
        else locoW[i] = !next && s >= l.speed ? 1 : 0;
      }
      // Sekiz yönlü koşu: hareketin (koşan kısmı) ileri payı koşu animasyonlarında, kalanı yana
      // ve geriye koşularda. Kalecinin hazır duruşu ikisinden de pay alır.
      const rest = (1 - shotW) * (1 - ready);
      let fwd = 1;
      if (directional) {
        const dw = dirWeights(heading - yaw);
        fwd = dw[0]!;
        const movingW = 1 - locoW[0]!;
        for (let i = 1; i < dirs.length; i++) {
          const a = dirs[i]!.action;
          if (!a) continue;
          a.setEffectiveWeight(movingW * dw[i]! * rest);
          a.timeScale = Math.min(1.5, Math.max(0.6, s / DIR_SPEED));
        }
      }
      if (alert) {
        const target = keeper ? 0 : 1 - smooth(8, 17, ballDist);
        alertness = reset
          ? target
          : alertness + (target - alertness) * (1 - Math.exp(-Math.max(0, dt) * 3));
        alert.setEffectiveWeight(locoW[0]! * alertness * rest);
      }
      for (let i = 0; i < loco.length; i++) {
        const l = loco[i]!;
        l.action?.setEffectiveWeight(locoW[i]! * (i === 0 ? 1 - alertness : fwd) * rest);
        if (l.action && l.speed > 0) {
          if (nativeStride) {
            l.action.timeScale = 0;
            l.action.time = stride * l.action.getClip().duration;
          } else l.action.timeScale = Math.min(1.5, Math.max(0.6, s / l.speed));
        }
      }
      // Elle verilen açılar (vuruş, itme) önceki karede eklendiyse geri alınır: karışım kemiği
      // yalnızca değeri değişince yeniden yazar (durunca yazmaz), yoksa açı kare kare birikir.
      for (const o of posed) o.bone.rotateX(-o.angle);
      posed.length = 0;
      const pose = (bone: THREE.Object3D, angle: number) => {
        bone.rotateX(angle);
        posed.push({ bone, angle });
      };
      football.clear();
      mixer.update(snap ? 0 : Math.max(0, dt));

      const strideCue = !cue || cue.kind === "carry" || cue.kind === "press";
      const bracing =
        cue?.kind === "brace" ||
        cue?.kind === "stumble" ||
        cue?.kind === "lunge" ||
        cue?.kind === "wrongfoot" ||
        !!cue?.trap;
      if (reset || keeper || act || (!strideCue && !bracing)) football.releaseFoot();
      posture.update(
        t,
        dt,
        reset,
        yaw,
        speed,
        ballDist,
        fatigue,
        defending,
        keeper,
        !act && !cue && !step && !aerial && !recovery,
        inPossession,
      );
      if (!keeper && !act) {
        if (cue && !strideCue) {
          if (!cue.high) football.duel(cue);
          if (bracing) football.braceFeet(speed);
        } else {
          // Ortadan önce başını kaldırıp ceza sahasına bakar, son adımda topa döner.
          const aim = step && step.action?.loft && step.phase !== undefined ? step.action : null;
          const scan =
            aim && step && step.phase !== undefined
              ? smooth(-1.25, -1, step.phase) * (1 - smooth(-0.7, -0.5, step.phase))
              : 0;
          const watch = ballDist > 1 ? turn(yaw, Math.atan2(ball.x - x, ball.z - z), 1) - yaw : 0;
          const glance = aim?.stance
            ? THREE.MathUtils.lerp(watch, turn(yaw, aim.stance.yaw, 1) - yaw, scan)
            : watch;
          gaze +=
            (THREE.MathUtils.clamp(glance, -0.58, 0.58) - gaze) *
            (1 - Math.exp(-Math.max(0, dt) * 8));
          football.run(
            speed,
            acceleration,
            bank,
            stride,
            gaze,
            fwd * (1 - jockeyWeight),
            fatigue,
            cue?.kind === "carry" ? cue.weight : 0,
            style,
            anticipation,
            braking,
            Math.sin(t * (2.25 + initialStride * 0.4) + initialStride * 2 * Math.PI),
            THREE.MathUtils.lerp(
              THREE.MathUtils.clamp(
                Math.atan2(ball.y - 1.62, Math.max(1, ballDist)) * 0.42,
                -0.24,
                0.36,
              ),
              0.14,
              scan,
            ),
            nativeStride ? cadence : 0,
            launch,
          );
          football.jockey(jockeyPhase, speed, heading - yaw, jockeyWeight);
          if (!cue) {
            football.offBall(posture, stride, gaze, fatigue);
            if (!step && !aerial && ballDist > 2.5)
              football.checkRun(
                speed,
                launch,
                braking,
                anticipation,
                glance,
                ballDist,
                inPossession,
                defending,
              );
          }
        }
        // Pastan önce hedefi tarar, vurduktan sonra topu izler.
        const pass =
          (!cue || cue.kind === "carry") &&
          o.actions.find(
            (a) =>
              a.pass &&
              a.stance &&
              a.preparation &&
              a.side === o.side &&
              a.slot === o.slot &&
              Math.abs(t - a.preparation.release - 0.2) < 1.4,
          );
        if (pass && pass.stance && pass.preparation) {
          const phase = t - pass.preparation.release;
          const { scan, follow } = passGlance(phase);
          const show = pass.pass?.point
            ? smooth(0.36, 0.6, phase) * (1 - smooth(1, 1.4, phase))
            : 0;
          football.pass.look(
            turn(yaw, pass.stance.yaw, 1) - yaw,
            Math.max(scan, follow) * (1 - smooth(6, 8.5, speed)),
            show * (1 - smooth(4.5, 7, speed)),
          );
        }
        if (!cue || cue.kind === "press") football.guard(guard, x, z, yaw, t, dt, reset);
        if (cue?.pressure) football.pressure(cue.pressure, yaw);
      }
      if (act?.kind === "wallJump") {
        const p = THREE.MathUtils.clamp((el - 0.12) / (WALL_JUMP_SECONDS - 0.24), 0, 1);
        const pose = wallPose(act.variant ?? o.slot);
        football.cheer(
          { ...pose, hop: pose.hop * 4 * p * (1 - p) },
          smooth(0, 0.1, el) * (1 - smooth(dur - 0.16, dur, el)),
        );
      } else if (act?.kind === "celebrate") {
        const cheer = act.cheer ?? scorerCheer(act.variant ?? 0);
        // Koşarak gelen oyuncu durunca sevinir.
        const w =
          smooth(0, 0.3, el) *
          (1 - smooth(dur - 0.35, dur, el)) *
          (cheer === "rally" ? 1 - smooth(3, 7, speed) : 1 - smooth(1.2, 3, speed));
        football.cheer(cheerPose(cheer, el, (variant * 0.29) % 1), w);
      }
      if (aerial?.weight) football.aerial(aerial);
      else if (walk) {
        football.drive(walk.action, walk.phase, style, fatigue);
        football.approach(walk.action, walk.phase, walk.steps);
      } else if (act?.target || act?.stance) {
        if (fullSwing(act)) football.drive(act, strikePhase, style, fatigue);
        else {
          football.kick(act.kind, t - act.t, lasts(act), act.kick);
          football.pass.body(act, strikePhase);
        }
        const stance = act.stance;
        const foot = act.kick?.foot ?? -1;
        const support = toes[foot === 1 ? 1 : 0];
        if (stance && support) {
          // Topun arkasında ve yanında seçilen basış noktası, kayıtlı
          // oyuncu merkezi hareket etse de yük aktarımı boyunca sabittir.
          const pin =
            smooth(
              begins(act) - act.t - ACTION_LEAD[act.kind],
              fullSwing(act) ? -0.19 : -0.093,
              strikePhase,
            ) *
            (1 - smooth(fullSwing(act) ? 0.14 : 0.06, fullSwing(act) ? 0.48 : 0.36, strikePhase));
          const axis = stance.yaw + (act.pass?.frame ?? 0);
          const sin = Math.sin(axis),
            cos = Math.cos(axis);
          support.getWorldPosition(boot);
          const inside = act.kick?.pass || act.passTarget !== undefined;
          const style = act.technique ?? (act.pass && PASS_STYLES[act.pass.kind]);
          const back = style?.plantBack ?? (inside ? 0.025 : 0.19),
            across = foot * (style?.plantWidth ?? (inside ? 0.26 : 0.29));
          g.position.x += pin * (stance.x - back * sin - across * cos - boot.x);
          g.position.z += pin * (stance.z - back * cos + across * sin - boot.z);
          football.meetBall(act, strikePhase);
        }
      } else if (act && manual(act.kind)) football.kick(act.kind, t - act.t, lasts(act), act.kick);
      if (keeper && !act) {
        const incoming = o.actions.find(
          (a) =>
            a.side === o.side &&
            a.slot === o.slot &&
            a.closeDown &&
            t >= a.closeDown.release - (a.closeDown.lead ?? 0.62) &&
            t < a.t,
        );
        if (incoming?.closeDown) {
          const { release, step } = incoming.closeDown;
          football.closeDown(
            smooth(release - (incoming.closeDown.lead ?? 0.62), Math.min(release, incoming.t), t),
            step,
          );
        } else {
          football.setKeeper(posture.ready, t, initialStride, facing - yaw, ball.y, ballDist);
          if (!directional) football.shuffle(stride, speed, Math.sin(heading - yaw), ready);
          const shot = o.actions.find(
            (a) =>
              a.side === o.side &&
              a.slot === o.slot &&
              !a.passedKeeper &&
              a.read?.preload &&
              t >= a.read.trackAt &&
              t < a.t,
          );
          if (shot?.read) {
            const weight = smooth(Math.max(shot.read.trackAt, shot.t - 0.34), shot.t, t);
            football.trackShot(shot.read, shot.reach?.side ?? 0, weight);
          }
        }
      }
      if (act && proceduralSave) {
        // Yan toplarda uzanma, gövdeye gelenlerde topun yüksekliğine göre sıçrama veya çökme.
        const transition =
          previous && previous !== act
            ? smooth(act.reactAt ?? act.t, act.t + ACTION_LEAD[act.kind], t)
            : 1;
        if (previous && transition < 1) {
          football.save(
            previous.kind,
            t - previous.t,
            lasts(previous),
            previous.reach?.side || 1,
            previous.reach?.lateral ?? 1.5,
            previous.reach?.height ?? 1,
            previous.fingertip,
            previous.closeDown?.step,
            previous.regrip,
            previous.read,
            previous.followUp,
            previous.keeperPlan,
          );
          football.captureSave();
        }
        football.save(
          act.kind,
          el,
          act.riseBy === undefined ? dur : Infinity,
          act.reach?.side ?? (diveSide === "Left" ? 1 : -1),
          act.reach?.lateral ?? (act.kind === "concede" ? 0 : 1.5),
          act.reach?.interceptHeight ?? act.reach?.height ?? 1,
          act.fingertip,
          act.closeDown?.step,
          act.regrip,
          act.read,
          act.followUp,
          act.keeperPlan,
          ball3(act, t),
          act.missMove,
        );
        const rising =
          act.riseBy === undefined
            ? 0
            : riseProgress(t - act.t - ACTION_LEAD[act.kind], act.riseBy);
        if (rising) {
          const spot = landing(act);
          football.captureSave();
          football.standUp(rising, spot.side, spot.x, spot.z, !act.parry && act.kind !== "concede");
        }
        if (act.closeDown?.hold) {
          const age = el - ACTION_LEAD[act.kind];
          body.position.z +=
            act.closeDown.hold *
            smooth(0, ACTION_LEAD[act.kind], el) *
            (1 - smooth(0.16, 0.76, age));
        }
        if (transition < 1) football.blendSave(transition);
      }
      if (recovery && recoveryAge > 0.77) football.recover(recoveryAge, recovery.reach?.side || 1);
      if (keeper && !recovery && (!act || act.flight || act.kind === "keeperDirect")) {
        const shot = o.actions.find(
          (a) =>
            a.side === o.side &&
            a.slot === 0 &&
            a.flight &&
            !a.followUp &&
            !a.passedKeeper &&
            t >= a.flight.release - 1.9 &&
            t < (a.reactAt ?? a.flight.release + 0.12),
        );
        if (shot?.flight) {
          const age = t - shot.flight.release;
          const penalty = o.actions.some(
            (a) => a.kind === "penaltyKick" && a.variant === shot.shotSeq,
          );
          const start = penalty ? -1.9 : -0.48;
          const weight =
            smooth(start, start + 0.21, age) *
            (1 -
              smooth(
                0.01,
                Math.max(0.03, (shot.reactAt ?? shot.flight.release + 0.12) - shot.flight.release),
                age,
              ));
          football.splitStep(age, penalty, weight);
        }
      }
      const conceded =
        keeper && !act && !recovery
          ? o.actions.find(
              (a) =>
                a.kind === "concede" &&
                a.side === o.side &&
                a.lineAt !== undefined &&
                t > a.lineAt + 0.78 &&
                t < a.lineAt + 3.18,
            )
          : undefined;
      if (conceded?.lineAt !== undefined) {
        const variety = ((conceded.variant ?? 0) + Math.floor(conceded.lineAt / 0.7)) % 3;
        football.afterGoal(t - conceded.lineAt, variety, conceded.reach?.side || 1);
      } else if (set && !act && !recovery) {
        if (set.kind === "leap") football.aerial(leapStep(set));
        else football.setPlay(set);
      } else if (gesture && !act && !step && !aerial && !cue && !recovery) {
        football.signal(gesture, turn(yaw, facing, 1) - yaw, speed);
      }
      contact.launch = undefined;
      contact.weight = 0;
      contact.grip = false;
      contact.held = false;
      const rolling = contact.carrying && !reset;
      contact.carrying = false;
      if (cue?.high && !act && !keeper && !aerial && !walk) {
        contact.weight = football.cushionBall(cue, contact.point, yaw);
      } else if (cue && !act && !keeper && cue.kind === "carry") {
        const pressure = cue.pressure;
        const load = pressure?.load ?? 0;
        const { side, reach, touch } = dribbleStep(
          stride,
          speed,
          cue.foot,
          load,
          braking,
          anticipation,
        );
        const toe = toes[side >= 0 ? 0 : 1];
        if (toe) {
          const sin = Math.sin(yaw),
            cos = Math.cos(yaw);
          toe.getWorldPosition(boot);
          const lock =
            1 - smooth(0.12, 0.85, speed) * (1 - touch * (1 - smooth(0.17, 0.34, boot.y)));
          const dx = boot.x - x,
            dz = boot.z - z;
          let ahead = THREE.MathUtils.lerp(reach, Math.max(0.29, sin * dx + cos * dz + 0.17), lock);
          let across = THREE.MathUtils.lerp(
            0.218 * side + 0.235 * anticipation,
            cos * dx - sin * dz + 0.022 * side,
            lock,
          );
          // Baskı altındayken serbest top rakibin ters tarafına açılır.
          if (pressure) across -= 0.21 * load * (1 - lock) * (pressure.x * cos - pressure.z * sin);
          // Basan ayak geriye giderken top geri sarılmasın. Yeni dokunuşa
          // kadar ileri hızı ve yanal düzeltmeyi kat edilen yola göre sınırla.
          if (rolling) {
            const bx = contact.point.x - x,
              bz = contact.point.z - z;
            const along = bx * sin + bz * cos,
              lateral = bx * cos - bz * sin;
            const distance = Math.min(moved, 10 * dt);
            ahead = THREE.MathUtils.clamp(
              ahead,
              along + 0.24 * distance - 0.14 * dt,
              along + 1.98 * distance + 0.62 * dt,
            );
            const width = (1.1 + 0.26 * speed) * dt;
            across = THREE.MathUtils.clamp(across, lateral - width, lateral + width);
          }
          // Keskin dönüşte eski yön topu oyuncunun arkasına taşımasın.
          ahead = THREE.MathUtils.clamp(ahead, 0.25, 1.55);
          across = THREE.MathUtils.clamp(across, -0.48, 0.48);
          // Küçük sekme yalnız açık alanda, iki dokunuşun arasında oluşur.
          const skip =
            0.077 * smooth(3.6, 7.7, speed) * (1 - load) * (1 - touch) * smooth(0.68, 1.26, ahead);
          contact.point.set(
            x + sin * ahead + cos * across,
            ball.y + skip,
            z + cos * ahead - sin * across,
          );
          contact.weight = cue.weight;
          const strength = touch * cue.weight * smooth(0.6, 1.8, speed);
          if (o.preciseFeet) {
            tap = smooth(0, 0.88, strength);
            tapSide = side >= 0 ? 1 : -1;
            tapLoad = load;
          } else football.tapBall(contact.point, yaw, side >= 0 ? 1 : -1, strength, load);
          football.stopBall(
            contact.point,
            side >= 0 ? 1 : -1,
            cue.weight * smooth(0.2, 0.64, braking) * (1 - smooth(0.3, 1.15, speed)) * (1 - load),
          );
          contact.carrying = true;
        }
      } else if (cue?.trap && !act && !keeper && football.receive(cue, ball, o.preciseFeet)) {
        // Alıcı ayağını topa götürdü. Eski burun düzeltmesi ikinci kez çekmesin.
        contact.weight = 0;
      } else if (
        cue &&
        !cue.miss &&
        !act &&
        !keeper &&
        ["control", "cut", "slide", "poke"].includes(cue.kind)
      ) {
        if (cue.kind === "poke" || cue.kind === "slide") football.pokeBall(cue, ball, yaw);
        const toe = toes[cue.foot === 1 ? 0 : 1];
        if (toe) {
          toe.getWorldPosition(contact.point);
          contact.point.x += Math.sin(yaw) * 0.12;
          contact.point.z += Math.cos(yaw) * 0.12;
          contact.point.y = ball.y;
          contact.weight =
            cue.weight * smooth(-0.14, -0.02, cue.elapsed) * (1 - smooth(0.03, 0.19, cue.elapsed));
        }
      }
      if (act && (manual(act.kind) || proceduralSave)) {
        const phase = t - act.t - ACTION_LEAD[act.kind];
        // Tuttuğu top, kaleci ayağa kalkana dek kollarındadır.
        const holds = act.riseBy !== undefined && !act.parry ? act.riseBy : 0;
        contact.grip = holds > 0;
        if (
          proceduralSave &&
          !act.nearMiss &&
          act.kind !== "concede" &&
          (act.kind !== "keeperBlock" || act.keeperPlan) &&
          hands[0] &&
          hands[1] &&
          t >= (act.reactAt ?? act.t) &&
          phase > -0.18 &&
          phase < Math.max(0.81, holds)
        ) {
          const left = diveSide === "Left";
          const wrist = left ? hands[0] : hands[1];
          const tip = act.fingertip && tips[left ? 0 : 1];
          wrist.getWorldPosition(contact.point);
          if (tip) {
            tip.getWorldPosition(otherHand);
            // Topun merkezini eldivenin 9 cm dışında tut.
            contact.point.sub(otherHand).normalize().multiplyScalar(-0.09).add(otherHand);
          }
          const style = act.keeperPlan?.style;
          const foot = style === "split" && toes[left ? 0 : 1];
          const two = style
            ? style !== "tip" && style !== "palm"
            : act.kind === "catch" || (act.reach?.lateral ?? 1) < 0.65;
          if (two) {
            (left ? hands[1] : hands[0]).getWorldPosition(otherHand);
            contact.held = !act.parry && phase >= 0;
            contact.point.lerp(otherHand, 0.5);
            if (act.regrip && phase > 0 && phase < 0.19) {
              // Eldiven arasından kaçan topa kısa bir ileri sekme ver.
              const rebound = 0.16 * Math.sin((Math.PI * phase) / 0.19);
              contact.point.x += rebound * Math.sin(yaw);
              contact.point.z += rebound * Math.cos(yaw);
              contact.point.y += 4.905 * phase * (0.19 - phase);
            }
            contact.point.x += 0.065 * Math.sin(yaw);
            contact.point.z += 0.065 * Math.cos(yaw);
          }
          if (foot && phase < 0.34) {
            // Topa önce krampon değer. Kontrol edilen kurtarışta top
            // bir kez seker ve iki el arasında söner, yeni olay üretme.
            foot.getWorldPosition(otherHand);
            otherHand.y = Math.max(0.13, otherHand.y + 0.083);
            otherHand.x += 0.09 * Math.sin(yaw);
            otherHand.z += 0.09 * Math.cos(yaw);
            const u = THREE.MathUtils.clamp(phase / 0.34, 0, 1);
            contact.point.lerp(otherHand, 1 - u);
            contact.point.y += 0.56 * u * (1 - u);
            contact.held = !act.parry && phase > 0.12;
          }
          const gather = act.parry
            ? smooth(0, tip ? 0.055 : 0.1, phase)
            : holds
              ? smooth(holds - 0.3, holds, phase)
              : smooth(0.37, 0.81, phase);
          contact.weight = smooth(foot ? -0.075 : -0.12, 0, phase) * (1 - gather);
        } else if (
          !act.air?.striker &&
          !act.stance &&
          manual(act.kind) &&
          phase > -0.12 &&
          phase < 0.09
        ) {
          const toe = toes[act.kick?.foot === 1 ? 0 : 1];
          if (toe) {
            toe.getWorldPosition(contact.point);
            contact.point.x += 0.13 * Math.sin(yaw);
            contact.point.z += 0.13 * Math.cos(yaw);
            if (phase >= 0) contact.launch = act.launch;
            contact.weight =
              smooth(-0.12, 0, phase) * (1 - smooth(0, act.launch ? 0.09 : 0.025, phase));
          }
        }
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

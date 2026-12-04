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
 * Harekete karşılık gelen animasyon ve süresi (sn). Vuruş animasyonsuz: bacak elle döner.
 * `then`: hareketin `at` saniyesinde ikinci animasyona geçilir (yere yığılan, yatıp kalkar).
 * `alt`: `clip` yoksa oynayan yedek. Mixamo hareketleri (`public/3d/private/mixamo.json`, repoda
 * değil) yalnızca dosya varsa yüklenir; yoksa yedekler (zıplama, yuvarlanma) oynar.
 * `sided`: iki yönlü hareket; `clip` + `Left` / `Right` (kalecinin uçtuğu yan).
 */
const ONE_SHOT: Record<
  ActionKind,
  {
    clip: string | null;
    duration: number;
    alt?: string;
    sided?: boolean;
    then?: { clip: string; at: number };
  }
> = {
  kick: { clip: null, duration: 0.5 },
  header: { clip: "header", alt: "jump", duration: 1.1 },
  // Vole Mixamo'suz elle vuruş olur (aşağıda); rövaşata Mixamo'suz zıplama.
  volley: { clip: "volley", duration: 0.58 },
  bicycle: { clip: "bicycle", alt: "jump", duration: 1.8 },
  dive: { clip: "keeperDive", sided: true, alt: "dive", duration: 1.4 },
  catch: { clip: "keeperCatch", alt: "dive", duration: 1.2 },
  tackle: { clip: "tackle", duration: 0.83 },
  fall: { clip: "fall", duration: 0.83 },
  celebrate: { clip: "celebrate", duration: 2.5 },
  // Kavgada itme: animasyonsuz, kollar ve gövde elle (`shovePose`).
  shove: { clip: null, duration: 0.7 },
  // Kavgada yumruk (yalnızca doğrudan kırmızı gören başlatan) ve yumruğu yiyenin yere yığılması.
  punch: { clip: "punch", duration: 0.62 },
  knockdown: {
    clip: "knockdown",
    duration: KNOCKDOWN_SECONDS,
    then: { clip: "getup", at: KNOCKDOWN.fall + KNOCKDOWN.lie },
  },
};
/** İki animasyon arasındaki geçiş (sn): yatıştan kalkışa. */
const SEGMENT_FADE = 0.25;

/**
 * Hareketin `el` saniyesinde hangi animasyon hangi ağırlık ve zamanda oynar. Başta ve sonda
 * `FADE` ile koşuya karışır; `then` varsa iki animasyon arasında `SEGMENT_FADE` ile geçilir.
 */
export function shotWeights(
  kind: ActionKind,
  el: number,
  pick: (clip: string) => string = (c) => c,
): { clip: string; weight: number; time: number }[] {
  const s = ONE_SHOT[kind];
  if (!s.clip) return [];
  const clip = pick(s.clip);
  const edge = Math.max(0, Math.min(1, el / FADE, (s.duration - el) / FADE));
  if (!s.then || el < s.then.at) return edge > 0 ? [{ clip, weight: edge, time: el }] : [];
  const k = Math.min(1, (el - s.then.at) / SEGMENT_FADE);
  return [
    { clip, weight: edge * (1 - k), time: el },
    { clip: s.then.clip, weight: edge * k, time: el - s.then.at },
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
  const loco = LOCO.map((l) => ({ ...l, action: action(l.clip) }));
  const shots = new Map<string, THREE.AnimationAction>();
  for (const s of Object.values(ONE_SHOT)) {
    const sided = s.sided && s.clip ? [`${s.clip}Left`, `${s.clip}Right`] : [];
    for (const name of [s.clip, s.alt, s.then?.clip, ...sided]) {
      const a = name ? action(name) : null;
      if (a && name) {
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
        a.timeScale = 0; // zaman elle verilir (maç saatinden)
        shots.set(name, a);
      }
    }
  }
  const mine = o.actions.filter((a) => a.side === o.side && a.slot === o.slot);
  /** Uçuşun yanı, hareket başlarken bir kez seçilir (hareketin başlangıç anına göre). */
  const diveSide = new Map<number, "Left" | "Right">();
  /** Animasyon adı: varsa Mixamo hareketi (iki yönlüyse uçulan yan), yoksa yedeği. */
  const pick = (kind: ActionKind, at: number) => (clip: string) => {
    const s = ONE_SHOT[kind];
    if (s.sided) {
      const sidedName = `${clip}${diveSide.get(at) ?? "Left"}`;
      if (shots.has(sidedName)) return sidedName;
    } else if (shots.has(clip)) return clip;
    return s.alt ?? clip;
  };
  // Oyuncular aynı adımda yürümesin.
  mixer.setTime((variant % 10) * 0.13);

  let speed = 0;
  let yaw = 0;
  const last = new THREE.Vector2(NaN, NaN);

  return {
    group: g,
    update(x, z, t, dt, ball, snap) {
      const moved = Number.isNaN(last.x) ? 0 : Math.hypot(x - last.x, z - last.y);
      if (dt > 1e-4 && !snap) {
        const k = 1 - Math.exp(-dt * 4);
        speed += (moved / dt - speed) * k;
      } else if (snap) speed = 0;
      // Koşarken koştuğu yöne, dururken topa bakar.
      let want = yaw;
      if (speed > 0.8 && moved > 1e-4) want = Math.atan2(x - last.x, z - last.y);
      else if (Math.hypot(ball.x - x, ball.z - z) > 0.5) want = Math.atan2(ball.x - x, ball.z - z);
      last.set(x, z);

      const act = mine.find((a) => t >= a.t && t < a.t + ONE_SHOT[a.kind].duration);
      const el = act ? t - act.t : 0;
      const dur = act ? ONE_SHOT[act.kind].duration : 1;
      // Uçuş ve kaymada topa döner; sevinçte ve yerde yatarken yön sabit.
      if (act && act.kind !== "celebrate" && act.kind !== "knockdown")
        want = Math.atan2(ball.x - x, ball.z - z);
      if (act?.kind === "knockdown") want = yaw;
      // Kaleci (uçuş, tutma) sahaya döner; topun hangi yanında olduğu uçuşun yönünü seçer.
      if (act && (act.kind === "dive" || act.kind === "catch")) {
        want = keeperYaw(x);
        if (act.kind === "dive" && !diveSide.has(act.t))
          diveSide.set(act.t, diveSideOf(x, z, ball));
      }
      yaw = snap ? want : turn(yaw, want, 1 - Math.exp(-Math.max(0, dt) * 8));
      g.rotation.y = yaw;
      g.position.set(x, 0, z);

      const playing = act ? shotWeights(act.kind, el, pick(act.kind, act.t)) : [];
      const shotW = playing.reduce((sum, w) => sum + w.weight, 0);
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
        let w = 0;
        if (prev && s >= prev.speed && s <= l.speed) w = (s - prev.speed) / (l.speed - prev.speed);
        else if (next && s >= l.speed && s < next.speed)
          w = 1 - (s - l.speed) / (next.speed - l.speed);
        else if (!next && s >= l.speed) w = 1;
        l.action?.setEffectiveWeight(w * (1 - shotW));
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

      const manualKick = act?.kind === "kick" || (act?.kind === "volley" && !shots.has("volley"));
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

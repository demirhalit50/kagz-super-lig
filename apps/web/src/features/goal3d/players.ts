import type { KitPattern, Side } from "@kagz/shared";
import * as THREE from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { ActionKind, ClipAction } from "./clip";

/**
 * 3D tekrarın oyuncuları. Model varsa forma renginde iskeletli oyuncu ve animasyonlar; yoksa
 * kapsül. Hareketler maç saatine bağlıdır: ağır çekimde yavaşlar, durunca durur, aynı an hep
 * aynı görünür.
 */

export interface Kit {
  primary: string;
  secondary: string;
  pattern?: KitPattern;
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

/** Forma deseni gölgelendiricide: bağlanma pozundaki (metre) yere göre ana ya da ikinci renk. */
const KIT_GLSL = /* glsl */ `
uniform vec3 uPrimary;
uniform vec3 uSecondary;
uniform int uPattern;
varying vec3 vKitPos;
vec3 kitColor(vec3 p) {
  float s = 0.0;
  if (uPattern == 1) s = step(0.5, fract(p.x / 0.14 + 0.25));
  else if (uPattern == 2) s = step(0.5, fract(p.y / 0.14));
  else if (uPattern == 3) s = step(0.0, p.x);
  else if (uPattern == 4) s = step(abs(p.x + (p.y - 1.24) * 0.9), 0.06);
  else if (uPattern == 5) s = step(abs(p.y - 1.3), 0.055);
  return mix(uPrimary, uSecondary, s);
}
`;

function shirtMaterial(base: THREE.MeshStandardMaterial, kit: Kit, bind: THREE.Matrix4) {
  const m = base.clone();
  m.color.set(0xffffff);
  const uniforms = {
    uPrimary: { value: new THREE.Color(kit.primary) },
    uSecondary: { value: new THREE.Color(kit.secondary) },
    uPattern: { value: PATTERN_ID[kit.pattern ?? "plain"] },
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
/** Harekete karşılık gelen animasyon ve süresi (sn). Vuruş animasyonsuz: bacak elle döner. */
const ONE_SHOT: Record<ActionKind, { clip: string | null; duration: number }> = {
  kick: { clip: null, duration: 0.5 },
  header: { clip: "jump", duration: 1.1 },
  dive: { clip: "dive", duration: 1.4 },
  tackle: { clip: "tackle", duration: 0.83 },
  fall: { clip: "fall", duration: 0.83 },
  celebrate: { clip: "celebrate", duration: 2.5 },
};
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
  root.traverse((n) => {
    if (n.name === "thigh_r") thigh = n;
    if (n.name === "calf_r") calf = n;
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
      mat = shirtMaterial(base, o.kit, bind);
    } else {
      mat = base.clone();
      if (base.name === "shorts") mat.color.set(o.kit.secondary);
      else if (base.name === "socks") mat.color.set(o.kit.primary);
      else if (base.name === "skin") mat.color.set(skin);
      else if (base.name === "hair") mat.color.set(hair);
    }
    n.material = mat;
  });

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
    const a = s.clip ? action(s.clip) : null;
    if (a && s.clip) {
      a.setLoop(THREE.LoopOnce, 1);
      a.clampWhenFinished = true;
      a.timeScale = 0; // zaman elle verilir (maç saatinden)
      shots.set(s.clip, a);
    }
  }
  const mine = o.actions.filter((a) => a.side === o.side && a.slot === o.slot);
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
      const clip = act ? ONE_SHOT[act.kind].clip : null;
      // Uçuş ve kaymada topa döner; sevinçte yön sabit.
      if (act && act.kind !== "celebrate") want = Math.atan2(ball.x - x, ball.z - z);
      yaw = snap ? want : turn(yaw, want, 1 - Math.exp(-Math.max(0, dt) * 8));
      g.rotation.y = yaw;
      g.position.set(x, 0, z);

      const shotW = clip ? Math.min(1, el / FADE, (dur - el) / FADE) : 0;
      for (const [name, a] of shots) {
        const on = name === clip;
        a.setEffectiveWeight(on ? shotW : 0);
        if (on) a.time = el;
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
      mixer.update(snap ? 0 : Math.max(0, dt));

      if (act?.kind === "kick" && thigh && calf) {
        const p = kickPose(el / dur);
        (thigh as THREE.Object3D).rotateX(-p.thigh);
        (calf as THREE.Object3D).rotateX(p.calf);
      }
    },
  };
}

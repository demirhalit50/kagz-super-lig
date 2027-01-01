import { PITCH_LENGTH, type MatchEvent } from "@kagz/shared";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { toWorld, type ClipAction } from "./clip";
import {
  backAt,
  BAR_Y,
  BASE_D,
  catchBall,
  CORNER,
  createNet,
  flatten,
  NET_SECONDS,
  POST_Z,
  roofAt,
  sideAt,
  type Body,
  type Catch,
  type Vec,
} from "./goal-net";
import { playFrame } from "./play-track";
import { glance, type FramePart } from "./off-frame";
import { strikeForce } from "./shot-kinds";
import type { Movement } from "./spacing";
import { driveHeight, drivePosition } from "./strike";

const { smoothstep, lerp, clamp } = THREE.MathUtils;
const LINE = PITCH_LENGTH / 20;
const R = 0.06;
const BALL = 0.125;

/** Kalenin kendi ekseninden dünyaya: iki kale 180° dönük aynı modeldir. */
const world = (side: number, [d, , z]: Vec): [number, number] => [side * (LINE + d), side * z];

export interface Impact {
  /** Hangi kale: −1 sol, 1 sağ. */
  side: number;
  /** Topun çizgiyi geçmesinden beri geçen maç saniyesi. */
  age: number;
  run: Catch;
  /** Top hangi direkten girdi. */
  frame?: FramePart;
  /** Vuruşun şiddeti, 0–1: ağın gerilmesi, iskeletin ve kameranın sarsılması. */
  force: number;
}
const runs = new Map<string, Catch>();

/**
 * Golde top ağa giriyor mu? Çizgiyi geçiş anı ve yeri kayıttan gelir, hızı uçuşun son anından.
 * Çizginin ötesi yalnızca çizimdir: ağ topu yakalar (goal-net.ts), skor ve saat değişmez.
 */
export function netImpact(
  actions: readonly ClipAction[],
  t: number,
  swapped = false,
): Impact | undefined {
  for (const a of actions) {
    const f = a.flight;
    if (a.kind !== "concede" || !f || a.lineAt === undefined) continue;
    const age = t - a.lineAt;
    if (age < 0 || age >= NET_SECONDS + 1) continue;
    const end = Math.sign(f.x + f.dx);
    const depth = Math.max(0, Math.abs(f.x + f.dx) - LINE);
    const seconds = Math.max(0.1, f.end - f.release);
    let vd = Math.abs(f.dx) / seconds,
      vy = -1,
      vz = (end * f.dz) / seconds;
    const path = actions.find((k) => k.drive && Math.abs(k.drive.end - a.lineAt!) < 0.002)?.drive;
    if (path) {
      const before = path.end - 0.04;
      const [x0, z0] = drivePosition(path, before, 1),
        [x1, z1] = drivePosition(path, path.end, 1);
      vd = (end * (x1 - x0)) / 0.04;
      vz = (end * (z1 - z0)) / 0.04;
      vy = (driveHeight(path, path.end) - driveHeight(path, before)) / 0.04;
    }
    // Seyrek kayıtta çok yavaş görünen top da ağa kadar gider.
    const kick = actions.find((k) => k.variant === a.shotSeq && k.target);
    const force = strikeForce(kick?.technique?.kind ?? kick?.kind, kick?.kick?.power ?? 0.7);
    // Yayında top üç kat hızlı akar: ağa giriş vuruşun türüne göre gerçek sertliğini gösterir.
    vd = clamp(Math.max(vd, lerp(8, 33, force)), 8, 34);
    const at: Vec = [
      depth,
      (a.reach?.height ?? 1) + BALL,
      clamp(end * (f.z + f.dz), 0.14 - POST_Z, POST_Z - 0.14),
    ];
    const entry = [vd, clamp(vy, -4.5, 5), clamp(vz, -16, 16)] as const;
    const speed: Vec = a.frame ? glance(a.frame, entry, at[2]) : entry;
    // Direğe değen top ağa yumuşamış gelir.
    const net = a.frame ? force * 0.35 : force;
    const key = [...at, ...speed, net].map((n) => n.toFixed(3)).join();
    let run = runs.get(key);
    if (!run) {
      if (runs.size > 40) runs.clear();
      runs.set(key, (run = catchBall({ at, speed, force: net })));
    }
    return { side: (swapped ? -1 : 1) * end, age, run, frame: a.frame, force: net };
  }
}

/**
 * Ağdaki topun dünyadaki yeri ve yerden yüksekliği. Kayıt topu yeniden sahaya taşımaya başlayınca
 * (santraya dönüş, kalecinin alması) çizim yumuşakça kayda döner.
 */
export function ballInNet(
  { side, age, run }: Impact,
  x: number,
  height: number,
  z: number,
): [number, number, number] {
  const ball = run.ball(age);
  const leaving = 1 - smoothstep(side * x - LINE, 0.55, 1.15);
  const k =
    (1 - smoothstep(age, 0.8, 1.4) * leaving) * (1 - smoothstep(age, NET_SECONDS - 1, NET_SECONDS));
  const [bx, bz] = world(side, ball);
  return [lerp(x, bx, k), lerp(height, ball[1] - BALL, k), lerp(z, bz, k)];
}

/** Direğe çarpan şut: temas anı, yeri ve üst direkten dönen topun izlediği yükseklik. */
export interface Knock {
  t: number;
  side: number;
  bar: boolean;
  /** Temasın kale eksenindeki z'si. */
  z: number;
  /** Üst direkten sonra 1/60 sn arayla topun merkezi (m) ve tavan ağına değip değmediği. */
  fall: { y: number; roof: boolean }[];
}
const knocks = new WeakMap<MatchEvent, Knock | null>();

function findKnock(e: MatchEvent, movement: Movement, shift: number): Knock | null {
  const ballAt = (t: number) => {
    const f = playFrame(movement.frames, t + shift, movement.interval);
    return f ? toWorld(...f.ball) : undefined;
  };
  // Kayıt topu direğe tam bir örnekte değdirir; olay o andan önce de sonra da yazılabilir.
  for (let k = -40; k <= 50; k++) {
    const t = e.t + k * 0.05;
    const p = ballAt(t);
    if (!p || Math.abs(p[0]) < LINE - 0.02 || Math.abs(p[1]) > POST_Z + 0.1) continue;
    const side = Math.sign(p[0]),
      bar = Math.abs(p[1]) < POST_Z - 0.12;
    const fall: Knock["fall"] = [];
    let y = BAR_Y + R + BALL - 0.05,
      v = 1.9;
    // Motorun izi üst direkten sonra kalenin içinden geçer; top tavan ağının üstünden yuvarlanır.
    for (let n = 0; bar && n < 150; n++) {
      const q = ballAt(t + n / 60);
      if (!q) break;
      const d = side * q[0] - LINE,
        z = side * q[1];
      const over = d < backAt(BAR_Y, z) + 0.05 && Math.abs(z) < sideAt(d, BAR_Y) + 0.08;
      const floor = over ? roofAt(d, z) + BALL : BALL;
      const roof = over && y <= floor + 0.02;
      if (y <= floor) {
        y = floor;
        v = Math.abs(v) > 1 ? Math.abs(v) * (over ? 0.25 : 0.42) : 0;
      }
      fall.push({ y: y - (roof ? 0.08 : 0), roof });
      v -= 9.81 / 60;
      y += v / 60;
    }
    return { t, side, bar, z: side * p[1], fall };
  }
  return null;
}

/** `shift`: olay saatinden kare saatine fark. Hesap olay başına bir kez yapılır. */
export function frameKnock(
  movement: Movement | undefined,
  t: number,
  shift: number,
  swapped = false,
): Knock | undefined {
  for (const e of movement?.events ?? []) {
    if (!e.woodwork || t < e.t - 2 || t > e.t + 5) continue;
    let knock = knocks.get(e);
    if (knock === undefined) knocks.set(e, (knock = findKnock(e, movement!, shift)));
    if (!knock || t < knock.t || t > knock.t + 2.5) continue;
    return swapped ? { ...knock, side: -knock.side } : knock;
  }
}

/** Üst direkten dönen topun yüksekliği: tavan ağının altına ve yan ağın içine giremez. */
export function overRoof(knock: Knock, t: number, height: number) {
  const f = knock.fall[Math.floor((t - knock.t) * 60)];
  return f ? { height: Math.max(height, f.y - BALL), roof: f.roof } : { height, roof: false };
}

const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return s - Math.floor(s);
};

/** Boyalı direk: top izleri, ince çizikler, dipte çim ve toprak lekesi. */
function paintTexture() {
  const w = 64,
    h = 512;
  const data = new Uint8Array(w * h * 4).fill(255);
  const stain = (i: number, j: number, k: number, r: number, g: number, b: number) => {
    const at = ((((j % h) + h) % h) * w + (((i % w) + w) % w)) * 4;
    data[at] = lerp(data[at]!, r, k);
    data[at + 1] = lerp(data[at + 1]!, g, k);
    data[at + 2] = lerp(data[at + 2]!, b, k);
  };
  // Topun bıraktığı gri yeşil izler: içi soluk, kenarı belirgin.
  for (let n = 0; n < 10; n++) {
    const ci = hash(n) * w,
      cj = (0.12 + 0.86 * hash(n + 40)) * h,
      ri = 7 + 9 * hash(n + 80),
      rj = 8 + 12 * hash(n + 120);
    for (let j = -20; j <= 20; j++)
      for (let i = -16; i <= 16; i++) {
        const d = Math.hypot(i / ri, j / rj);
        const grain = 0.5 + 0.5 * hash(i * 3.1 + j * 17.3 + n);
        if (d < 1)
          stain(
            Math.floor(ci + i),
            Math.floor(cj + j),
            (0.04 + 0.15 * d ** 3) * grain,
            92,
            100,
            88,
          );
      }
  }
  for (let n = 0; n < 22; n++) {
    let i = hash(n + 200) * w;
    const from = Math.floor(hash(n + 240) * h),
      long = 6 + hash(n + 280) * 44;
    for (let j = 0; j < long; j++) {
      i += (hash(n + 320) - 0.5) * 0.5;
      stain(Math.floor(i), from + j, 0.3, 118, 124, 130);
    }
  }
  for (let j = 0; j < 46; j++)
    for (let i = 0; i < w; i++)
      stain(i, j, (1 - j / 46) ** 1.6 * (0.35 + 0.5 * hash(i * 5.7 + j * 31.1)), 104, 112, 66);
  const tex = new THREE.DataTexture(data, w, h);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}
let paint: THREE.DataTexture | undefined;

/** Parçaları köşe rengiyle tek geometride toplar: her kale parçası tek çizimdir. */
function kitOfParts() {
  const parts: THREE.BufferGeometry[] = [];
  function put(g: THREE.BufferGeometry, color: number, worn = false) {
    const count = g.getAttribute("position").count;
    const c = new THREE.Color(color);
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) c.toArray(colors, i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    // Boya izi olmayan parçalar dokunun temiz bir noktasını okur.
    if (!worn) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    parts.push(g.index ? g.toNonIndexed() : g);
    if (g.index) g.dispose();
  }
  function rod(a: Vec, b: Vec, r: number, color: number, sides = 10, uv?: [number, number]) {
    const from = new THREE.Vector3(...a),
      way = new THREE.Vector3(...b).sub(from);
    const tube = new THREE.CylinderGeometry(r, r, way.length(), sides, 1, true);
    if (uv) {
      const v = tube.getAttribute("uv");
      for (let i = 0; i < v.count; i++) v.setY(i, lerp(uv[0], uv[1], v.getY(i)));
    }
    tube.applyQuaternion(
      new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        way.clone().normalize(),
      ),
    );
    from.addScaledVector(way, 0.5);
    tube.translate(from.x, from.y, from.z);
    put(tube, color, !!uv);
  }
  function box(at: Vec, size: Vec, color: number, turn = 0) {
    const g = new THREE.BoxGeometry(...size).rotateY(turn);
    g.translate(...at);
    put(g, color);
  }
  const count = () => parts.reduce((n, g) => n + g.getAttribute("position").count, 0);
  function build() {
    const merged = mergeGeometries(parts);
    for (const g of parts) g.dispose();
    return merged;
  }
  return { put, rod, box, count, build };
}

/** Direkler, köşe birleşimleri ve ağın asıldığı kancalar. */
function frameGeometry(low: boolean) {
  const { put, rod, box, build } = kitOfParts();
  const white = 0xf3f5f4,
    sides = low ? 12 : 22;
  for (const s of [-1, 1]) {
    const z = s * POST_Z;
    rod([0, 0, z], [0, BAR_Y, z], R, white, sides, [0, 0.92]);
    // Köşe: iki borunun birleştiği yuvarlak dirsek ve ince ek yerleri.
    const elbow = new THREE.SphereGeometry(R * 1.02, sides, low ? 8 : 14);
    elbow.translate(0, BAR_Y, z);
    put(elbow, white);
    rod([0, BAR_Y - 0.135, z], [0, BAR_Y - 0.125, z], R * 1.015, 0x8d9599, sides);
    rod([0, BAR_Y, z - s * 0.135], [0, BAR_Y, z - s * 0.125], R * 1.015, 0x8d9599, sides);
  }
  rod([0, BAR_Y, -POST_Z], [0, BAR_Y, POST_Z], R, white, sides, [0.15, 3.1]);
  if (!low) {
    for (let i = 1; i < 25; i++)
      box([R + 0.012, BAR_Y - 0.035, ((i / 25) * 2 - 1) * POST_Z], [0.035, 0.02, 0.014], 0xc9ced0);
    for (const s of [-1, 1])
      for (let i = 1; i < 9; i++)
        box([R * 0.8, i * 0.27, s * (POST_Z + R * 0.75)], [0.03, 0.014, 0.03], 0xc9ced0);
  }
  return build();
}

/** Gergi direğinin derinliği ve |z|'si. */
const STAY = [3.05, 5] as const;

/** Kalenin çevresi: zemin yuvaları, taban çubuğu, gergi direkleri ve ipleri, ağırlıklar, havlu. */
function yardGeometry(low: boolean) {
  const { put, rod, box, count, build } = kitOfParts();
  const steel = 0xdfe3e4,
    dark = 0x20262b,
    sides = low ? 6 : 10;
  for (const s of [-1, 1]) {
    const z = s * POST_Z;
    // Direğin girdiği yuva: çime gömülü koyu bilezik.
    const socket = new THREE.CylinderGeometry(R + 0.035, R + 0.05, 0.035, low ? 10 : 20);
    socket.translate(0, 0.018, z);
    put(socket, 0x39423f);
    rod([0, 0.03, z], [BASE_D, 0.03, z], 0.021, steel, sides);
  }
  rod([BASE_D, 0.03, -POST_Z], [BASE_D, 0.03, POST_Z], 0.021, steel, sides);
  // Kale arkası uzak kameralar. Sehpa ve objektif ağın hareket alanı dışında.
  for (const s of [-1, 1]) {
    const z = s * 4.47;
    for (const offset of [-0.19, 0.19])
      rod([2.47, 0.025, z + offset], [2.68, 0.33, z], 0.018, dark, sides);
    rod([2.92, 0.025, z], [2.68, 0.33, z], 0.018, dark, sides);
    box([2.69, 0.4, z], [0.28, 0.2, 0.23], dark);
    rod([2.58, 0.41, z], [2.34, 0.41, z - s * 0.17], 0.078, 0xc4cbd0, sides);
    rod([2.36, 0.41, z - s * 0.16], [2.29, 0.41, z - s * 0.21], 0.09, 0x142533, sides);
    box([2.67, 0.515, z], [0.05, 0.03, 0.08], 0xe44132);
  }
  // Taban çubuğunu tutan ağırlıklar.
  for (const z of [-1.9, 1.9]) box([BASE_D + 0.16, 0.05, z], [0.2, 0.09, 0.5], 0x2a3035);
  // Kalecinin havlusu ve suluğu: yan ağın dışında, topun ve oyuncunun yolundan uzak.
  const towel = new THREE.PlaneGeometry(0.52, 0.8, low ? 3 : 8, low ? 4 : 12);
  const p = towel.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i);
    p.setZ(i, 0.05 + 0.025 * Math.sin(x * 17 + y * 4) + 0.02 * Math.sin(y * 13 - x * 6));
  }
  towel.rotateX(-Math.PI / 2).rotateY(0.35);
  towel.computeVertexNormals();
  towel.translate(1.35, 0, POST_Z + 0.62);
  put(towel, 0xe8ebee);
  const bottle = (d: number, z: number, body: number, lid: number) => {
    const b = new THREE.CylinderGeometry(0.036, 0.038, 0.2, low ? 6 : 12);
    b.translate(d, 0.12, z);
    put(b, body);
    const neck = new THREE.CylinderGeometry(0.014, 0.028, 0.065, low ? 5 : 10);
    neck.translate(d, 0.252, z);
    put(neck, lid);
  };
  bottle(0.92, POST_Z + 0.42, 0x9ed4ee, 0xf4f6f7);
  bottle(0.8, POST_Z + 0.53, 0xf0f2f3, 0x2f6fd0);
  // Gergi direkleri en sonda: kale arkası kamerasında yalnızca bu parçalar çizilmez.
  const stays = count();
  for (const s of [-1, 1]) {
    // İnce direk ağın dışında durur; ip köşeyi geriye ve yana çeker, ikinci ip yere iner.
    const at = (y: number): Vec => [STAY[0], y, s * STAY[1]];
    rod(at(0), at(2.8), 0.019, dark, sides);
    box(at(0.02), [0.26, 0.04, 0.26], dark);
    rod([CORNER[0], CORNER[1], s * CORNER[2]], at(2.76), 0.011, 0xe9ecec, 5);
    rod(at(2.76), [4.2, 0.03, s * (STAY[1] + 0.4)], 0.009, 0xb9c0c2, 5);
    // Direğin tabanındaki kum torbası.
    const bag = new THREE.SphereGeometry(0.19, low ? 8 : 12, low ? 5 : 8);
    bag.scale(1.25, 0.45, 0.8);
    bag.translate(STAY[0] + 0.07, 0.1, s * (STAY[1] + 0.16));
    put(bag, 0x2c3a52);
  }
  return { geometry: build(), stays };
}

/** `x`: kale çizgisinin yeri. `low`: telefon (gölge haritası yok, daha az üçgen). */
export function goalMesh(x: number, low = false) {
  const side = Math.sign(x) || 1;
  const group = new THREE.Group();
  // Direk titrerken yalnızca iskelet ve ağ oynar; taban yerinde kalır.
  const sway = new THREE.Group();
  sway.matrixAutoUpdate = false;
  // Boyalı alüminyum: yarı parlak; projektör direğin boyunca ince bir çizgi bırakır.
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: (paint ??= paintTexture()),
    roughness: 0.3,
    // Yayında direk çimden ve tribünden net ayrılsın: alttan ve arkadan da çim ışığı alır.
    emissive: 0x202629,
  });
  // Boyanın kirli ve çizilmiş kısımları temiz yüzey gibi parlamaz.
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <roughnessmap_fragment>",
      `#include <roughnessmap_fragment>
      roughnessFactor+=.38*(1.-smoothstep(.45,.94,diffuseColor.g));`,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `vec3 postNormal=(vec4(normal,0.)*viewMatrix).xyz;
      float postKey=dot(postNormal,vec3(-.594,.686,.420));
      outgoingLight*=mix(.67,1.10,smoothstep(-.65,.64,postKey));
      #include <opaque_fragment>`,
    );
  };
  const frame = new THREE.Mesh(frameGeometry(low), material);
  frame.name = "goal-frame";
  const { geometry: yardParts, stays } = yardGeometry(low);
  const yard = new THREE.Mesh(
    yardParts,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide }),
  );
  yard.name = "goal-yard";
  // Ağın arkasından bakan kamerada gergi direği görüntüyü bölmesin.
  yard.onBeforeRender = (_renderer, _scene, camera) => {
    const eye = camera.position;
    const behind = side * eye.x - LINE > STAY[0] - 0.5 && Math.abs(eye.z) < 14;
    yardParts.setDrawRange(0, behind ? stays : Infinity);
  };
  frame.castShadow = yard.castShadow = true;
  frame.receiveShadow = yard.receiveShadow = true;
  const net = createNet(side, low);
  sway.add(frame, net.mesh);
  // Yere düşen gölgeler: ağınki her cihazda, direğinki gölge haritası olmayan telefonda.
  const ground = new THREE.Group();
  ground.add(net.shadow);
  if (low) {
    const dark = new THREE.MeshBasicMaterial({
      color: 0x03110a,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    dark.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace("#include <begin_vertex>", flatten(side));
    };
    dark.customProgramCacheKey = () => `goal-shadow-${side}`;
    ground.add(new THREE.Mesh(frame.geometry, dark));
  }
  group.add(sway, yard, ground);
  group.position.x = x;
  group.rotation.y = x < 0 ? Math.PI : 0;

  /** `pile`: çimin boyu (gölge üstünde kalır). `people`: dünyadaki (x, z) çiftleri. */
  function update(
    hit: Impact | undefined,
    knock: Knock | undefined,
    t: number,
    pile = 0,
    people: readonly [number, number][] = [],
    ball?: { x: number; z: number; roof: boolean },
  ) {
    ground.position.y = pile + 0.014;
    const mine = knock?.side === side ? knock : undefined;
    const goal = hit?.side === side ? hit : undefined;
    sway.matrix.identity();
    if (mine) {
      // Tabanı yerde sabit direğin üstü sönerek sallanır.
      const age = t - mine.t;
      const s = (0.034 / BAR_Y) * Math.sin(age * 34) * Math.exp(-3.4 * age);
      sway.matrix.elements[4] = s;
      if (!mine.bar) sway.matrix.elements[6] = 0.45 * s;
    } else if (goal) {
      // Direkten giren gol direği, ağı sonuna kadar geren gol bütün kaleyi titretir.
      const size = goal.frame ? 0.04 : 0.022 * smoothstep(goal.force, 0.6, 1);
      const age = goal.age - (goal.frame ? 0 : goal.run.impact + 0.028);
      if (age > 0) {
        const s = (size / BAR_Y) * Math.sin(age * 34) * Math.exp(-3.4 * age);
        sway.matrix.elements[4] = s;
        if (goal.frame === "post") sway.matrix.elements[6] = 0.6 * s;
      }
    }
    sway.matrixWorldNeedsUpdate = true;
    const bodies: Body[] = people
      .map(([px, pz]) => ({ d: side * px - LINE, z: side * pz, r: 0.27, top: 1.75 }))
      .filter((b) => b.d > 0.25 && b.d < BASE_D + 0.8 && Math.abs(b.z) < POST_Z + 0.8);
    if (mine && ball?.roof)
      bodies.push({ d: side * ball.x - LINE, z: side * ball.z, r: 0.3, top: 0, roof: true });
    net.pose(goal, bodies);
  }
  return Object.assign(group, { update });
}

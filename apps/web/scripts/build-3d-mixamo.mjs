/**
 * Mixamo'dan kafa vuruşu ve kaleci hareketlerini 3D tekrarın oyuncu modeline uyarlar:
 * apps/web/public/3d/private/mixamo.json (Halit kararı, 2026-12-04; docs/3D_ASSETS.md).
 *
 * Mixamo dosyaları ücretsizdir ama ham hâlleri dağıtılamaz: çıktı `public/3d/private/` altında
 * durur, repoya girmez (.gitignore). Sunucuya elle kopyalanır; dosya yoksa oyun bugünkü yedek
 * hareketleri (zıplama, yuvarlanma) kullanır.
 *
 *   node apps/web/scripts/build-3d-mixamo.mjs "<Mixamo FBX klasörü>"
 *
 * Klasörde beklenenler (Mixamo › Soccer Game Pack ya da tek tek; FBX Binary, Without Skin, 30 fps):
 *   header soccerball.fbx, goalkeeper diving save.fbx, goalkeeper catch.fbx,
 *   kick soccerball.fbx (vole), scissor kick.fbx (rövaşata)
 *
 * Ne yapar: her karede Mixamo iskeletinin kemiklerinin dünya dönüşünü, bağlanma pozuna göre
 * farkı alarak modelin kemiklerine taşır (iki iskelet de T pozunda bağlı). Kalçanın yatay kayması
 * atılır (oyuncunun yeri motorun konum verisinden gelir); dikey hareket bacak boyuna göre
 * ölçeklenir. Hareket, olay anı ortada kalacak biçimde kırpılır.
 */
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

const SRC = process.argv[2];
if (!SRC) {
  console.error('Kullanım: node apps/web/scripts/build-3d-mixamo.mjs "<Mixamo FBX klasörü>"');
  process.exit(1);
}
const HERE = dirname(fileURLToPath(import.meta.url));
const PLAYER = resolve(HERE, "../public/3d/player.glb");
const OUT = resolve(HERE, "../public/3d/private/mixamo.json");
const FPS = 30;

/** Mixamo kemiği → modelin kemiği. Parmaklar atılır. */
const BONES = {
  Hips: "pelvis",
  Spine: "spine_01",
  Spine1: "spine_02",
  Spine2: "spine_03",
  Neck: "neck_01",
  Head: "Head",
  LeftShoulder: "clavicle_l",
  LeftArm: "upperarm_l",
  LeftForeArm: "lowerarm_l",
  LeftHand: "hand_l",
  RightShoulder: "clavicle_r",
  RightArm: "upperarm_r",
  RightForeArm: "lowerarm_r",
  RightHand: "hand_r",
  LeftUpLeg: "thigh_l",
  LeftLeg: "calf_l",
  LeftFoot: "foot_l",
  LeftToeBase: "ball_l",
  RightUpLeg: "thigh_r",
  RightLeg: "calf_r",
  RightFoot: "foot_r",
  RightToeBase: "ball_r",
};

/**
 * Üretilecek hareketler. `name` oyundaki adı (`players.ts` › ONE_SHOT); `before` / `after` olay
 * anının (`peak`) öncesi ve sonrası (sn) — `clip.ts` › ACTION_LEAD ve ONE_SHOT süreleriyle aynı.
 * `peak`: kafa ve tutmada kalçanın en yüksek anı, uçuşta yana en hızlı gittiği an.
 */
const CLIPS = [
  { file: "header soccerball.fbx", name: "header", peak: "highest", before: 0.45, after: 0.65 },
  // Uçuş iki yöne: kaynağın gittiği yan ve aynadaki kopyası (`keeperDiveLeft` / `keeperDiveRight`).
  {
    file: "goalkeeper diving save.fbx",
    name: "keeperDive",
    peak: "fastest",
    before: 0.35,
    after: 1.05,
    mirror: true,
  },
  { file: "goalkeeper catch.fbx", name: "keeperCatch", peak: "highest", before: 0.35, after: 0.85 },
  // Vole ve rövaşata: olay anı ayağın en yükseğe çıktığı kare (topa değdiği an).
  { file: "kick soccerball.fbx", name: "volley", peak: "foot", before: 0.33, after: 0.25 },
  { file: "scissor kick.fbx", name: "bicycle", peak: "foot", before: 0.6, after: 1.2 },
];
/** Sol ve sağ kemiklerin karşılığı (ayna kopyası için). */
const swapSide = (name) =>
  name.startsWith("Left")
    ? `Right${name.slice(4)}`
    : name.startsWith("Right")
      ? `Left${name.slice(5)}`
      : name;
/** Dünya dönüşünün x = 0 düzlemine göre aynası (model +z'ye bakar, x yanlar). */
const mirrorQ = (q) => new THREE.Quaternion(q.x, -q.y, -q.z, q.w);

function find(name, dir = SRC) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) {
      const r = find(name, p);
      if (r) return r;
    } else if (e.toLowerCase() === name.toLowerCase()) return p;
  }
  return null;
}
const arrayBuffer = (path) => {
  const b = readFileSync(path);
  const ab = new ArrayBuffer(b.byteLength);
  new Uint8Array(ab).set(b);
  return ab;
};

// --- Hedef: modelin iskeleti, bağlanma pozu (ters bağlanma matrislerinden). ---
await MeshoptDecoder.ready;
const gltf = await new GLTFLoader()
  .setMeshoptDecoder(MeshoptDecoder)
  .parseAsync(arrayBuffer(PLAYER), "");
let skinned = null;
gltf.scene.traverse((n) => {
  if (n.isSkinnedMesh && !skinned) skinned = n;
});
if (!skinned) throw new Error("player.glb'de iskelet yok");
gltf.scene.updateMatrixWorld(true);
const tBones = new Map(skinned.skeleton.bones.map((b) => [b.name, b]));
/** Bağlanma pozunda dünya matrisi (modelin uzayında). */
const tBind = new Map(
  skinned.skeleton.bones.map((b, i) => [
    b.name,
    skinned.bindMatrix.clone().multiply(skinned.skeleton.boneInverses[i].clone().invert()),
  ]),
);
const quatOfMatrix = (m) => {
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  m.decompose(p, q, s);
  return q;
};
const tBindQ = new Map([...tBind].map(([k, m]) => [k, quatOfMatrix(m)]));
const tBindPos = (name) => new THREE.Vector3().setFromMatrixPosition(tBind.get(name));
/** Hedef kemiğin ebeveyninin bağlanma dünya matrisi (ebeveyn iskelette değilse kendi dünyası). */
const parentBind = (name) => {
  const p = tBones.get(name).parent;
  return p && tBind.has(p.name) ? tBind.get(p.name) : p.matrixWorld.clone();
};
const TARGET_TO_SOURCE = Object.fromEntries(Object.entries(BONES).map(([s, t]) => [t, s]));
const hipHeightTarget = tBindPos("pelvis").y - Math.min(tBindPos("foot_l").y, tBindPos("foot_r").y);

const out = { version: 1, clips: [] };
for (const spec of CLIPS) {
  const path = find(spec.file);
  if (!path) throw new Error(`Kaynakta bulunamadı: ${spec.file}`);
  const src = new FBXLoader().parse(arrayBuffer(path), "");
  const clip = src.animations[0];
  if (!clip) throw new Error(`${spec.file}: animasyon yok`);
  const sBones = new Map();
  src.traverse((n) => {
    if (n.isBone) sBones.set(n.name.replace(/^mixamorig:?/, ""), n);
  });
  src.updateMatrixWorld(true);
  // Kaynağın bağlanma pozu: animasyon uygulanmadan önceki hâl (Mixamo T pozu).
  const sRestQ = new Map();
  const sRestPos = new Map();
  for (const [name, b] of sBones) {
    sRestQ.set(name, b.getWorldQuaternion(new THREE.Quaternion()));
    sRestPos.set(name, b.getWorldPosition(new THREE.Vector3()));
  }
  const hipHeightSource =
    sRestPos.get("Hips").y - Math.min(sRestPos.get("LeftFoot").y, sRestPos.get("RightFoot").y);
  const k = hipHeightTarget / hipHeightSource;

  const mixer = new THREE.AnimationMixer(src);
  mixer.clipAction(clip).play();
  const frames = Math.round(clip.duration * FPS) + 1;
  const sample = (f) => {
    mixer.setTime(f / FPS);
    src.updateMatrixWorld(true);
  };

  // Olay anı: kalçanın en yüksek ya da yana en hızlı gittiği, ya da ayağın en yükseğe çıktığı
  // kare. Son kare sayılmaz (bazı kliplerde başa dönüş sıçraması var).
  const hips = sBones.get("Hips");
  const feet = [sBones.get("LeftFoot"), sBones.get("RightFoot")];
  const hipsAt = [];
  const feetAt = [];
  for (let f = 0; f < frames; f++) {
    sample(f);
    hipsAt.push(hips.getWorldPosition(new THREE.Vector3()));
    feetAt.push(feet.map((b) => b.getWorldPosition(new THREE.Vector3())));
  }
  let peak = 0;
  if (spec.peak === "foot") {
    let best = -Infinity;
    for (let f = 0; f < frames - 1; f++) {
      const y = Math.max(feetAt[f][0].y, feetAt[f][1].y);
      if (y > best) [best, peak] = [y, f];
    }
  } else if (spec.peak === "highest") {
    for (let f = 1; f < frames; f++) if (hipsAt[f].y > hipsAt[peak].y) peak = f;
  } else {
    let best = -1;
    for (let f = 1; f < frames; f++) {
      const v = Math.hypot(hipsAt[f].x - hipsAt[f - 1].x, hipsAt[f].z - hipsAt[f - 1].z);
      if (v > best) [best, peak] = [v, f];
    }
  }
  const first = Math.max(0, peak - Math.round(spec.before * FPS));
  const last = Math.min(frames - 1, peak + Math.round(spec.after * FPS));

  const order = skinned.skeleton.bones.map((b) => b.name).filter((n) => n in TARGET_TO_SOURCE);
  const restY = hipsAt[first].y;
  /** Kırpılan karelerden hedef iskeletin hareketi; `mirror`: sol ve sağ yer değiştirir. */
  const build = (name, mirror) => {
    const times = [];
    const quats = new Map(order.map((n) => [n, []]));
    const pelvisPos = [];
    for (let f = first; f <= last; f++) {
      sample(f);
      times.push((f - first) / FPS);
      const world = new Map();
      // Hedef kemikler ebeveynden çocuğa: ebeveynin o karedeki dünya dönüşü gerekir.
      for (const tName of order) {
        const base = TARGET_TO_SOURCE[tName];
        const sName = mirror ? swapSide(base) : base;
        // Dünyadaki fark (bağlanma pozuna göre) hedefin bağlanma pozuna uygulanır.
        let delta = sBones
          .get(sName)
          .getWorldQuaternion(new THREE.Quaternion())
          .multiply(sRestQ.get(sName).clone().invert());
        if (mirror) delta = mirrorQ(delta);
        const w = delta.multiply(tBindQ.get(tName));
        world.set(tName, w);
        const parent = tBones.get(tName).parent;
        const pw =
          parent && world.has(parent.name)
            ? world.get(parent.name)
            : quatOfMatrix(parentBind(tName));
        const local = pw.clone().invert().multiply(w);
        quats.get(tName).push(local.x, local.y, local.z, local.w);
      }
      // Kalça: yalnızca dikey hareket (yer motordan gelir), bacak boyuna göre ölçekli.
      const dy = (hipsAt[f].y - restY) * k;
      const worldPos = tBindPos("pelvis").add(new THREE.Vector3(0, dy, 0));
      const local = worldPos.applyMatrix4(parentBind("pelvis").clone().invert());
      pelvisPos.push(local.x, local.y, local.z);
    }
    const round = (a) => a.map((v) => Math.round(v * 1e4) / 1e4);
    const tracks = [
      new THREE.VectorKeyframeTrack("pelvis.position", times, round(pelvisPos)),
      ...[...quats].map(
        ([bone, values]) =>
          new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, times, round(values)),
      ),
    ];
    out.clips.push(THREE.AnimationClip.toJSON(new THREE.AnimationClip(name, -1, tracks)));
  };
  if (spec.mirror) {
    // Model +z'ye bakarken sol yanı +x: kalça +x'e gidiyorsa kaynak sola uçar.
    const left = hipsAt[last].x > hipsAt[first].x;
    build(`${spec.name}${left ? "Left" : "Right"}`, false);
    build(`${spec.name}${left ? "Right" : "Left"}`, true);
  } else build(spec.name, false);
  console.log(
    `${spec.name}: ${spec.file}, ${clip.duration.toFixed(2)} sn içinden ${(first / FPS).toFixed(2)}–${(last / FPS).toFixed(2)} sn (olay ${(peak / FPS).toFixed(2)} sn)`,
  );
}

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(out));
console.log(`${OUT}: ${(statSync(OUT).size / 1024).toFixed(0)} KB`);

/**
 * Mixamo'dan (Soccer Game Pack) futbol hareketlerini 3D tekrarın oyuncu modeline uyarlar:
 * apps/web/public/3d/private/mixamo.json (Halit kararı, 2026-12-04; docs/3D_ASSETS.md).
 *
 * Mixamo dosyaları ücretsizdir ama ham hâlleri dağıtılamaz: çıktı `public/3d/private/` altında
 * durur, repoya girmez (.gitignore). Sunucuya elle kopyalanır; dosya yoksa oyun bugünkü yedek
 * hareketleri (zıplama, yuvarlanma) kullanır.
 *
 *   node apps/web/scripts/build-3d-mixamo.mjs "<Mixamo FBX klasörü>"
 *
 * Klasörde beklenenler: Mixamo › Soccer Game Pack (FBX Binary, Without Skin, 30 fps); dosya adları
 * aşağıdaki CLIPS listesinde. Pakette olup kullanılmayanlar: `goalkeeper drop kick` (FBX okunamıyor),
 * top sektirme hareketleri (`kick up`, `stall`, `kneeing`; maçta
 * karşılığı yok), `transition`, `goalkeeper placing ball (2)`, `goalkeeper idle (2)` ve `X Bot`
 * (karakter; bizim modelimiz kullanılır).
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
 * Üretilecek hareketler. `name` oyundaki adı (`players.ts` › ONE_SHOT, LOCO ve DIRS); `before` /
 * `after` olay anının (`peak`) öncesi ve sonrası (sn) — `clip.ts` › ACTION_LEAD ve ONE_SHOT
 * süreleriyle aynı. `peak`: kafa ve tutmada kalçanın en yüksek anı (`highest`), uçuşta yana en hızlı
 * gittiği an (`fastest`), vole ve rövaşatada ayağın en yükseği (`foot`), vuruşta ayağın en hızlı
 * anı (`kick`), atışta elin en hızlı anı (`hand`), engellemede kalçanın en alçağı (`lowest`),
 * düşmede kalçanın ilk kez çöktüğü an (`fall`), baştan oynayanlarda ilk kare (`start`), elle
 * seçilen an (`at`, sn; profili ölçülerek: karşılamada en çömelik, kayışta topa değiş).
 * `loop`: koşu ve bekleme döngüleri; bütün klip alınır. `fps`: kare sıklığı (yoksa 30).
 */
const CLIPS = [
  { file: "header soccerball.fbx", name: "header", peak: "highest", before: 0.45, after: 0.65 },
  {
    file: "header soccerball (2).fbx",
    name: "header2",
    peak: "highest",
    before: 0.45,
    after: 0.65,
  },
  // Uçuş iki yöne: kaynağın gittiği yan ve aynadaki kopyası (`keeperDiveLeft` / `keeperDiveRight`).
  {
    file: "goalkeeper diving save.fbx",
    name: "keeperDive",
    peak: "fastest",
    before: 0.35,
    after: 1.05,
    mirror: true,
  },
  {
    file: "goalkeeper diving save (2).fbx",
    name: "keeperDive2",
    peak: "fastest",
    before: 0.35,
    after: 1.05,
    mirror: true,
  },
  // Gol yerken kalecinin uçup kaçırması.
  {
    file: "goalkeeper miss.fbx",
    name: "keeperMiss",
    peak: "fastest",
    before: 0.35,
    after: 1.05,
    mirror: true,
  },
  // Kolay şutu tutma: dört tutuş ve yerden kucaklama (sırası olaydan seçilir).
  { file: "goalkeeper catch.fbx", name: "keeperCatch", peak: "highest", before: 0.35, after: 0.85 },
  {
    file: "goalkeeper catch (2).fbx",
    name: "keeperCatch2",
    peak: "at",
    at: 0.6,
    before: 0.35,
    after: 0.85,
  },
  {
    file: "goalkeeper catch (3).fbx",
    name: "keeperCatch3",
    peak: "highest",
    before: 0.35,
    after: 0.85,
  },
  {
    file: "goalkeeper catch (4).fbx",
    name: "keeperCatch4",
    peak: "highest",
    before: 0.35,
    after: 0.85,
  },
  { file: "goalkeeper scoop.fbx", name: "keeperScoop", peak: "lowest", before: 0.35, after: 0.85 },
  // Yakından şutu vücutla engelleme.
  {
    file: "goalkeeper body block.fbx",
    name: "keeperBlock",
    peak: "lowest",
    before: 0.35,
    after: 1.05,
  },
  {
    file: "goalkeeper body block (2).fbx",
    name: "keeperBlock2",
    peak: "lowest",
    before: 0.35,
    after: 1.05,
  },
  {
    file: "goalkeeper body block (3).fbx",
    name: "keeperBlock3",
    peak: "lowest",
    before: 0.35,
    after: 1.05,
  },
  // Kalecinin oyunu başlatması: elle atış, ayakla pas, aut sonrası topu yere koyma, talimat.
  {
    file: "goalkeeper overhand throw.fbx",
    name: "keeperThrow",
    peak: "hand",
    before: 0.8,
    after: 0.5,
  },
  { file: "goalkeeper pass.fbx", name: "keeperPass", peak: "kick", before: 0.6, after: 0.5 },
  {
    file: "goalkeeper placing ball.fbx",
    name: "keeperPlace",
    peak: "start",
    before: 0,
    after: 3.4,
  },
  {
    file: "goalkeeper directing.fbx",
    name: "keeperDirect",
    peak: "start",
    before: 0,
    after: 3,
    fps: 20,
  },
  {
    file: "goalkeeper directing (2).fbx",
    name: "keeperDirect2",
    peak: "start",
    before: 0,
    after: 3,
    fps: 20,
  },
  // Vole ve rövaşata: olay anı ayağın en yükseğe çıktığı kare (topa değdiği an).
  { file: "kick soccerball.fbx", name: "volley", peak: "foot", before: 0.33, after: 0.25 },
  { file: "scissor kick.fbx", name: "bicycle", peak: "foot", before: 0.6, after: 1.2 },
  // Vuruşlar: koşarak şut, uzun top / orta / duran top, penaltı; pası karşılama.
  { file: "strike foward jog.fbx", name: "strike", peak: "kick", before: 0.35, after: 0.4 },
  { file: "kick soccerball (2).fbx", name: "kickLong", peak: "kick", before: 0.3, after: 0.3 },
  { file: "soccer penalty kick.fbx", name: "penaltyKick", peak: "kick", before: 0.6, after: 0.4 },
  // Taç: olay anı elin en hızlı anı (top elden çıkar).
  { file: "throw in.fbx", name: "throwIn", peak: "hand", before: 0.9, after: 0.5 },
  {
    file: "receive soccerball.fbx",
    name: "receive",
    peak: "at",
    at: 0.8,
    before: 0.4,
    after: 0.5,
  },
  // Müdahale (üç kayış) ve faule uğrayanın çelme yiyip düşmesi, yerde yatması, kalkması.
  { file: "soccer tackle.fbx", name: "slide", peak: "fastest", before: 0.3, after: 0.9 },
  {
    file: "soccer tackle (2).fbx",
    name: "slide2",
    peak: "at",
    at: 0.35,
    before: 0.3,
    after: 0.9,
  },
  { file: "soccer tackle (3).fbx", name: "slide3", peak: "lowest", before: 0.3, after: 0.9 },
  { file: "soccer trip.fbx", name: "trip", peak: "fall", before: 0.3, after: 1.0 },
  { file: "fallen idle.fbx", name: "lying", loop: true, fromRest: true },
  {
    file: "standing up.fbx",
    name: "standUp",
    peak: "start",
    before: 0,
    after: 1.6,
    fromRest: true,
  },
  // Koşu döngüleri: sekiz yön (oyuncu topa bakarken), bekleme duruşları, kalecinin yana adımı.
  { file: "jog forward.fbx", name: "jogF", loop: true },
  { file: "jog forward diagonal (2).fbx", name: "jogFL", loop: true },
  { file: "jog strafe left.fbx", name: "jogL", loop: true },
  { file: "jog backward diagonal (2).fbx", name: "jogBL", loop: true },
  { file: "jog backward.fbx", name: "jogB", loop: true },
  { file: "jog backward diagonal.fbx", name: "jogBR", loop: true },
  { file: "jog strafe right.fbx", name: "jogR", loop: true },
  { file: "jog forward diagonal.fbx", name: "jogFR", loop: true },
  { file: "offensive idle.fbx", name: "readyIdle", loop: true, fps: 15 },
  { file: "goalkeeper idle.fbx", name: "keeperIdle", loop: true, fps: 15 },
  { file: "goalkeeper sidestep.fbx", name: "keeperStepL", loop: true },
  { file: "goalkeeper sidestep (2).fbx", name: "keeperStepR", loop: true },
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

  // Olay anı (bkz. CLIPS › peak). Son kare sayılmaz (bazı kliplerde başa dönüş sıçraması var).
  const hips = sBones.get("Hips");
  const feet = [sBones.get("LeftFoot"), sBones.get("RightFoot")];
  const hands = [sBones.get("LeftHand"), sBones.get("RightHand")];
  const hipsAt = [];
  const feetAt = [];
  const handsAt = [];
  for (let f = 0; f < frames; f++) {
    sample(f);
    hipsAt.push(hips.getWorldPosition(new THREE.Vector3()));
    feetAt.push(feet.map((b) => b.getWorldPosition(new THREE.Vector3())));
    handsAt.push(hands.map((b) => b.getWorldPosition(new THREE.Vector3())));
  }
  /** Bir uzvun karedeki en hızlı hareketi (iki yandan büyüğü). */
  const limbSpeed = (at, f) => Math.max(...[0, 1].map((i) => at[f][i].distanceTo(at[f - 1][i])));
  let peak = 0;
  const argBest = (score, from = 0) => {
    let best = -Infinity;
    for (let f = from; f < frames - 1; f++) {
      const v = score(f);
      if (v > best) [best, peak] = [v, f];
    }
  };
  if (spec.loop || spec.peak === "start") peak = 0;
  else if (spec.peak === "at") peak = Math.round(spec.at * FPS);
  else if (spec.peak === "foot") argBest((f) => Math.max(feetAt[f][0].y, feetAt[f][1].y));
  else if (spec.peak === "kick") argBest((f) => limbSpeed(feetAt, f), 1);
  else if (spec.peak === "hand") argBest((f) => limbSpeed(handsAt, f), 1);
  else if (spec.peak === "highest") argBest((f) => hipsAt[f].y, 1);
  else if (spec.peak === "lowest") argBest((f) => -hipsAt[f].y, 1);
  else if (spec.peak === "fall") {
    peak = hipsAt.findIndex((p) => p.y < hipsAt[0].y * 0.75);
    if (peak < 0) peak = 0;
  } else
    argBest((f) => Math.hypot(hipsAt[f].x - hipsAt[f - 1].x, hipsAt[f].z - hipsAt[f - 1].z), 1);
  const first = spec.loop ? 0 : Math.max(0, peak - Math.round(spec.before * FPS));
  const last = spec.loop ? frames - 1 : Math.min(frames - 1, peak + Math.round(spec.after * FPS));
  const step = Math.max(1, Math.round(FPS / (spec.fps ?? FPS)));

  const order = skinned.skeleton.bones.map((b) => b.name).filter((n) => n in TARGET_TO_SOURCE);
  // Dikey hareket ilk kareye göre; yerde başlayanlarda (`fromRest`) ayaktaki bağlanma pozuna göre.
  const restY = spec.fromRest ? sRestPos.get("Hips").y : hipsAt[first].y;
  /** Kırpılan karelerden hedef iskeletin hareketi; `mirror`: sol ve sağ yer değiştirir. */
  const build = (name, mirror) => {
    const times = [];
    const quats = new Map(order.map((n) => [n, []]));
    const pelvisPos = [];
    for (let f = first; f <= last; f += step) {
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
    const round = (a) => a.map((v) => Math.round(v * 1e3) / 1e3);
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

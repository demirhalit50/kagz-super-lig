/**
 * 3D gol tekrarının oyuncu modelini üretir: apps/web/public/3d/player.glb
 *
 * Kaynaklar repoda değil (büyük); docs/3D_ASSETS.md'deki bağlantılardan indirilip bir klasöre
 * açılır, klasör yolu argüman olarak verilir:
 *
 *   node apps/web/scripts/build-3d.mjs "<kaynak klasörü>"
 *
 * Klasörde beklenenler (Quaternius, CC0):
 *   Universal Base Characters[Standard]/…/Superhero_Male_FullBody.gltf
 *   Universal Base Characters[Standard]/Hairstyles/…/Hair_Buzzed.gltf, Hair_SimpleParted.gltf
 *   Universal Animation Library[Standard]/…/UAL1_Standard.glb
 *   Universal Animation Library 2[Standard]/…/UAL2_Standard.glb
 *
 * Ne yapar:
 *  - Gövdeyi forma bölgelerine ayırır (ten, forma, şort, tozluk, krampon): her bölge ayrı
 *    malzeme, çalışırken takım rengine boyanır. Dokular atılır (boyut küçük kalsın).
 *  - İki saç modelini kafa kemiğine bağlar (çalışırken biri gösterilir).
 *  - Seçilen animasyonları kemik adıyla modele taşır; parmak, ölçek ve kök kanalları atılır.
 *  - meshopt ile sıkıştırır.
 */
import { readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { EXTMeshoptCompression, KHRMeshQuantization } from "@gltf-transform/extensions";
import {
  compactPrimitive,
  dedup,
  meshopt,
  prune,
  resample,
  transformPrimitive,
} from "@gltf-transform/functions";
import { MeshoptEncoder } from "meshoptimizer";

const SRC = process.argv[2];
if (!SRC) {
  console.error('Kullanım: node apps/web/scripts/build-3d.mjs "<kaynak klasörü>"');
  process.exit(1);
}
const OUT = resolve(dirname(fileURLToPath(import.meta.url)), "../public/3d/player.glb");

/** Klasörde adı verilen dosyayı arar (paketlerin iç klasör adları sürüme göre değişebilir). */
function find(name, dir = SRC) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) {
      const r = find(name, p);
      if (r) return r;
    } else if (e === name) return p;
  }
  return null;
}
function need(name) {
  const p = find(name);
  if (!p) throw new Error(`Kaynakta bulunamadı: ${name}`);
  return p;
}

/** Modeldeki adı → çalışma zamanındaki adı. */
const ANIMATIONS = {
  Idle_Loop: "idle",
  Walk_Loop: "walk",
  Jog_Fwd_Loop: "jog",
  Sprint_Loop: "sprint",
  Jump_Start: "jump",
  Roll: "dive",
  Slide_Start: "tackle",
  Hit_Knockback: "fall",
  // Kavga (Halit kararı, 2026-12-04): yumruk, yere yığılma, yerden kalkma.
  Melee_Hook: "punch",
  Death01: "knockdown",
  LayToIdle: "getup",
  Yes: "celebrate",
  Dance_Loop: "dance",
};
const HAIRS = { Hair_Buzzed: "hair_0", Hair_SimpleParted: "hair_1" };
const FINGER = /^(index|middle|ring|pinky|thumb)_/;

const io = new NodeIO()
  .registerExtensions([EXTMeshoptCompression, KHRMeshQuantization])
  .registerDependencies({ "meshopt.encoder": MeshoptEncoder });
await MeshoptEncoder.ready;

const doc = await io.read(need("Superhero_Male_FullBody.gltf"));
const root = doc.getRoot();
const buffer = root.listBuffers()[0];
const skin = root.listSkins()[0];
const joints = skin.listJoints();
const jointByName = new Map(joints.map((j) => [j.getName(), j]));
const scene = root.listScenes()[0];

// --- Malzemeler: düz renk, çalışırken bölgeye göre değiştirilir. ---
const material = (name, rgb, rough = 0.8) =>
  doc
    .createMaterial(name)
    .setBaseColorFactor([...rgb, 1])
    .setRoughnessFactor(rough)
    .setMetallicFactor(0);
const MATS = {
  skin: material("skin", [0.75, 0.52, 0.38]),
  shirt: material("shirt", [0.8, 0.1, 0.1], 0.7),
  shorts: material("shorts", [1, 1, 1], 0.7),
  socks: material("socks", [0.8, 0.1, 0.1], 0.9),
  boots: material("boots", [0.05, 0.05, 0.05], 0.4),
  hair: material("hair", [0.08, 0.06, 0.05], 0.9),
  eyes: material("eyes", [0.05, 0.04, 0.03], 0.3),
};

/** Bağlanma pozundaki (T-poz) yere göre bölge: ayaklar yerde, model +z'ye bakar. */
function region(x, y) {
  if (y > 1.5) return "skin"; // boyun ve kafa
  if (Math.abs(x) > 0.36) return "skin"; // kısa kolun dışı: kollar ve eller
  if (y >= 0.98) return "shirt";
  if (y >= 0.6) return "shorts";
  if (y >= 0.5) return "skin"; // diz
  if (y >= 0.13) return "socks";
  return "boots";
}

for (const node of root.listNodes()) {
  const mesh = node.getMesh();
  if (!mesh) continue;
  for (const prim of mesh.listPrimitives()) {
    // Yalnızca konum, normal ve deri ağırlıkları kalır.
    for (const s of prim.listSemantics()) {
      if (!["POSITION", "NORMAL", "JOINTS_0", "WEIGHTS_0"].includes(s)) prim.setAttribute(s, null);
    }
  }
  if (node.getName() === "Eyebrows") mesh.listPrimitives()[0].setMaterial(MATS.hair);
  else if (node.getName() === "Eyes") mesh.listPrimitives()[0].setMaterial(MATS.eyes);
  else {
    // Gövde: üçgenleri bölgelere dağıt, her bölge ayrı primitive.
    const prim = mesh.listPrimitives()[0];
    const pos = prim.getAttribute("POSITION");
    const idx = prim.getIndices().getArray();
    const buckets = {};
    const v = [0, 0, 0];
    const reg = (i) => (pos.getElement(i, v), region(v[0], v[1]));
    for (let t = 0; t < idx.length; t += 3) {
      const r = [reg(idx[t]), reg(idx[t + 1]), reg(idx[t + 2])];
      // Çoğunluk; üçü farklıysa ilki.
      const pick = r[1] === r[2] ? r[1] : r[0];
      (buckets[pick] ??= []).push(idx[t], idx[t + 1], idx[t + 2]);
    }
    for (const [name, list] of Object.entries(buckets)) {
      const p = prim.clone().setMaterial(MATS[name]);
      const arr = new Uint32Array(list);
      p.setIndices(doc.createAccessor().setType("SCALAR").setArray(arr).setBuffer(buffer));
      mesh.addPrimitive(compactPrimitive(p));
    }
    mesh.removePrimitive(prim);
    prim.dispose();
  }
}

// --- Saçlar: kafa kemiğine bağlı sabit modeller. ---
const head = jointByName.get("Head");
const ibm = skin.getInverseBindMatrices();
const headInverse = ibm.getElement(joints.indexOf(head), []);
for (const [file, name] of Object.entries(HAIRS)) {
  const hairDoc = await io.read(need(`${file}.gltf`));
  const src = hairDoc.getRoot().listMeshes()[0];
  const mesh = doc.createMesh(name);
  for (const sp of src.listPrimitives()) {
    const p = doc.createPrimitive().setMaterial(MATS.hair);
    for (const s of ["POSITION", "NORMAL"]) {
      const a = sp.getAttribute(s);
      p.setAttribute(
        s,
        doc.createAccessor().setType(a.getType()).setArray(a.getArray().slice()).setBuffer(buffer),
      );
    }
    p.setIndices(
      doc
        .createAccessor()
        .setType("SCALAR")
        .setArray(new Uint32Array(sp.getIndices().getArray()))
        .setBuffer(buffer),
    );
    // Model uzayından kafa kemiğinin yerel uzayına.
    transformPrimitive(p, headInverse);
    mesh.addPrimitive(p);
  }
  head.addChild(doc.createNode(name).setMesh(mesh));
}

// --- Animasyonlar: kemik adıyla modelin kemiklerine taşınır. ---
const restPelvis = jointByName.get("pelvis").getTranslation()[2];
for (const file of ["UAL1_Standard.glb", "UAL2_Standard.glb"]) {
  const lib = await io.read(need(file));
  const libPelvis = lib
    .getRoot()
    .listNodes()
    .find((n) => n.getName() === "pelvis")
    .getTranslation()[2];
  // Kalça yüksekliği modelin bacak boyuna göre ölçeklenir (ayak yere bassın).
  const k = restPelvis / libPelvis;
  for (const anim of lib.getRoot().listAnimations()) {
    const name = ANIMATIONS[anim.getName()];
    if (!name) continue;
    const out = doc.createAnimation(name);
    for (const ch of anim.listChannels()) {
      const jn = ch.getTargetNode()?.getName();
      const target = jointByName.get(jn);
      const path = ch.getTargetPath();
      if (!target || jn === "root" || FINGER.test(jn) || path === "scale") continue;
      if (path === "translation" && jn !== "pelvis") continue;
      const s = ch.getSampler();
      const input = s.getInput().getArray().slice();
      const output = s.getOutput().getArray().slice();
      if (path === "translation") for (let i = 0; i < output.length; i++) output[i] *= k;
      const sampler = doc
        .createAnimationSampler()
        .setInterpolation(s.getInterpolation())
        .setInput(doc.createAccessor().setType("SCALAR").setArray(input).setBuffer(buffer))
        .setOutput(
          doc.createAccessor().setType(s.getOutput().getType()).setArray(output).setBuffer(buffer),
        );
      out
        .addSampler(sampler)
        .addChannel(
          doc
            .createAnimationChannel()
            .setTargetNode(target)
            .setTargetPath(path)
            .setSampler(sampler),
        );
    }
  }
}
const missing = Object.values(ANIMATIONS).filter(
  (n) => !root.listAnimations().some((a) => a.getName() === n),
);
if (missing.length) throw new Error(`Eksik animasyon: ${missing.join(", ")}`);

// Eski malzeme ve dokular, kullanılmayan her şey atılır.
for (const m of root.listMaterials()) if (!Object.values(MATS).includes(m)) m.dispose();
for (const t of root.listTextures()) t.dispose();
scene.setName("player");

await doc.transform(
  resample(),
  prune(),
  dedup(),
  meshopt({ encoder: MeshoptEncoder, level: "medium" }),
);
await io.write(OUT, doc);
console.log(`${OUT}: ${(statSync(OUT).size / 1024).toFixed(0)} KB`);

/**
 * 3D tekrarın seyirci modelini üretir: apps/web/public/3d/crowd.glb
 *
 * Kaynak repoda değil: Quaternius "Background Posed Humans" (CC0;
 * https://opengameart.org/content/lowpoly-posed-humans) bir klasöre açılır, yol argüman olarak
 * verilir:
 *
 *   node apps/web/scripts/build-crowd.mjs "<kaynak klasörü>"
 *
 * Ne yapar:
 *  - Seçilen pozların OBJ dosyalarını okur (oturan, sevinen, ayakta, el sallayan; kadın ve erkek).
 *  - Her pozu sadeleştirir (tribünde binlerce kopya olacak, telefonda da akıcı kalsın).
 *  - Boyu 1,75 m'ye ölçekler, ayakları y = 0'a koyar (model zaten +z'ye bakar).
 *  - Renkleri köşe rengine yazar: ten, pantolon ve ayakkabı sabit; tişört köşelerinin alfası 1
 *    (çalışırken takım rengine boyanır, `stands.ts`).
 *  - Her poz ayrı mesh (adı pozun adı), düz gölgeleme için köşeler üçgen başına ayrı.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Document, NodeIO } from "@gltf-transform/core";
import { EXTMeshoptCompression, KHRMeshQuantization } from "@gltf-transform/extensions";
import { meshopt, prune } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";

const SRC = process.argv[2];
if (!SRC) {
  console.error('Kullanım: node apps/web/scripts/build-crowd.mjs "<kaynak klasörü>"');
  process.exit(1);
}
const OUT = resolve(dirname(fileURLToPath(import.meta.url)), "../public/3d/crowd.glb");

const POSES = [
  "Male_Sitting",
  "Male_Sitting_Cheering",
  "Male_Standing",
  "Male_Standing_Waving",
  "Female_Sitting",
  "Female_Sitting_Cheering",
  "Female_Standing",
  "Woman_Standing_Waving",
];
/** Kaynaktaki ayakta duran erkeğin boyu (birim) → 1,75 m. */
const SOURCE_HEIGHT = 3.79;
const HEIGHT = 1.75;
/** Sadeleştirme: üçgenlerin kaçta kaçı kalsın, en çok ne kadar bozulsun (boya göre). */
const KEEP = 0.3;
const MAX_ERROR = 0.02;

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

/** OBJ + MTL: malzeme başına konumlar ve üçgen indisleri, malzeme renkleri. */
function readObj(path) {
  const text = readFileSync(path, "utf8");
  const mtlName = /^mtllib\s+(.+)$/m.exec(text)?.[1]?.trim();
  const colors = {};
  if (mtlName) {
    let current = null;
    for (const line of readFileSync(join(dirname(path), mtlName), "utf8").split(/\r?\n/)) {
      const [k, ...v] = line.trim().split(/\s+/);
      if (k === "newmtl") current = v.join(" ");
      if (k === "Kd" && current) colors[current] = v.slice(0, 3).map(Number);
    }
  }
  const verts = [];
  const groups = {};
  let mat = "default";
  for (const line of text.split(/\r?\n/)) {
    const [k, ...v] = line.trim().split(/\s+/);
    if (k === "v") verts.push(v.slice(0, 3).map(Number));
    else if (k === "usemtl") mat = v.join(" ");
    else if (k === "f") {
      const idx = v.map((s) => Number(s.split("/")[0]) - 1);
      const g = (groups[mat] ??= []);
      for (let i = 1; i + 1 < idx.length; i++) g.push(idx[0], idx[i], idx[i + 1]);
    }
  }
  return { verts, groups, colors };
}

await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;
const doc = new Document();
const buffer = doc.createBuffer();
const scene = doc.createScene("crowd");
const k = HEIGHT / SOURCE_HEIGHT;
let triangles = 0;

for (const pose of POSES) {
  const path = find(`${pose}.obj`);
  if (!path) throw new Error(`Kaynakta bulunamadı: ${pose}.obj`);
  const { verts, groups, colors } = readObj(path);
  const minY = Math.min(...verts.map((v) => v[1]));
  const positions = new Float32Array(verts.flatMap(([x, y, z]) => [x * k, (y - minY) * k, z * k]));
  const outPos = [];
  const outNormal = [];
  const outColor = [];
  for (const [name, list] of Object.entries(groups)) {
    const [simple] = MeshoptSimplifier.simplify(
      new Uint32Array(list),
      positions,
      3,
      Math.max(3, Math.floor((list.length * KEEP) / 3) * 3),
      MAX_ERROR * HEIGHT,
    );
    const rgb = colors[name] ?? [0.5, 0.5, 0.5];
    const shirt = name === "Shirt" ? 1 : 0;
    for (let t = 0; t < simple.length; t += 3) {
      const p = [0, 1, 2].map((j) => {
        const i = simple[t + j] * 3;
        return [positions[i], positions[i + 1], positions[i + 2]];
      });
      const u = p[1].map((c, j) => c - p[0][j]);
      const w = p[2].map((c, j) => c - p[0][j]);
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const len = Math.hypot(...n) || 1;
      for (const q of p) {
        outPos.push(...q);
        outNormal.push(n[0] / len, n[1] / len, n[2] / len);
        outColor.push(...rgb, shirt);
      }
    }
    triangles += simple.length / 3;
  }
  const attr = (type, arr) =>
    doc.createAccessor().setType(type).setArray(new Float32Array(arr)).setBuffer(buffer);
  const prim = doc
    .createPrimitive()
    .setAttribute("POSITION", attr("VEC3", outPos))
    .setAttribute("NORMAL", attr("VEC3", outNormal))
    .setAttribute("COLOR_0", attr("VEC4", outColor));
  const mesh = doc.createMesh(pose).addPrimitive(prim);
  scene.addChild(doc.createNode(pose).setMesh(mesh));
}

const io = new NodeIO()
  .registerExtensions([EXTMeshoptCompression, KHRMeshQuantization])
  .registerDependencies({ "meshopt.encoder": MeshoptEncoder });
await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
await io.write(OUT, doc);
console.log(
  `${OUT}: ${(statSync(OUT).size / 1024).toFixed(0)} KB, ${POSES.length} poz, ` +
    `poz başına ortalama ${Math.round(triangles / POSES.length)} üçgen`,
);

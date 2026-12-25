// node scripts/build-match-face.mjs <makehuman/data>
// MakeHuman CC0. Kaynaklar ve sürüm public/3d/CREDITS.md içinde.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Document, NodeIO } from "@gltf-transform/core";
import { EXTMeshoptCompression, KHRMeshQuantization } from "@gltf-transform/extensions";
import { meshopt } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import { AXES, HEADS } from "./face-types.mjs";
import { Vector3 as V, SphereGeometry, BufferGeometry, Float32BufferAttribute } from "three";

const src = process.argv[2];
function lines(file) {
  const text = readFileSync(join(src, file), "utf8");
  if (!text.includes("released as CC0")) throw Error(file);
  return text.split(/\r?\n/);
}
const vertices = [],
  faces = [];
// MakeHuman'ın yardımcı göz ağı: hedefler gözü kaydırınca bizim küre de onunla gider.
const eyeball = { l: new Set(), r: new Set() };
let group;
for (const line of lines("3dobjs/base.obj")) {
  const [tag, ...args] = line.split(/\s+/);
  if (tag === "v") vertices.push(new V(...args.map(Number)));
  if (tag === "g") group = args[0];
  if (tag === "f" && /^helper-[lr]-eye$/.test(group))
    for (const x of args) eyeball[group[7]].add(parseInt(x, 10) - 1);
  if (tag === "f" && group === "body") {
    faces.push({ group, quad: args.map((x) => parseInt(x, 10) - 1) });
  }
}
function readTarget(path) {
  const result = new Map();
  for (const line of lines("targets/" + path + ".target")) {
    if (/^\d/.test(line)) {
      const [i, ...xyz] = line.split(/\s+/).map(Number);
      result.set(i, new V(...xyz));
    }
  }
  return result;
}
const basis = readTarget("macrodetails/caucasian-male-young");
for (const [i, d] of basis) vertices[i].add(d);
// İfade ağırlıkları birbirinden bağımsız. Boyut ve konum baş kemiğine göre metre.
const expressions = {
  widen: ["eye-left-opened-up", "eye-right-opened-up"],
  blink: ["eye-left-closure", "eye-right-closure"],
  squint: ["eye-left-slit", "eye-right-slit"],
  focus: ["eyebrows-left-down", "eyebrows-right-down"],
  lift: ["eyebrows-left-up", "eyebrows-right-up"],
  jaw: ["mouth-open"],
  smile: ["mouth-corner-puller"],
  grin: ["mouth-upward-retraction"],
};
const scale = new V(0.103, 0.094, 0.094);
const rest = [],
  indices = [],
  region = [],
  origin = [],
  remap = new Map();
for (const { quad } of faces) {
  if (quad.some((i) => vertices[i].y < 6.66)) continue;
  const ids = quad.map((i) => {
    if (!remap.has(i)) {
      const point = vertices[i]
        .clone()
        .sub(new V(0, 8.2, 0.5))
        .multiply(scale);
      point.y += 0.1;
      // Boyun tabanını gövde modelinin içine al.
      const neck = Math.max(0, Math.min(1, (7.12 - vertices[i].y) / 0.4));
      const taper = Math.max(0, Math.min(1, (7.56 - vertices[i].y) / 0.89));
      const back = Math.max(0, Math.min(1, (0.06 - point.z) / 0.048));
      point.x *= 1 - 0.71 * taper * back;

      point.z = point.z * (1 - 0.53 * neck) - 0.028 * neck;
      remap.set(i, rest.length);
      rest.push(point);
      region.push(0);
      origin.push(i);
    }
    return remap.get(i);
  });
  indices.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]);
}
// Dudakların gerisine kavisli ağız içi yüzeyini ekle.
const start = rest.length;
for (let k = 0; k <= 32; k++) {
  const x = (k - 16) * 0.002;
  for (const y of [0.008, 0.046]) {
    rest.push(new V(x, y, (y < 0.02 ? 0.057 : 0.099) - 22 * x * x));
    region.push(2);
    origin.push(-1);
  }
  const a = start + k * 2;
  if (k) indices.push(a - 2, a, a + 1, a - 2, a + 1, a - 1);
}
for (const sign of [-1, 1]) {
  const eye = new SphereGeometry(1, 24, 16);
  const offset = rest.length;
  for (let i = 0; i < eye.attributes.position.count; i++) {
    const p = new V().fromBufferAttribute(eye.attributes.position, i);
    rest.push(p.multiply(new V(0.0157, 0.0143, 0.0147)).add(new V(sign * 0.0305, 0.1001, 0.0759)));
    region.push(1);
    origin.push(sign < 0 ? "r" : "l");
  }
  for (const i of eye.index.array) indices.push(i + offset);
}
const flat = (points) => points.flatMap((p) => p.toArray());
function normals(points) {
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(flat(points), 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return points.map((_, i) => new V().fromBufferAttribute(g.attributes.normal, i));
}
const normal = normals(rest);
// Yüzün çukur bölgelerinde çevre ışığı kaybını yaklaşık katı açıdan hesapla.
const areas = new Float64Array(rest.length);
const u = new V(),
  v = new V();
for (let i = 0; i < indices.length; i += 3) {
  const a = indices[i],
    b = indices[i + 1],
    c = indices[i + 2];
  const weight = u.subVectors(rest[b], rest[a]).cross(v.subVectors(rest[c], rest[a])).length() / 6;
  areas[a] += weight;
  areas[b] += weight;
  areas[c] += weight;
}
const uv = [];
for (let i = 0; i < rest.length; i++) {
  let shade = 0;
  if (!region[i])
    for (let j = 0; j < rest.length; j++) {
      u.subVectors(rest[j], rest[i]);
      const r = u.lengthSq();
      if (r < 1e-9 || r > 0.0016) continue;
      const a = normal[i].dot(u),
        b = -normal[j].dot(u);
      if (a > 0 && b > 0)
        shade += ((((a * b) / r) * areas[j]) / (r * Math.PI + areas[j])) * (1 - r / 0.0016);
    }
  uv.push(region[i] / 3, Math.exp(-1.75 * shade));
}
const doc = new Document();
const buffer = doc.createBuffer();
const attr = (type, values) =>
  doc.createAccessor().setType(type).setArray(new Float32Array(values)).setBuffer(buffer);
const primitive = doc
  .createPrimitive()
  .setIndices(
    doc.createAccessor().setType("SCALAR").setArray(new Uint16Array(indices)).setBuffer(buffer),
  )
  .setAttribute("POSITION", attr("VEC3", flat(rest)))
  .setAttribute("NORMAL", attr("VEC3", flat(normal)))
  .setAttribute("TEXCOORD_0", attr("VEC2", uv));

// Kafa tipleri ve yüz ölçüleri. Her biri birkaç MakeHuman hedefinin toplamıdır; oyuncunun kafası
// çalışma anında bunların karışımından kurulur (`head-bake.ts`). İfade değil, kalıcı biçimdir.
const cache = new Map();
function target(path) {
  if (!cache.has(path)) cache.set(path, readTarget(path));
  return cache.get(path);
}
/** `ad` tek hedef, `*` sol ve sağ çifti, `ad-` / `ad+` azalan ve artan ucu. */
function resolve(name) {
  const full = name.endsWith("+")
    ? name.slice(0, -1) + "-incr"
    : name.endsWith("-")
      ? name.slice(0, -1) + "-decr"
      : name;
  return full.includes("*") ? [full.replace("*", "l"), full.replace("*", "r")] : [full];
}
const skull = rest
  .map((p, i) => i)
  .filter((i) => !region[i] && rest[i].y > 0.06 && rest[i].z < 0.03);
function shapeOf(recipe, align) {
  const sum = new Map();
  for (const [name, weight] of Object.entries(recipe))
    for (const path of resolve(name))
      for (const [i, d] of target(path)) {
        if (!sum.has(i)) sum.set(i, new V());
        sum.get(i).addScaledVector(d, weight);
      }
  const at = (i) => (sum.get(i) ?? new V()).clone().multiply(scale);
  const eye = {};
  for (const side of ["l", "r"]) {
    eye[side] = new V();
    for (const i of eyeball[side]) eye[side].addScaledVector(at(i), 1 / eyeball[side].size);
  }
  // Ağız içi, dudak birleşiminin ortasını izler.
  const lips = rest
    .map((p, i) => i)
    .filter(
      (i) => !region[i] && Math.abs(rest[i].x) < 0.012 && Math.abs(rest[i].y - 0.034) < 0.006,
    );
  const mouth = new V();
  for (const i of lips) mouth.addScaledVector(at(origin[i]), 1 / lips.length);
  const delta = origin.map((o) => (o === -1 ? mouth.clone() : (eye[o]?.clone() ?? at(o))));
  if (align) {
    // Boy farkı bütün başı kaydırır: kafatası yerinde ve aynı büyüklükte kalsın.
    const mean = new V(),
      center = new V();
    for (const i of skull) {
      mean.addScaledVector(delta[i], 1 / skull.length);
      center.addScaledVector(rest[i], 1 / skull.length);
    }
    let num = 0,
      den = 0;
    for (const i of skull) {
      const p = rest[i].clone().sub(center);
      num += p.dot(delta[i].clone().sub(mean));
      den += p.lengthSq();
    }
    const grow = (num / den) * 0.75;
    delta.forEach((d, i) =>
      d.sub(mean).addScaledVector(rest[i].clone().sub(center), -grow / (1 + grow)),
    );
  }
  // Boyun ucu gövdenin içindedir; biçim oraya sönerek iner. Çenenin altı çeneyle birlikte gider,
  // yoksa uzayan çene boyunla kırışır.
  delta.forEach((d, i) => {
    const under = Math.max(0, Math.min(1, (rest[i].z - 0.02) / 0.04));
    const t = Math.max(0, Math.min(1, (rest[i].y + 0.05 + 0.03 * under) / 0.045));
    d.multiplyScalar(t * t * (3 - 2 * t));
  });
  return delta;
}
const shapes = [
  ...HEADS.map((h) => [h.name, shapeOf(h.recipe, true)]),
  ...Object.entries(AXES).map(([name, recipe]) => [name, shapeOf(recipe, false)]),
];
const identities = shapes.map(([name, delta], k) => {
  // 0,05 mm adım gözle görülmez ve iyi sıkışır. Erim adımın tam katıdır: en uç köşe taşmasın.
  const grid = 0.00005;
  const reach = Math.ceil(Math.max(...flat(delta).map(Math.abs)) / grid) * grid;
  const packed = Int16Array.from(
    flat(delta).map((x) => Math.round(((Math.round(x / grid) * grid) / reach) * 32767)),
  );
  primitive.setAttribute(
    "_S" + k,
    doc.createAccessor().setType("VEC3").setArray(packed).setNormalized(true).setBuffer(buffer),
  );
  return [name, reach];
});

for (const [name, paths] of Object.entries(expressions)) {
  const delta = rest.map(() => new V());
  for (const file of paths) {
    for (const [i, p] of readTarget("expression/units/caucasian/" + file)) {
      if (remap.has(i)) delta[remap.get(i)].add(p.multiply(scale));
    }
  }
  const next = normals(rest.map((p, i) => p.clone().add(delta[i])));
  const target = doc
    .createPrimitiveTarget(name)
    .setAttribute("POSITION", attr("VEC3", flat(delta)))
    .setAttribute("NORMAL", attr("VEC3", flat(next.map((n, i) => n.sub(normal[i])))));
  primitive.addTarget(target);
}
const mesh = doc
  .createMesh("MatchFace")
  .addPrimitive(primitive)
  .setWeights(Object.keys(expressions).map(() => 0))
  .setExtras({ shapes: identities });
doc.createScene().addChild(doc.createNode("MatchFace").setMesh(mesh));
await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions([EXTMeshoptCompression, KHRMeshQuantization])
  .registerDependencies({ "meshopt.encoder": MeshoptEncoder });
await doc.transform(meshopt({ encoder: MeshoptEncoder, level: "medium", quantizePosition: 14 }));
// Uzak baş aynı köşelerin seyrek dizinidir: biçim ve boya ortak, yalnızca üçgen azalır.
// Sıkıştırma köşeleri yeniden sıralar; dizin bu yüzden en sonda, son sıraya göre çıkarılır.
await MeshoptSimplifier.ready;
// Normale duyarlı sadeleştirme bu sürümde deneysel sayılıyor.
MeshoptSimplifier.useExperimentalFeatures = true;
const node = doc.getRoot().listNodes()[0];
const [sx] = node.getScale(),
  [, , tz] = node.getTranslation();
const final = (name) => primitive.getAttribute(name);
const total = final("POSITION").getCount();
const read = (name, size) => {
  const out = new Float32Array(total * size),
    e = [];
  for (let i = 0; i < total; i++) out.set(final(name).getElement(i, e).slice(0, size), i * size);
  return out;
};
const points = read("POSITION", 3).map((x) => x * sx),
  facing = read("NORMAL", 3),
  zone = read("TEXCOORD_0", 2);
const skinTriangles = [],
  eyeTriangles = [];
const order = primitive.getIndices().getArray();
for (let i = 0; i < order.length; i += 3) {
  const ids = [...order.slice(i, i + 3)];
  const part = zone[ids[0] * 2];
  if (part < 0.16) skinTriangles.push(...ids);
  // Kürenin yalnızca kapaktan görünen önü.
  else if (part < 0.5 && ids.every((k) => points[k * 3 + 2] + tz > 0.081))
    eyeTriangles.push(...ids);
}
// Dudak birleşimi sadeleşince ağız yırtılıyor, içinden açık renk sızıyordu: dudaklar kilitli kalır.
const lipLock = Uint8Array.from({ length: total }, (_, i) => {
  const [x, y, z] = [0, 1, 2].map((k) => points[i * 3 + k] + node.getTranslation()[k]);
  return Number(Math.abs(x) < 0.03 && y > 0.024 && y < 0.045 && z > 0.074);
});
const reduce = (list, count) =>
  MeshoptSimplifier.simplifyWithAttributes(
    new Uint32Array(list),
    points,
    3,
    facing,
    3,
    [0.012, 0.012, 0.012],
    lipLock,
    Math.min(count * 3, list.length),
    1,
  )[0];
const distant = [...reduce(skinTriangles, 1900), ...reduce(eyeTriangles, 60)];
const slots = new Uint16Array(total * 2);
if (distant.length > slots.length) throw Error("uzak dizin sığmadı: " + distant.length);
slots.set(distant);
primitive.setAttribute(
  "_FAR",
  doc.createAccessor().setType("VEC2").setArray(slots).setBuffer(buffer),
);
mesh.setExtras({ ...mesh.getExtras(), far: distant.length });
console.log(
  "kilit",
  lipLock.reduce((a, b) => a + b, 0),
);
console.log("köşe", total, "uzak üçgen", distant.length / 3, "biçim", identities.length);
await io.write(fileURLToPath(new URL("../public/3d/face.glb", import.meta.url)), doc);

import { Matrix4, Mesh, SkinnedMesh, Vector3 } from "three";
import { FACE_OFFSET_Y } from "./head-bake";
import { necks, facePixel, hairLift, headVertex, matchHeads } from "./software-face";
import type { Kit } from "./players";

// WebGL 2 bulunmadığında aynı glTF üçgenlerini animasyon iskeletinden dünya
// koordinatlarına taşır. Derinlik olarak 1/z kullanılır (büyük değer önde).
const hex = (s: string) => parseInt(s.slice(1), 16);
function kitColor(kit: Kit, x: number, y: number) {
  if (Math.abs(x) > 0.195) return hex(kit.sleeve ?? kit.primary);
  const mark =
    kit.pattern === "verticalStripes"
      ? Math.cos(x * 46) > 0
      : kit.pattern === "horizontalStripes"
        ? Math.cos(y * 40) > 0
        : kit.pattern === "halves"
          ? x > 0
          : kit.pattern === "sash"
            ? Math.abs(x + y - 1.325) < 0.07
            : kit.pattern === "chestBand"
              ? Math.abs(y - 1.34) < 0.07
              : false;
  return hex(mark ? kit.secondary : kit.primary);
}
function partColor(mesh: Mesh, kit: Kit, x: number, y: number, skin: number) {
  if (mesh.name === "goal-frame") return 0xffffff;
  if (mesh.name === "Boot") return 0x211a27;
  if (mesh.name === "shorts") return hex(kit.secondary);
  if (mesh.name === "legs") return y < 0.4 ? hex(kit.primary) : skin;
  if (
    mesh.name.includes("Hair") ||
    (!Array.isArray(mesh.material) && mesh.material.name) === "hair"
  )
    return 0x30201c;
  if (mesh.name === "MatchFace") return skin;
  if (
    (!Array.isArray(mesh.material) && mesh.material.name) === "shirt" &&
    y < 1.592 &&
    Math.abs(x) < 0.365
  )
    return kitColor(kit, x, y);
  return skin;
}
function cacheMesh(mesh: Mesh, kit: Kit, skin: number) {
  const head = matchHeads.get(mesh);
  const neck = necks.get(mesh);
  const inverse = head && mesh.matrix.clone().invert();
  const geo = mesh.geometry,
    attr = geo.getAttribute("position");
  const count = attr.count;
  const vertices = new Float32Array(3 * count);
  const colors = new Uint32Array(count);
  const p = new Vector3();
  const indices = new Uint16Array(4 * count);
  const weights = new Float32Array(4 * count);
  const skinned = mesh instanceof SkinnedMesh;
  const bone = geo.getAttribute("skinIndex"),
    weight = geo.getAttribute("skinWeight");
  // dressBottoms bacakları metre cinsinden kurar, o bağlama matrisinin
  // tersi formayı da aynı dinlenme uzayına getirir.
  const legs = mesh.parent?.getObjectByName("legs");
  const rest = legs instanceof SkinnedMesh ? legs.bindMatrix.clone().invert() : new Matrix4();
  for (let i = 0; i < count; i++) {
    if (head && inverse) {
      p.fromArray(head.data, i * 8);
      colors[i] = headVertex(
        head.look,
        head.rest[i * 3]!,
        head.rest[i * 3 + 1]! + FACE_OFFSET_Y,
        head.rest[i * 3 + 2]!,
        !!head.eyes[i],
      );
      p.y += hairLift(head.look, p.x, p.y, p.z);
      p.applyMatrix4(inverse).toArray(vertices, i * 3);
      continue;
    }
    p.fromBufferAttribute(attr, i);
    if (skinned) {
      p.applyMatrix4(mesh.bindMatrix);
      for (let j = 0; j < 4; j++) {
        indices[i * 4 + j] = bone.getComponent(i, j) * 16;
        weights[i * 4 + j] = weight.getComponent(i, j);
      }
    }
    p.toArray(vertices, i * 3);
    if (skinned) p.applyMatrix4(rest);
    colors[i] = partColor(mesh, kit, p.x, p.y, neck?.skin ?? skin);
    if (neck && Math.abs(p.x) > 0.072 && Math.abs(p.x) < 0.35 && p.y > 1.27 && p.y < 1.565) {
      colors[i] = kitColor(kit, p.x, p.y);
    }
    // Eski gömülü başın yeni yüzü örtmesini engelle. Boyun kesiti metre cinsindendir.
    if (neck && legs instanceof SkinnedMesh && p.y > 1.54 && Math.abs(p.x) < 0.15) {
      const t = Math.min(1, (p.y - 1.54) / 0.08);
      const scale = Math.min(
        1,
        (0.064 - 0.047 * t) / Math.max(0.001, Math.hypot(p.x, p.z + 0.032)),
      );
      p.x *= scale;
      p.z = (p.z + 0.032) * scale - 0.032;
      p.y = Math.min(p.y, 1.633);
      p.applyMatrix4(legs.bindMatrix).toArray(vertices, i * 3);
    }
  }
  const triangles = geo.index?.array ?? Uint32Array.from({ length: count }, (_, i) => i);
  const screen = new Float32Array(count * 3);
  return { vertices, colors, indices, weights, triangles, screen, geo, head, neck, skin };
}
export function rasterizer() {
  const cache = new WeakMap<Mesh, ReturnType<typeof cacheMesh>>();
  const transform = new Matrix4(),
    local = new Matrix4();
  const updated = new Set<SkinnedMesh["skeleton"]>();
  let w = 0,
    h = 0,
    pixels: Uint32Array = new Uint32Array(0),
    depth = new Float32Array(0);
  function start(width: number, height: number, out: Uint32Array) {
    w = width;
    h = height;
    pixels = out;
    if (depth.length !== w * h) depth = new Float32Array(w * h);
    else depth.fill(0);
    updated.clear();
  }
  function draw(mesh: Mesh, kit: Kit, skin: number, vp: Matrix4) {
    // WebGL katmanları işlemcide açılmaz. Saç hacmi yüz köşelerine işlendi.
    if (mesh.name === "HairShell") return;
    let part = cache.get(mesh);
    if (
      !part ||
      part.geo !== mesh.geometry ||
      part.head !== matchHeads.get(mesh) ||
      part.neck !== necks.get(mesh) ||
      part.skin !== skin
    ) {
      part = cacheMesh(mesh, kit, skin);
      cache.set(mesh, part);
    }
    const { vertices: v, indices, weights, triangles, colors, screen: s } = part;
    const bones = mesh instanceof SkinnedMesh ? mesh.skeleton : null;
    if (bones && !updated.has(bones)) {
      bones.update();
      updated.add(bones);
    }
    local.copy(mesh.matrixWorld);
    if (mesh instanceof SkinnedMesh) local.multiply(mesh.bindMatrixInverse);
    const m = transform.multiplyMatrices(vp, local).elements;
    for (let i = 0, j = 0; i < v.length; i += 3, j += 4) {
      const x = v[i]!,
        y = v[i + 1]!,
        z = v[i + 2]!;
      let a = x,
        b = y,
        c = z;
      if (bones) {
        a = b = c = 0;
        const mat = bones.boneMatrices;
        for (let k = j; k < j + 4; k++) {
          const weight = weights[k]!;
          if (!weight) continue;
          const o = indices[k]!;
          a += weight * (mat[o]! * x + mat[o + 4]! * y + mat[o + 8]! * z + mat[o + 12]!);
          b += weight * (mat[o + 1]! * x + mat[o + 5]! * y + mat[o + 9]! * z + mat[o + 13]!);
          c += weight * (mat[o + 2]! * x + mat[o + 6]! * y + mat[o + 10]! * z + mat[o + 14]!);
        }
      }
      const d = m[3] * a + m[7] * b + m[11] * c + m[15];
      const inv = d > 0.1 ? 1 / d : 0;
      s[i] = (1 + (m[0] * a + m[4] * b + m[8] * c + m[12]) * inv) * w * 0.5;
      s[i + 1] = (1 - (m[1] * a + m[5] * b + m[9] * c + m[13]) * inv) * h * 0.5;
      s[i + 2] = inv;
    }
    const limit = Math.min(mesh.geometry.drawRange.count, triangles.length);
    for (let k = 0; k + 2 < limit; k += 3) {
      const i = triangles[k]! * 3,
        j = triangles[k + 1]! * 3,
        l = triangles[k + 2]! * 3;
      const x = s[i]!,
        y = s[i + 1]!,
        z = s[i + 2]!,
        x1 = s[j]!,
        y1 = s[j + 1]!,
        z1 = s[j + 2]!,
        x2 = s[l]!,
        y2 = s[l + 1]!,
        z2 = s[l + 2]!;
      if (!z || !z1 || !z2) continue;
      const ax = x1 - x,
        ay = y1 - y,
        bx = x2 - x,
        by = y2 - y,
        area = ax * by - ay * bx;
      if (area >= -0.003) continue;
      const left = Math.max(0, Math.ceil(Math.min(x, x1, x2) - 0.5)),
        right = Math.min(w - 1, Math.floor(Math.max(x, x1, x2) - 0.5));
      if (left > right) continue;
      const top = Math.max(0, Math.ceil(Math.min(y, y1, y2) - 0.5)),
        bottom = Math.min(h - 1, Math.floor(Math.max(y, y1, y2) - 0.5));
      if (top > bottom) continue;
      const rgb = colors[triangles[k]!]!;
      const dz1 = ((z1 - z) * h) / z,
        dz2 = ((z2 - z) * h) / z;
      const nx = ay * dz2 - by * dz1,
        ny = bx * dz1 - ax * dz2;
      const light =
        0.74 +
        (0.36 * (0.65 * ny + 0.35 * nx - area * 0.55)) / Math.sqrt(nx * nx + ny * ny + area * area);
      const shade =
        0xff000000 |
        Math.min(255, (rgb >> 16) * light) |
        (Math.min(255, ((rgb >> 8) & 255) * light) << 8) |
        (Math.min(255, (rgb & 255) * light) << 16);
      for (let r = top; r <= bottom; r++)
        for (let col = left; col <= right; col++) {
          const u = ((col + 0.5 - x) * by - (r + 0.5 - y) * bx) / area;
          if (u < 0 || u > 1) continue;
          const t = ((r + 0.5 - y) * ax - (col + 0.5 - x) * ay) / area;
          if (t < 0 || t + u > 1) continue;
          const at = r * w + col,
            inv = z + (z1 - z) * u + (z2 - z) * t;
          if (inv <= depth[at]!) continue;
          pixels[at] = part.head
            ? facePixel(rgb, colors[triangles[k + 1]!]!, colors[triangles[k + 2]!]!, u, t, light)
            : shade;
          depth[at] = inv;
        }
    }
  }
  return {
    start,
    draw,
    depthAt: (x: number, y: number) =>
      x < 0 || y < 0 || x >= w || y >= h ? 0 : (depth[Math.floor(y) * w + Math.floor(x)] ?? 0),
  };
}

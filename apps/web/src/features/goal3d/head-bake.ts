import * as THREE from "three";
import type { FaceLook } from "./face-look";

// Oyuncunun kafası: MakeHuman biçimlerinin (köken, yaş, kemik) karışımı. Karışım bir kez
// işlemcide hesaplanır ve küçük bir dokuya yazılır; yüz, uzak baş ve saç kabuğu köşe başına
// oradan okur. Tek geometri bütün oyuncularda ortak kalır, çizimde ek hesap olmaz.

// Ortak düşey kaydırma, sıkıştırılmış yüzün dinlenme koordinatlarını değiştirmez.
export const FACE_OFFSET_Y = -0.016;
/** Dokunun eni: köşe başına yan yana iki piksel (konum, normal). */
const WIDTH = 256;

export type HeadLibrary = {
  /** Baş kemiğine göre metre, köşe başına üç sayı. */
  rest: Float32Array;
  shapes: Map<string, Float32Array>;
  /** Köşe göz küresinde mi. */
  eyeball: Uint8Array;
  index: ArrayLike<number>;
  /** Uzak başın dizini (aynı köşeler, az üçgen). */
  far: Uint16Array;
};
const libraries = new WeakMap<THREE.BufferGeometry, HeadLibrary>();

/** Biçimler köşe niteliği olarak gelir; ilk kullanımda ayrılır ki ekran kartına yüklenmesin. */
export function headLibrary(face: THREE.Mesh): HeadLibrary {
  const geometry = face.geometry;
  const known = libraries.get(geometry);
  if (known) return known;
  face.updateMatrix();
  const at = geometry.getAttribute("position");
  const rest = new Float32Array(at.count * 3);
  const zone = geometry.getAttribute("uv");
  const eyeball = Uint8Array.from({ length: at.count }, (_, i) =>
    Number(zone.getX(i) > 0.16 && zone.getX(i) < 0.5),
  );
  const p = new THREE.Vector3();
  for (let i = 0; i < at.count; i++)
    p.fromBufferAttribute(at, i)
      .applyMatrix4(face.matrix)
      .toArray(rest, i * 3);
  const shapes = new Map<string, Float32Array>();
  const listed = (face.userData.shapes ?? []) as [string, number][];
  listed.forEach(([name, reach], k) => {
    const packed = geometry.getAttribute("_s" + k);
    const delta = new Float32Array(at.count * 3);
    for (let i = 0; i < at.count; i++) {
      delta[i * 3] = packed.getX(i) * reach;
      delta[i * 3 + 1] = packed.getY(i) * reach;
      delta[i * 3 + 2] = packed.getZ(i) * reach;
    }
    shapes.set(name, delta);
    geometry.deleteAttribute("_s" + k);
  });
  const slots = geometry.getAttribute("_far");
  const far = new Uint16Array((face.userData.far as number | undefined) ?? 0);
  for (let i = 0; i < far.length; i++) far[i] = i % 2 ? slots.getY(i >> 1) : slots.getX(i >> 1);
  geometry.deleteAttribute("_far");
  const library = { rest, shapes, eyeball, index: geometry.index!.array, far };
  libraries.set(geometry, library);
  return library;
}

/** Göz küresinin dinlenme konumu ve yarıçapları (`build-match-face.mjs`). */
const EYE = [0.0305, 0.1001, 0.0759] as const;
const EYE_RADIUS = [0.0157, 0.0143, 0.0147] as const;

/**
 * Karışan biçimler kapağı gözden ayrı oynatır; küre alt kapağı delip gri leke gibi çıkıyordu.
 * Kapak, küreye dinlenme ağındakinden daha fazla yaklaşamaz.
 */
function keepLids(library: HeadLibrary, shaped: Float32Array) {
  const { rest, eyeball } = library;
  for (const side of [-1, 1]) {
    const anchor = eyeball.findIndex((on, i) => on === 1 && rest[i * 3]! * side > 0) * 3;
    if (anchor < 0) return;
    const shift = [0, 1, 2].map((k) => shaped[anchor + k]! - rest[anchor + k]!);
    const from = [EYE[0] * side, EYE[1], EYE[2]];
    const reach = (points: Float32Array, i: number, offset: number[]) =>
      Math.hypot(
        ...EYE_RADIUS.map((radius, k) => (points[i + k]! - from[k]! - offset[k]!) / radius),
      );
    for (let i = 0; i < rest.length; i += 3) {
      if (eyeball[i / 3] || rest[i]! * side < 0) continue;
      const before = reach(rest, i, [0, 0, 0]);
      if (before > 1.6) continue;
      const wanted = Math.max(before, 1.03);
      const after = reach(shaped, i, shift);
      if (after >= wanted) continue;
      const push = 1 + (wanted / after - 1) * (1 - step(before, 1.2, 1.6));
      for (let k = 0; k < 3; k++) {
        const center = from[k]! + shift[k]!;
        shaped[i + k] = center + (shaped[i + k]! - center) * push;
      }
    }
  }
}

const step = (x: number, a: number, b: number) => THREE.MathUtils.smoothstep(x, a, b);

/** Karışımı uygular: köşe başına konum ve normal, `HEAD_GLSL`'in okuduğu düzende. */
type Contour = { jaw: number; chin: number; cheek: number; noseWidth: number; bridge: number };

export function bakeHead(
  library: HeadLibrary,
  head: FaceLook["head"],
  out: Float32Array,
  contour?: Contour,
) {
  const { rest, index } = library;
  const shaped = new Float32Array(rest);
  for (const [name, weight] of head) {
    const delta = library.shapes.get(name);
    if (delta) for (let i = 0; i < shaped.length; i++) shaped[i]! += delta[i]! * weight;
  }
  keepLids(library, shaped);
  for (let i = 0; i < rest.length; i += 3) {
    const y = rest[i + 1]!,
      z = rest[i + 2]!,
      side = Math.sign(rest[i]!);
    // Kepçe duran kulağı başa yatır.
    const ear =
      Math.max(Math.abs(rest[i]!) - 0.0735, 0) * step(y, 0.05, 0.062) * (1 - step(y, 0.118, 0.126));
    shaped[i]! -= side * ear * 0.3;
    // Ağın dudak köşeleri aşağı bakar; dinlenen yüz küskün durmasın.
    const wide = Math.abs(rest[i]!);
    shaped[i + 1]! +=
      0.0014 *
      step(wide, 0.009, 0.026) *
      (1 - step(wide, 0.03, 0.05)) *
      (1 - step(Math.abs(y - 0.034), 0.008, 0.022)) *
      step(z, 0.05, 0.07);
    // Yerel biçim düzeltmeleri normal hesabından önce, kimlik değişiminde bir kez.
    // Göz kapaklarını, dudak birleşimini ve ense dikişini sabit bırak.
    if (contour && z > 0 && !library.eyeball[i / 3]) {
      const jaw = step(y, -0.015, 0.015) * (1 - step(y, 0.029, 0.067)) * step(wide, 0.028, 0.052);
      const cheek = step(y, 0.041, 0.068) * (1 - step(y, 0.071, 0.088)) * step(wide, 0.024, 0.043);
      const nose =
        step(y, 0.048, 0.06) *
        (1 - step(y, 0.075, 0.097)) *
        (1 - step(wide, 0.01, 0.022)) *
        step(z, 0.075, 0.09);
      const chin = step(z, 0.049, 0.078) * (1 - step(y, 0.008, 0.027)) * step(y, -0.018, -0.001);
      shaped[i]! +=
        side * (jaw * contour.jaw * 0.022 + cheek * contour.cheek * 0.003) +
        rest[i]! * nose * contour.noseWidth;
      shaped[i + 2]! += chin * contour.chin * 0.75 + nose * contour.bridge * 0.003;
    }
    // Taban ağın dudakları hafif aralıktır; dinlenirken birbirine değsin. Ağzı mimik açar.
    const seam = y - 0.034 - 0.0011 * Math.sin(Math.min(1, wide / 0.0265) * 6);
    shaped[i + 1]! -=
      Math.sign(seam) *
      0.0011 *
      (1 - step(Math.abs(seam), 0.0012, 0.006)) *
      (1 - step(wide, 0.02, 0.028)) *
      step(z, 0.07, 0.085);
    // Yalnızca baş kemiğini izleyen ense ucunu hareketli boynun içine göm.
    const base = 0.56 * (1 - step(y, -0.035, 0.009)) * (1 - step(z, 0.01, 0.049));
    shaped[i]! *= 1 - base;
    shaped[i + 2]! += (-0.024 - shaped[i + 2]!) * base;
    // MakeHuman'ın kafa kalıpları tepeyi düzler; saçsız başta düz durur.
    const crown = step(y, 0.15, 0.2) * Math.max(0, 1 - (rest[i]! / 0.066) ** 2);
    shaped[i + 1]! += FACE_OFFSET_Y + 0.0035 * crown;
  }
  const normal = new Float32Array(rest.length);
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i]! * 3,
      b = index[i + 1]! * 3,
      c = index[i + 2]! * 3;
    const ux = shaped[b]! - shaped[a]!,
      uy = shaped[b + 1]! - shaped[a + 1]!,
      uz = shaped[b + 2]! - shaped[a + 2]!;
    const vx = shaped[c]! - shaped[a]!,
      vy = shaped[c + 1]! - shaped[a + 1]!,
      vz = shaped[c + 2]! - shaped[a + 2]!;
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    for (const k of [a, b, c]) {
      normal[k]! += nx;
      normal[k + 1]! += ny;
      normal[k + 2]! += nz;
    }
  }
  for (let i = 0, o = 0; i < rest.length; i += 3, o += 8) {
    const length = Math.hypot(normal[i]!, normal[i + 1]!, normal[i + 2]!) || 1;
    for (let k = 0; k < 3; k++) {
      out[o + k] = shaped[i + k]!;
      out[o + 4 + k] = normal[i + k]! / length;
    }
  }
}

/** Oyuncunun baş dokusu; kimlik değişince aynı doku yeniden yazılır. */
export function headTexture(library: HeadLibrary) {
  const pixels = (library.rest.length / 3) * 2;
  const height = Math.ceil(pixels / WIDTH);
  const texture = new THREE.DataTexture(
    new Float32Array(WIDTH * height * 4),
    WIDTH,
    height,
    THREE.RGBAFormat,
    THREE.FloatType,
  );
  return {
    texture,
    write(head: FaceLook["head"], contour?: Contour) {
      bakeHead(library, head, texture.image.data as unknown as Float32Array, contour);
      texture.needsUpdate = true;
    },
  };
}

/** `shapedHead(köşe)`: biçimlenmiş konum; `shapedNormal(köşe)`: onun normali. */
export const HEAD_GLSL = /* glsl */ `
uniform highp sampler2D uHead;
vec3 headTexel(int at){return texelFetch(uHead,ivec2(at%${WIDTH},at/${WIDTH}),0).xyz;}
vec3 shapedHead(int id){return headTexel(id*2);}
vec3 shapedNormal(int id){return headTexel(id*2+1);}
`;

const sparse = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
/** Uzak baş: aynı köşe nitelikleri, seyrek dizin, mimiksiz. Bütün oyuncularda ortaktır. */
export function farHead(face: THREE.Mesh) {
  const known = sparse.get(face.geometry);
  if (known) return known;
  const far = new THREE.BufferGeometry();
  for (const name of ["position", "normal", "uv"])
    far.setAttribute(name, face.geometry.getAttribute(name));
  far.setIndex(new THREE.BufferAttribute(headLibrary(face).far, 1));
  sparse.set(face.geometry, far);
  return far;
}

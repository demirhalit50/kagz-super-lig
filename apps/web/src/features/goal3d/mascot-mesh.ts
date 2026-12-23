import * as THREE from "three";

/**
 * Peluş maskotun yüzeyi (Burak, 2026-12-23): yumuşak birleşen toplardan bir uzaklık alanı kurulur
 * ve ağa çevrilir ("surface nets"). Burun kafaya, kulak tepeye dikişsiz kaynaşır, renkler de
 * birleşme yerinde karışır; dosya yok. Metre, yüz +z.
 */
export type Vec3 = [number, number, number];
export type Rgb = readonly [number, number, number];

export interface Blob {
  /** Elips (merkez, yarıçaplar) ya da iki ucu farklı kalınlıkta çubuk. */
  c: Vec3;
  r: Vec3;
  to?: Vec3;
  end?: number;
  /** Çubuk: önden arkaya basıklık (kulak, yele). */
  flat?: number;
  color: Rgb;
  /** Komşusuyla kaynaşma payı (m). */
  k: number;
  /** Yüzeyden oyar (açık ağız). */
  cut?: boolean;
}

/** Parçayı saran küre: uzaktaki parça hesaba girmez. */
const reach = new WeakMap<Blob, [number, number, number, number]>();
function sphereOf(b: Blob): [number, number, number, number] {
  let s = reach.get(b);
  if (!s) {
    const [x, y, z] = b.c;
    if (b.to) {
      const [u, v, w] = b.to;
      s = [(x + u) / 2, (y + v) / 2, (z + w) / 2, 0];
      s[3] = Math.hypot(x - u, y - v, z - w) / 2 + Math.max(b.r[0], b.end!);
    } else s = [x, y, z, Math.max(...b.r)];
    reach.set(b, s);
  }
  return s;
}

/** Kaynaşan uzaklık; `out` verilirse o noktanın rengi de yazılır. */
export function distance(blobs: readonly Blob[], x: number, y: number, z: number, out?: number[]) {
  let d = 1e3;
  for (const b of blobs) {
    const s = sphereOf(b);
    const sx = x - s[0];
    const sy = y - s[1];
    const sz = z - s[2];
    const far = Math.sqrt(sx * sx + sy * sy + sz * sz) - s[3];
    if (b.cut ? far > 0.02 : far > d + b.k) continue;
    let e: number;
    const px = x - b.c[0];
    const py = y - b.c[1];
    const pz = z - b.c[2];
    if (b.to) {
      const ax = b.to[0] - b.c[0];
      const ay = b.to[1] - b.c[1];
      const az = b.to[2] - b.c[2];
      const u = Math.max(
        0,
        Math.min(1, (px * ax + py * ay + pz * az) / (ax * ax + ay * ay + az * az)),
      );
      const f = b.flat ?? 1;
      const [qx, qy, qz] = [px - u * ax, py - u * ay, (pz - u * az) * f];
      e =
        Math.sqrt(qx * qx + qy * qy + qz * qz) / (f > 1 ? 1 + (f - 1) * 0.35 : 1) -
        (b.r[0] + (b.end! - b.r[0]) * u);
    } else {
      const [rx, ry, rz] = b.r;
      const [qx, qy, qz] = [px / rx, py / ry, pz / rz];
      const [gx, gy, gz] = [qx / rx, qy / ry, qz / rz];
      const k0 = Math.sqrt(qx * qx + qy * qy + qz * qz);
      const k1 = Math.sqrt(gx * gx + gy * gy + gz * gz);
      e = k1 < 1e-6 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
    }
    const before = d;
    if (b.cut) d = Math.max(d, -e);
    else {
      const h = Math.max(b.k - Math.abs(d - e), 0) / b.k;
      d = Math.min(d, e) - h * h * b.k * 0.25;
    }
    if (!out) continue;
    // Oyuğun içi kendi renginde; kaynaşan parçalar yumuşak geçer.
    const w = b.cut
      ? -e > before - 0.012
        ? 1
        : 0
      : before > 100
        ? 1
        : Math.max(0, Math.min(1, 0.5 + (0.5 * (before - e)) / (b.k * 0.45)));
    for (let i = 0; i < 3; i++) out[i] = out[i]! + (b.color[i]! - out[i]!) * w;
  }
  return d;
}

export interface Surface {
  position: number[];
  normal: number[];
  index: number[];
}

type Field = (x: number, y: number, z: number) => number;

/** Alanın sıfır yüzeyi: her hücrede bir köşe, işaret değişen her kenarda bir dörtgen. */
export function surface(field: Field, min: Vec3, max: Vec3, step: number): Surface {
  const nx = Math.ceil((max[0] - min[0]) / step) + 1;
  const ny = Math.ceil((max[1] - min[1]) / step) + 1;
  const nz = Math.ceil((max[2] - min[2]) / step) + 1;
  const grid = new Float32Array(nx * ny * nz);
  const at = (i: number, j: number, k: number) => (k * ny + j) * nx + i;
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++) {
      let i = 0;
      while (i < nx) {
        const d = field(min[0] + i * step, min[1] + j * step, min[2] + k * step);
        grid[at(i, j, k)] = d;
        // Yüzeyden uzaktaki hücreler hesaplanmaz.
        const skip = Math.min(nx - i - 1, Math.floor(Math.abs(d) / step / 1.6) - 1);
        for (let s = 1; s <= skip; s++) grid[at(i + s, j, k)] = d;
        i += Math.max(1, skip + 1);
      }
    }
  const cell = new Int32Array(nx * ny * nz).fill(-1);
  const out: Surface = { position: [], normal: [], index: [] };
  const e = step * 0.35;
  for (let k = 0; k + 1 < nz; k++)
    for (let j = 0; j + 1 < ny; j++)
      for (let i = 0; i + 1 < nx; i++) {
        let sx = 0;
        let sy = 0;
        let sz = 0;
        let n = 0;
        const edge = (a: number, b: number, c: number, d: number, f: number, g: number) => {
          const u = grid[at(i + a, j + b, k + c)]!;
          const v = grid[at(i + d, j + f, k + g)]!;
          if (u < 0 === v < 0) return;
          const m = u / (u - v);
          sx += a + (d - a) * m;
          sy += b + (f - b) * m;
          sz += c + (g - c) * m;
          n++;
        };
        for (const a of [0, 1])
          for (const b of [0, 1]) {
            edge(0, a, b, 1, a, b);
            edge(a, 0, b, a, 1, b);
            edge(a, b, 0, a, b, 1);
          }
        if (!n) continue;
        let x = min[0] + (i + sx / n) * step;
        let y = min[1] + (j + sy / n) * step;
        let z = min[2] + (k + sz / n) * step;
        const o = field(x, y, z);
        const gx = field(x + e, y, z) - o;
        const gy = field(x, y + e, z) - o;
        const gz = field(x, y, z + e) - o;
        const len = Math.hypot(gx, gy, gz) || 1;
        // Köşeyi yüzeye oturt: ızgaranın basamakları görünmez.
        const d = Math.max(-step * 0.6, Math.min(step * 0.6, o));
        x -= (gx / len) * d;
        y -= (gy / len) * d;
        z -= (gz / len) * d;
        cell[at(i, j, k)] = out.position.length / 3;
        out.position.push(x, y, z);
        out.normal.push(gx / len, gy / len, gz / len);
      }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) out.index.push(a, c, b, a, d, c);
    else out.index.push(a, b, c, a, c, d);
  };
  for (let k = 1; k + 1 < nz; k++)
    for (let j = 1; j + 1 < ny; j++)
      for (let i = 1; i + 1 < nx; i++) {
        const o = grid[at(i, j, k)]! < 0;
        if (o !== grid[at(i + 1, j, k)]! < 0)
          quad(
            cell[at(i, j - 1, k - 1)]!,
            cell[at(i, j, k - 1)]!,
            cell[at(i, j, k)]!,
            cell[at(i, j - 1, k)]!,
            !o,
          );
        if (o !== grid[at(i, j + 1, k)]! < 0)
          quad(
            cell[at(i - 1, j, k - 1)]!,
            cell[at(i - 1, j, k)]!,
            cell[at(i, j, k)]!,
            cell[at(i, j, k - 1)]!,
            !o,
          );
        if (o !== grid[at(i, j, k + 1)]! < 0)
          quad(
            cell[at(i - 1, j - 1, k)]!,
            cell[at(i, j - 1, k)]!,
            cell[at(i, j, k)]!,
            cell[at(i - 1, j, k)]!,
            !o,
          );
      }
  return out;
}

export const rgb = (hex: string | number): Rgb => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};

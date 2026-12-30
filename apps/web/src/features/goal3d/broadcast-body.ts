import * as THREE from "three";

// Yalnızca küçük ekrandaki iskeletler. Öznitelikler (kumaş, kemik
// ağırlıkları ve UV dahil) aynı kalır, sadece üçgen dizisi sadeleşir.
const cache = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
export function broadcastBody(source: THREE.BufferGeometry) {
  const found = cache.get(source);
  if (found) return found;
  const p = source.getAttribute("position"),
    idx = source.index;
  if (!idx || !p || p.count < 1000 || source.groups.length) return source;
  if (!source.boundingBox) source.computeBoundingBox();
  const box = source.boundingBox!;
  const size = box.getSize(new THREE.Vector3());
  const step = Math.max(size.x, size.y, size.z) / (p.count > 3000 ? 55 : 23);
  if (!step) return source;
  const grid = new Map<number, number>();
  const bone = source.getAttribute("skinIndex");
  const remap = new Uint32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const x = Math.round((p.getX(i) - box.min.x) / step);
    const y = Math.round((p.getY(i) - box.min.y) / step);
    const z = Math.round((p.getZ(i) - box.min.z) / step);
    const key = x + 64 * (y + 64 * (z + 64 * (bone?.getX(i) ?? 0)));
    if (!grid.has(key)) grid.set(key, i);
    remap[i] = grid.get(key)!;
  }
  const triangles: number[] = [];
  for (let i = 0; i < idx.count; i += 3) {
    const a = remap[idx.getX(i)]!,
      b = remap[idx.getX(i + 1)]!,
      c = remap[idx.getX(i + 2)]!;
    if (a !== b && a !== c && b !== c) triangles.push(a, b, c);
  }
  if (!triangles.length || triangles.length >= idx.count * 0.95) return source;
  const g = new THREE.BufferGeometry();
  for (const [k, v] of Object.entries(source.attributes)) g.setAttribute(k, v);
  g.setIndex(triangles);
  cache.set(source, g);
  return g;
}

import type { ClipAction } from "./clip";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const HALF = 3.66,
  H = 2.44,
  R = 0.06;
// Hız ve zaman, aynı şutun canlı ve ağır çekim görüntüsünde aynı dalgayı üretir.
// Motor topu kalenin 1,2 m içinde bırakır. File teması ve sekme yalnızca çizimde.
interface Impact {
  age: number;
  strength: number;
  z: number;
  y: number;
  side: number;
  depth: number;
}
const sag = (t: number) => 4 * t * (1 - t);
const back = (u: number, v: number) => 2.3 - 0.68 * v + 0.19 * sag(u) * sag(v);
export function netImpact(
  actions: readonly ClipAction[],
  t: number,
  swapped = false,
): Impact | undefined {
  for (const a of actions) {
    const f = a.flight;
    if (a.kind !== "concede" || !f || a.lineAt === undefined) continue;
    const elapsed = t - a.lineAt;
    if (elapsed < 0 || elapsed >= 1.6) continue;
    const sign = swapped ? -1 : 1;
    const side = sign * Math.sign(f.x + f.dx);
    const z = THREE.MathUtils.clamp(sign * (f.z + f.dz), -HALF + 0.2, HALF - 0.2);
    const speed = Math.abs(f.dx) / Math.max(0.1, f.end - f.release);
    const transit = THREE.MathUtils.clamp(2 / speed, 0.075, 0.2);
    const age = elapsed - transit;
    const y = THREE.MathUtils.clamp(
      (a.reach?.height ?? 1) + 0.12 - 4.905 * transit ** 2,
      0.22,
      H - 0.16,
    );
    const surface = back(0.5 + z / (2 * (HALF + R)), (y - 0.025) / (H - 0.005)) - 0.12;
    const strength = THREE.MathUtils.clamp(speed / 32, 0.4, 1);
    const depth =
      age < 0
        ? (surface * elapsed) / transit
        : THREE.MathUtils.lerp(surface, 1.2, THREE.MathUtils.smoothstep(age, 0.08, 0.65)) +
          wave(age, 0, strength);
    return { age, strength, z, y, side, depth };
  }
}

function wave(age: number, d: number, strength: number) {
  const t = age - d / 10;
  if (t <= 0 || t >= 1.25) return 0;
  return (
    0.72 *
    strength *
    Math.sin(18 * t) *
    Math.exp(-4.6 * t - d * d * 0.72) *
    (1 - THREE.MathUtils.smoothstep(t, 1, 1.25))
  );
}

export function goalMesh(x: number) {
  const group = new THREE.Group();
  const posts: THREE.BufferGeometry[] = [];
  function rod(a: number[], b: number[], r: number) {
    const start = new THREE.Vector3().fromArray(a),
      end = new THREE.Vector3().fromArray(b);
    const tube = new THREE.CylinderGeometry(r, r, start.distanceTo(end), 16);
    tube.applyQuaternion(
      new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        end.clone().sub(start).normalize(),
      ),
    );
    const mid = start.lerp(end, 0.5);
    tube.translate(mid.x, mid.y, mid.z);
    posts.push(tube);
  }
  const z = HALF + R;
  for (const s of [-1, 1]) {
    rod([0, 0, s * z], [0, H + R, s * z], R);
    rod([0, 0.025, s * z], [2.3, 0.025, s * z], 0.028);
    rod([0, H + R, s * z], [1.62, H + 0.02, s * z], 0.028);
    rod([1.62, H + 0.02, s * z], [2.3, 0.025, s * z], 0.023);
    const cap = new THREE.SphereGeometry(R, 16, 10);
    cap.translate(0, H + R, s * z);
    posts.push(cap);
  }
  rod([0, H + R, -z], [0, H + R, z], R);
  rod([2.3, 0.025, -z], [2.3, 0.025, z], 0.028);
  rod([1.62, H + 0.02, -z], [1.62, H + 0.02, z], 0.018);
  const frame = new THREE.Mesh(
    mergeGeometries(posts),
    // Boyalı alüminyum: yayında direkler parlak beyaz, güneşte ince yansıma.
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.28, metalness: 0.15 }),
  );
  for (const g of posts) g.dispose();
  frame.castShadow = true;
  group.add(frame);
  // Ortası gevşeyen eğimli arka ağ, yan paneller ve tavan. Kale ağzı tamamen açık.
  const wire: number[] = [],
    indices: number[] = [];
  function weave(cols: number, rows: number, pos: (u: number, v: number) => number[]) {
    const base = wire.length / 3;
    for (let i = 0; i <= cols; i++)
      for (let j = 0; j <= rows; j++) {
        const k = base + i * (rows + 1) + j;
        wire.push(...pos(i / cols, j / rows));
        if (i < cols) indices.push(k, k + rows + 1);
        if (j < rows) indices.push(k, k + 1);
      }
  }
  weave(84, 28, (u, v) => [back(u, v), 0.025 + (H - 0.005) * v, (2 * u - 1) * z]);
  const curtain = wire.length;
  weave(84, 19, (u, v) => [v * 1.62, H + R - 0.04 * v - 0.032 * sag(u) * sag(v), (2 * u - 1) * z]);
  for (const s of [-1, 1])
    weave(19, 28, (u, v) => [
      u * (2.3 - 0.68 * v),
      0.025 + (H + 0.035 - 0.04 * u) * v,
      s * (z + 0.04 * sag(u) * sag(v)),
    ]);
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(indices);
  const positions = new THREE.Float32BufferAttribute(wire, 3).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("position", positions);
  // Yalnızca gol yiyen kalenin arka ağı, yalnızca darbe süresince güncellenir.
  let moving = false;
  function updateNet(hit?: Impact) {
    if (!hit || hit.age < 0 || hit.age >= 1.45 || hit.side !== Math.sign(x)) {
      if (moving) {
        positions.array.set(wire);
        positions.needsUpdate = true;
        moving = false;
      }
      return;
    }
    for (let i = 0; i < curtain; i += 3) {
      const y = wire[i + 1]!,
        z0 = wire[i + 2]!;
      const tied = Math.min(y - 0.025, H + 0.02 - y, z - Math.abs(z0));
      const distance = Math.hypot(y - hit.y, z0 - hit.side * hit.z);
      positions.array[i] =
        wire[i]! +
        THREE.MathUtils.smoothstep(tied, 0, 0.22) * wave(hit.age, distance, hit.strength);
    }
    positions.needsUpdate = true;
    moving = true;
  }
  const net = new THREE.LineSegments(
    geometry,
    new THREE.LineBasicMaterial({
      color: 0xf6fcff,
      transparent: true,
      opacity: 0.41,
      depthWrite: false,
    }),
  );
  // Tek piksellik teller uzakta üst üste binip beyaz bir perdeye dönüşmesin.
  const center = new THREE.Vector3();
  net.onBeforeRender = (_renderer, _scene, camera) => {
    center.setFromMatrixPosition(net.matrixWorld);
    const distance = center.distanceTo(camera.position);
    net.material.opacity = 0.41 - 0.27 * THREE.MathUtils.smoothstep(distance, 15, 58);
  };
  group.add(net);
  group.position.x = x;
  group.rotation.y = x < 0 ? Math.PI : 0;
  return Object.assign(group, { updateNet });
}

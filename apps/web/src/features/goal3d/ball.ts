import type { DrivenShot } from "./strike";
import * as THREE from "three";

export const BALL_R = 0.11;

// Kesik ikosahedron: 20 altıgen ve köşelerde 12 beşgen. İç halkalar
// küre üzerine izdüşürülür. Dikiş çizgileri panelle beraber döner.
function ballPanels() {
  const ico = new THREE.IcosahedronGeometry(1, 0);
  const vertices = ico.getAttribute("position");
  const points: number[] = [],
    colors: number[] = [],
    normals: number[] = [];
  const white = new THREE.Color(0xf8fbff),
    navy = new THREE.Color(0x081830),
    cyan = new THREE.Color(0x00cee9),
    blue = new THREE.Color(0x1554ae),
    lime = new THREE.Color(0xd9ff45),
    seam = new THREE.Color(0x748091);
  function emit(p: THREE.Vector3, layer: number, colour: THREE.Color, center: THREE.Vector3) {
    // Dikiş boyunca panel kenarı içe kıvrılır. Aynı noktada iki panel farklı ışık alır.
    const n = layer === 4 ? p.clone().lerp(center, -0.48).normalize() : p;
    normals.push(n.x, n.y, n.z);
    const r = BALL_R * (layer === 4 ? 0.993 : 1);
    points.push(p.x * r, p.y * r, p.z * r);
    colors.push(colour.r, colour.g, colour.b);
  }
  function panel(corners: THREE.Vector3[], dark: boolean) {
    const center = corners.reduce((s, p) => s.add(p), new THREE.Vector3()).normalize();
    const edge: THREE.Vector3[] = [];
    corners.forEach((p, i) => {
      const next = corners[(i + 1) % corners.length]!;
      for (let j = 0; j < 4; j++)
        edge.push(
          p
            .clone()
            .lerp(next, j / 4)
            .normalize(),
        );
    });
    // Asimetrik ok deseni dönüş yönünü yakın kamerada okunur kılar.
    const layers = [0, 0.35, 0.54, 0.96, 1].map((f, l) =>
      edge.map((p, i) => {
        const point = i % 4 === 0;
        const fraction = l === 1 || l === 2 ? f + (point ? 0.3 : -0.11) : f;
        return center.clone().lerp(p, fraction).normalize();
      }),
    );
    for (let i = 0; i < edge.length; i++) {
      const j = (i + 1) % edge.length;
      for (let l = 1; l < layers.length; l++) {
        const a = layers[l - 1]!,
          b = layers[l]!;
        const accent = i % 4 === 0 ? lime : i % 4 === 3 ? cyan : blue;
        const c =
          l === 4 ? seam : dark ? (l === 2 ? accent : navy) : l === 3 && i % 8 === 0 ? blue : white;
        emit(a[i]!, l - 1, c, center);
        emit(b[i]!, l, c, center);
        emit(b[j]!, l, c, center);
        if (l > 1) {
          emit(a[i]!, l - 1, c, center);
          emit(b[j]!, l, c, center);
          emit(a[j]!, l - 1, c, center);
        }
      }
    }
  }
  const pentagons = new Map<string, THREE.Vector3[]>();
  for (let i = 0; i < vertices.count; i += 3) {
    const tri = [0, 1, 2].map((j) => new THREE.Vector3().fromBufferAttribute(vertices, i + j));
    const hex: THREE.Vector3[] = [];
    tri.forEach((p, j) => {
      const q = tri[(j + 1) % 3]!;
      const a = p
        .clone()
        .lerp(q, 1 / 3)
        .normalize();
      hex.push(
        a,
        p
          .clone()
          .lerp(q, 2 / 3)
          .normalize(),
      );
      const key = p.toArray().join(",");
      const corners = pentagons.get(key) ?? [];
      corners.push(a);
      pentagons.set(key, corners);
    });
    panel(hex, false);
  }
  for (const group of pentagons.values()) {
    const n = group.reduce((v, p) => v.add(p), new THREE.Vector3()).normalize();
    const u = group[0]!.clone().sub(n).normalize(),
      v = n.clone().cross(u);
    const angle = (p: THREE.Vector3) => Math.atan2(p.dot(v), p.dot(u) - n.dot(u));
    panel(
      group.sort((a, b) => angle(a) - angle(b)),
      true,
    );
  }
  ico.dispose();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  return geometry;
}

export function createBall() {
  const geometry = ballPanels();
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.43, emissive: 0x262c36 }),
  );
  // Uzakta koyu paneller tek piksele düştüğünde topun ortalama parlaklığını koru.
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    const far = THREE.MathUtils.smoothstep(camera.position.distanceTo(mesh.position), 12, 48);
    mesh.material.emissiveIntensity = 1 + 3 * far;
  };
  mesh.castShadow = true;
  const axis = new THREE.Vector3();
  let lastX = 0,
    lastZ = 0;
  function move(x: number, z: number, height: number, snap: boolean, shot?: DrivenShot) {
    const r = BALL_R * mesh.scale.x;
    axis.set(z - lastZ, 0, lastX - x);
    lastX = x;
    lastZ = z;
    const distance = axis.length();
    if (snap) mesh.quaternion.identity();
    else if (distance > 0) {
      // Havada topun dönüşü sürer, zeminle aynı açısal hızda yuvarlanmaz.
      const air = THREE.MathUtils.smoothstep(height, 0.02, 0.32);
      const curve = shot?.kind === "placed" || shot?.kind === "outside";
      axis.y = distance * (curve ? Math.sign(shot.bend) * 1.35 : air * 0.27);
      // Az dönüşlü serbest vuruş 25 metrede yaklaşık yarım tur döner.
      const spin = shot?.kind === "knuckle" ? 0.014 : curve ? 0.32 : 1 - 0.78 * air;
      mesh.rotateOnWorldAxis(axis.normalize(), (spin * distance) / BALL_R);
    }
    mesh.position.set(x, r + height, z);
  }
  return { mesh, move };
}

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

// Kramponun topuktan buruna kesitleri (mm). Taban, üst yüzey, bağcık ve dişler tek çizim.
export function bootGeometry(side: number, boot: number) {
  const profile = [
    [-149, 12, 65],
    [-137, 36, 106],
    [-117, 47, 122],
    [-84, 49, 121],
    [-55, 48, 118],
    [-24, 50, 97],
    [12, 58, 74],
    [48, 64, 61],
    [88, 60, 53],
    [116, 48, 46],
    [135, 29, 40],
    [141, 8, 34],
  ];
  const pieces: THREE.BufferGeometry[] = [];
  function paint(g: THREE.BufferGeometry, color: number) {
    const attr = g.getAttribute("position");
    const rgb = new Float32Array(attr.count * 3);
    const c = new THREE.Color(color);
    for (let i = 0; i < attr.count; i++) c.toArray(rgb, 3 * i);
    g.deleteAttribute("uv");
    g.setAttribute("color", new THREE.BufferAttribute(rgb, 3));
    pieces.push(g);
  }
  const mid = (z: number) => side * (127 + 6 * Math.cos(z * 0.025));
  for (const sole of [true, false]) {
    const data: number[] = [],
      indices: number[] = [];
    for (const [row, section] of profile.entries()) {
      const [z, w, h] = section as [number, number, number];
      const bottom = Math.max(0, z - 80) * 0.16;
      for (let j = 0; j < 20; j++) {
        const angle = (j * Math.PI) / 10;
        const y = Math.sin(angle);
        data.push(
          mid(z) + w * Math.cos(angle) * (sole ? 1.02 : 1),
          bottom + (sole ? 6 + 12 * y : 13 + (h - 13) * Math.max(0, y) ** 0.74),
          z,
        );
        if (row > 0) {
          const a = (row - 1) * 20 + j,
            b = (row - 1) * 20 + ((j + 1) % 20);
          indices.push(a, b, a + 20, b, b + 20, a + 20);
        }
      }
    }
    for (let j = 1; j < 19; j++) {
      const last = (profile.length - 1) * 20;
      indices.push(0, j + 1, j, last, last + j, last + j + 1);
    }
    const shell = new THREE.BufferGeometry();
    shell.setAttribute("position", new THREE.Float32BufferAttribute(data, 3));
    shell.setIndex(indices);
    shell.computeVertexNormals();
    paint(shell, sole ? 0x101624 : boot);
  }
  for (const z of [-116, -85, 27, 64, 90]) {
    for (const x of [-25, 25])
      paint(new THREE.CylinderGeometry(7, 5, 10, 6).translate(mid(z) + x, -7, z), 0xe5e8eb);
  }
  for (let i = 0; i < 5; i++) {
    const z = 4 - i * 12;
    paint(
      new THREE.BoxGeometry(42, 6, 5)
        .rotateY(0.17 * (i % 2 ? 1 : -1))
        .translate(mid(z), 82 + i * 7.3, z),
      0xffffff,
    );
  }
  const geometry = mergeGeometries(pieces);
  for (const p of pieces) p.dispose();
  geometry.userData.upperCount = profile.length * 20;
  geometry.scale(0.001, 0.001, 0.001);
  return geometry;
}

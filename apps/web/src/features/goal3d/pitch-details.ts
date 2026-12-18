import * as THREE from "three";

// Aynı doku ve tek çizim çağrısı ile 22 oyuncunun ve topun temas gölgeleri.
export function contactShadows() {
  const size = 48,
    data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const d = (((i + 0.5) / size) * 2 - 1) ** 2 + (((j + 0.5) / size) * 2 - 1) ** 2;
      data[(j * size + i) * 4 + 3] = Math.round(155 * Math.max(0, 1 - d) ** 2);
    }
  const map = new THREE.DataTexture(data, size, size);
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const mesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }),
    22 * 3 + 4 + 1,
  );
  mesh.frustumCulled = false;
  const matrix = new THREE.Matrix4();
  function put(slot: number, x: number, z: number, width: number, depth: number, angle = 0) {
    const c = Math.cos(angle),
      s = Math.sin(angle);
    matrix.set(c * width, 0, s * depth, x, 0, 1, 0, 0.012, -s * width, 0, c * depth, z, 0, 0, 0, 1);
    mesh.setMatrixAt(slot, matrix);
  }
  return { mesh, put };
}

export function perimeter() {
  const group = new THREE.Group();
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#0c1a32";
  ctx.fillRect(0, 0, 1024, 64);
  ctx.fillStyle = "#134182";
  ctx.fillRect(512, 0, 512, 64);
  for (let i = 0; i < 2; i++) {
    ctx.fillStyle = i ? "#e5fbff" : "#41e4dd";
    for (let j = 0; j < 4; j++) {
      const x = 512 * i + 40 + j * 32;
      ctx.beginPath();
      ctx.moveTo(x, 14);
      ctx.lineTo(x + 20, 14);
      ctx.lineTo(x + 39, 32);
      ctx.lineTo(x + 20, 50);
      ctx.lineTo(x, 50);
      ctx.lineTo(x + 19, 32);
      ctx.fill();
    }
    ctx.font = "italic bold 36px sans-serif";
    ctx.fillText(i ? "MAÇ GÜNÜ" : "SÜPER LİG", 220 + 512 * i, 45);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.wrapS = THREE.RepeatWrapping;
  const mat = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
  for (const side of [-1, 1]) {
    for (const end of [false, true]) {
      const width = end ? 78 : 118;
      const geo = new THREE.PlaneGeometry(width, 0.92);
      const uv = geo.getAttribute("uv");
      for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * (end ? 5 : 8));
      const board = new THREE.Mesh(geo, mat);
      board.position.set(end ? side * 59 : 0, 0.45, end ? 0 : side * 39);
      board.rotation.y = end ? (-side * Math.PI) / 2 : side > 0 ? Math.PI : 0;
      group.add(board);
    }
  }
  return group;
}

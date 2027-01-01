import * as THREE from "three";

// Aynı doku ve tek çizim çağrısı ile 22 oyuncunun, hakemlerin, kenardakilerin ve topun temas gölgeleri.
export function contactShadows() {
  const size = 48,
    data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const d = (((i + 0.5) / size) * 2 - 1) ** 2 + (((j + 0.5) / size) * 2 - 1) ** 2;
      data[(j * size + i) * 4 + 3] = Math.round(
        // Göbek koyu, kenar yumuşak: ayağın altındaki çim ışık almaz.
        224 * Math.max(0, 1 - d) ** 1.85,
      );
    }
  const map = new THREE.DataTexture(data, size, size);
  map.minFilter = THREE.LinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const material = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false });
  // Gövdenin altındaki geniş gölge soluk, kramponun altındaki koyu: koyuluk örnek başına.
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      "attribute float strength;\nvarying float vStrength;\n" +
      shader.vertexShader.replace(
        "#include <uv_vertex>",
        "#include <uv_vertex>\nvStrength=strength;",
      );
    shader.fragmentShader =
      "varying float vStrength;\n" +
      shader.fragmentShader.replace(
        "#include <map_fragment>",
        "#include <map_fragment>\ndiffuseColor.a*=vStrength;",
      );
  };
  const mesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    material,
    22 * 3 + 2 * 2 + 4 + 2 + 11 + 2 + 4, // İki kalenin dört direği.
  );
  mesh.frustumCulled = false;
  const strength = new THREE.InstancedBufferAttribute(
    new Float32Array(mesh.instanceMatrix.count).fill(1),
    1,
  );
  mesh.geometry.setAttribute("strength", strength);
  const matrix = new THREE.Matrix4();
  function put(
    slot: number,
    x: number,
    z: number,
    width: number,
    depth: number,
    angle = 0,
    dark = 1,
  ) {
    const c = Math.cos(angle),
      s = Math.sin(angle);
    matrix.set(c * width, 0, s * depth, x, 0, 1, 0, 0.012, -s * width, 0, c * depth, z, 0, 0, 0, 1);
    mesh.setMatrixAt(slot, matrix);
    strength.setX(slot, dark);
  }
  function commit(count: number) {
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    strength.needsUpdate = true;
  }
  return { mesh, put, commit };
}

/** `opening`: karşı kenarda kulübelerin önündeki pano açıklığının yarısı (m). */
export function perimeter(names?: { home?: string; away?: string }, opening = 0) {
  const group = new THREE.Group();
  const canvas = document.createElement("canvas");
  canvas.width = 2048;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#06172a";
  ctx.fillRect(0, 0, 2048, 128);
  const stripe = ctx.createLinearGradient(0, 0, 2048, 0);
  stripe.addColorStop(0, "#061d4a");
  stripe.addColorStop(0.35, "#1e4680");
  stripe.addColorStop(0.5, "#06344c");
  stripe.addColorStop(0.87, "#10276a");
  stripe.addColorStop(1, "#061d4a");
  ctx.fillStyle = stripe;
  ctx.fillRect(0, 7, 2048, 114);
  ctx.textAlign = "center";
  const ads = [names?.home || "Süper Lig", "KAGZ   TV", names?.away || "Süper Lig", "MAÇ GÜNÜ"];
  ads.forEach((name, i) => {
    const x = 512 * i;
    ctx.fillStyle = i % 2 ? "#90ffec" : "#fafdff";
    ctx.font = "italic 900 62px sans-serif";
    ctx.fillText(name.toLocaleUpperCase("tr"), x + 256, 87, 423);
    ctx.fillStyle = "#49ead4";
    ctx.beginPath();
    ctx.moveTo(x + 1, 23);
    ctx.lineTo(x + 16, 23);
    ctx.lineTo(x - 1, 103);
    ctx.lineTo(x - 16, 103);
    ctx.fill();
  });
  ctx.fillStyle = "rgba(4,11,19,.19)";
  for (let j = 0; j < 128; j += 4) ctx.fillRect(0, j, 2048, 1);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.wrapS = THREE.RepeatWrapping;
  const mat = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
  for (const side of [-1, 1]) {
    for (const end of [false, true]) {
      const width = end ? 78 : 118;
      const gap = !end && side < 0 ? opening : 0;
      // Açıklık varsa pano ortadan ikiye ayrılır; yazıların boyu aynı kalır.
      for (const part of gap ? [-1, 1] : [0]) {
        const length = part ? width / 2 - gap : width;
        const geo = new THREE.PlaneGeometry(length, 1.06);
        const uv = geo.getAttribute("uv");
        const repeat = ((end ? 3 : 4) * length) / width;
        for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * repeat);
        const board = new THREE.Mesh(geo, mat);
        board.position.set(
          end ? side * 58.8 : (part * (width / 2 + gap)) / 2,
          0.52,
          end ? 0 : side * 38.9,
        );
        board.rotation.y = end ? (-side * Math.PI) / 2 : side > 0 ? Math.PI : 0;
        group.add(board);
      }
    }
  }
  const pole = new THREE.CylinderGeometry(0.021, 0.023, 1.55, 8);
  const paint = new THREE.MeshBasicMaterial({ color: 0xf9fffb });
  const cloth = new THREE.PlaneGeometry(0.43, 0.31, 6, 2);
  const points = cloth.getAttribute("position");
  for (let i = 0; i < points.count; i++) {
    points.setZ(i, 0.06 * Math.sin(points.getX(i) * 14) + 0.035 * points.getY(i));
  }
  const fabric = new THREE.MeshBasicMaterial({ color: 0xffc842, side: THREE.DoubleSide });
  for (const x of [-1, 1])
    for (const z of [-1, 1]) {
      const mast = new THREE.Mesh(pole, paint);
      mast.position.set(x * 52.54, 0.77, z * 34.04);
      const flag = new THREE.Mesh(cloth, fabric);
      flag.position.set(x * 52.54 + 0.215, 1.38, z * 34.04);
      group.add(mast, flag);
    }
  return group;
}

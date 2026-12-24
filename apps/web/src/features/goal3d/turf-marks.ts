import * as THREE from "three";

/**
 * Çimde kalan izler (Burak, 2026-12-22): kayarak müdahale eden oyuncunun ve uçan kalecinin sürüdüğü
 * yer maç boyunca görünür. Takımlar yer değiştirince izler de sahayla birlikte döner. Yalnızca
 * görüntüdür; geri sarılınca o andan sonraki izler silinir. Metre.
 */
const MOST = 56;
/** Bir kayışın en uzun izi. */
const LONGEST = 3.4;
const LEAD = 0.7;

interface Mark {
  key: string;
  t: number;
  x: number;
  z: number;
  toX: number;
  toZ: number;
  width: number;
}

function streaks(): THREE.CanvasTexture | null {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const g = canvas.getContext("2d");
  if (!g) return null;
  let seed = 77;
  const random = () => (seed = Math.imul(seed, 16807) >>> 0) / 4294967296;
  // Yatmış, yer yer sökülmüş çim: uzunlamasına ince çizgiler, ortada dizin ve kramponun açtığı
  // toprak oluk, iki yanında yığılan çim.
  for (let i = 0; i < 420; i++) {
    const y = 32 + (random() - random()) * 25;
    const x = random() * 210;
    const middle = 1 - Math.min(1, Math.abs(y - 32) / 13);
    const pick = random();
    g.fillStyle =
      pick < 0.75 * middle
        ? `rgba(${84 + 40 * random()},${64 + 30 * random()},38,${0.2 + 0.35 * random()})`
        : pick < 0.72
          ? `rgba(16,40,12,${0.14 + 0.26 * random()})`
          : `rgba(158,178,96,${0.08 + 0.16 * random()})`;
    g.fillRect(x, y, 8 + random() * random() * 90, 0.8 + random() * 1.8);
  }
  // Kopup saçılan parçalar.
  for (let i = 0; i < 90; i++) {
    g.fillStyle = random() < 0.5 ? "rgba(70,52,30,.6)" : "rgba(20,46,14,.5)";
    g.fillRect(30 + random() * 215, 32 + (random() - random()) * 30, 1 + 2 * random(), 1.4);
  }
  // Uçlara doğru söner.
  g.globalCompositeOperation = "destination-in";
  const fade = g.createLinearGradient(0, 0, 256, 0);
  fade.addColorStop(0, "rgba(0,0,0,0)");
  fade.addColorStop(0.18, "rgba(0,0,0,1)");
  fade.addColorStop(0.85, "rgba(0,0,0,1)");
  fade.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = fade;
  g.fillRect(0, 0, 256, 64);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

export function turfMarks() {
  const marks: Mark[] = [];
  const mesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({
      map: streaks(),
      transparent: true,
      depthWrite: false,
      roughness: 1,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
    MOST,
  );
  mesh.name = "TurfMarks";
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.count = 0;
  mesh.renderOrder = 1;
  const matrix = new THREE.Matrix4();
  let side = 1;
  let dirty = false;

  return {
    mesh,
    marks,
    /** Sürünen gövdenin o anki yeri ve yönü; aynı `key` izi uzatır. */
    drag(
      key: string,
      t: number,
      x: number,
      z: number,
      yaw: number,
      width: number,
      swapped: boolean,
    ) {
      const s = swapped ? -1 : 1;
      x *= s;
      z *= s;
      const old = marks.find((m) => m.key === key);
      if (!old) {
        if (marks.length === MOST) marks.shift();
        // Kayış yere değmeden biraz önce başlar: bacakların açtığı ilk iz.
        const [bx, bz] = [Math.sin(yaw) * LEAD * s, Math.cos(yaw) * LEAD * s];
        marks.push({ key, t, x: x - bx, z: z - bz, toX: x, toZ: z, width });
        dirty = true;
        return;
      }
      const length = Math.hypot(x - old.x, z - old.z);
      if (length > LONGEST || length < Math.hypot(old.toX - old.x, old.toZ - old.z)) return;
      old.toX = x;
      old.toZ = z;
      dirty = true;
    },
    update(t: number, swapped: boolean) {
      const s = swapped ? -1 : 1;
      const before = marks.length;
      for (let i = marks.length - 1; i >= 0; i--) if (marks[i]!.t > t + 0.5) marks.splice(i, 1);
      if (!dirty && s === side && before === marks.length) return;
      side = s;
      dirty = false;
      mesh.count = 0;
      for (const m of marks) {
        const dx = (m.toX - m.x) * s;
        const dz = (m.toZ - m.z) * s;
        const run = Math.hypot(dx, dz);
        if (run < 0.25) continue;
        const length = run + 0.7;
        const [c, k] = [dx / run, dz / run];
        matrix.set(
          c * length,
          0,
          -k * m.width,
          ((m.x + m.toX) / 2) * s,
          0,
          1,
          0,
          -0.012,
          k * length,
          0,
          c * m.width,
          ((m.z + m.toZ) / 2) * s,
          0,
          0,
          0,
          1,
        );
        mesh.setMatrixAt(mesh.count++, matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

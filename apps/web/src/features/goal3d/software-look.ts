import { Frustum, Matrix4, Mesh, Vector3, type Group, type PerspectiveCamera } from "three";
import type { Side } from "@kagz/shared";
import type { Kit, PlayerRig } from "./players";
import type { BroadcastLook } from "./broadcast-look";
import type { SceneOptions } from "./scene";
import type { Turf } from "./turf";
import { POST_Z } from "./goal-net";
import { stadiumSurface } from "./software-ground";
import { playerLook } from "./appearance";
import { ResolutionPace, softwareScale } from "./resolution";
import { rasterizer } from "./software-raster";

// Aynı sahnenin son çizim aşaması. İskelet, vuruş, top, kale ağı ve kamera
// scene.ts tarafından hesaplanır. Canvas yalnızca piksel tamponunu sunar.
export function softwareLook(
  canvas: HTMLCanvasElement,
  camera: PerspectiveCamera,
  opts: SceneOptions,
  teams: Record<Side, PlayerRig[]>,
  keepers: Record<Side, Kit>,
  referee: Group | undefined,
  ball: Mesh,
  goals: Group[],
  maps: Turf["maps"],
): BroadcastLook {
  const context = canvas.getContext("2d");
  if (!context) throw Error("Çizim alanı yok");
  const g = context;
  const ground = stadiumSurface(opts, maps),
    raster = rasterizer();
  const vp = new Matrix4(),
    p = new Vector3(),
    a = new Vector3(),
    b = new Vector3();
  let image: ImageData | undefined,
    pixels = new Uint32Array(0),
    w = 0,
    h = 0;
  const official = { primary: "#20232d", secondary: "#191c25" };
  const players = (["home", "away"] as const).flatMap((side) =>
    teams[side].map(({ group, pelvis }, slot) => ({
      pelvis,
      group,
      kit: slot ? opts[side] : { ...keepers[side], secondary: keepers[side].primary },
      skin: playerLook(opts.lineup?.[side][slot]?.playerId ?? side + "-" + slot).skin,
    })),
  );
  if (referee) players.push({ pelvis: undefined, group: referee, kit: official, skin: 0xda9168 });
  function project(v: Vector3) {
    v.applyMatrix4(vp);
    v.x = ((v.x + 1) * w) / 2;
    v.y = ((1 - v.y) * h) / 2;
    return v;
  }
  function shadow(pos: Vector3, size: number, opacity = 0.49) {
    const d = -p.copy(pos).applyMatrix4(camera.matrixWorldInverse).z;
    if (d <= 0.1) return;
    project(p.set(pos.x, 0, pos.z));
    const r = Math.max(1, (size * h * camera.projectionMatrix.elements[5]) / (2 * d));
    const rx = 1.6 * r,
      ry = 0.53 * r;
    for (let y = Math.max(0, Math.floor(p.y - ry)); y < Math.min(h, p.y + ry); y++)
      for (let x = Math.max(0, Math.floor(p.x - rx)); x < Math.min(w, p.x + rx); x++) {
        const q = Math.max(0, 1 - ((x - p.x) / rx) ** 2 - ((y - p.y) / ry) ** 2);
        const at = (y * w + x) * 4;
        if (image)
          for (let k = at; k < at + 3; k++) image.data[k] = image.data[k]! * (1 - opacity * q);
      }
  }
  const panelColors = ["#14294f", "#bb3540", "#116c87"];
  const frustum = new Frustum();
  const netMatrix = new Matrix4();
  function net(mesh: Mesh) {
    if (!frustum.intersectsObject(mesh)) return;
    const geo = mesh.geometry,
      attr = geo.getAttribute("position"),
      idx = geo.index;
    if (!idx) return;
    const v = netMatrix.multiplyMatrices(vp, mesh.matrixWorld);
    g.beginPath();
    for (let i = 0; i < idx.count; i += 3) {
      // Ardışık iki üçgen aynı dikdörtgenin köşelerini paylaşır.
      const base = idx.getX(i - (i % 6));
      a.fromBufferAttribute(attr, base).applyMatrix4(v);
      b.fromBufferAttribute(attr, idx.getX(i - (i % 6) + (i % 6 === 0 ? 1 : 2))).applyMatrix4(v);
      if (Math.abs(a.z) > 1 || Math.abs(b.z) > 1) continue;
      const x = ((1 + a.x) * w) / 2,
        y = ((1 - a.y) * h) / 2;
      const z = (camera.projectionMatrix.elements[10] + a.z) / camera.projectionMatrix.elements[14];
      if (raster.depthAt(x, y) > z + 0.001) continue;
      g.moveTo(x, y);
      g.lineTo(((1 + b.x) * w) / 2, ((1 - b.y) * h) / 2);
    }
    g.lineWidth = Math.min(1.35, 0.9 * Math.max(1, h / 810));
    g.strokeStyle = "rgba(240,250,255,.62)";
    g.stroke();
  }
  const pace = new ResolutionPace();
  let cssWidth = 0,
    cssHeight = 0,
    minStep = 0,
    maxStep = 0;
  function ratio(step: number) {
    return softwareScale(cssWidth, cssHeight, window.devicePixelRatio || 1, step);
  }
  function allocate() {
    const scale = ratio(pace.step);
    const width = Math.max(1, Math.round(cssWidth * scale));
    const height = Math.max(1, Math.round(cssHeight * scale));
    if (image && width === w && height === h) return;
    w = canvas.width = width;
    h = canvas.height = height;
    image = g.createImageData(w, h);
    pixels = new Uint32Array(image.data.buffer);
  }
  function render() {
    if (!image) return;
    if (document.hidden) pace.reset();
    else if (maxStep && pace.sample(performance.now(), true, maxStep, minStep)) allocate();
    camera.updateMatrixWorld();
    vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(vp);
    ground(camera, w, h, pixels);
    raster.start(w, h, pixels);
    for (const { group, pelvis: hip } of players) {
      if (!group.visible) continue;
      // Uçuşta gövdenin gölgesi kalçayı izler.
      if (hip) {
        hip.getWorldPosition(a);
        const lift = Math.max(0, Math.min(1, (a.y - 1.05) * 1.7));
        shadow(a, 0.49 + lift * 0.07, 0.49 - 0.36 * lift);
      } else shadow(group.position, 0.49);
      // Dört projektör veya gündüz güneşi. Gölge iskeletle birlikte yere yaklaşır.

      const height = hip ? Math.max(0.15, Math.min(1.15, a.y)) : 1;
      const originX = hip ? a.x : group.position.x;
      const originZ = hip ? a.z : group.position.z;
      const night = opts.atmosphere?.night;
      for (let i = 0; i < (night ? 4 : 1); i++) {
        const dx = night ? (i & 1 ? 1 : -1) : 0.97,
          dz = night ? (i & 2 ? 0.67 : -0.67) : -0.67;
        for (let j = 1; j <= 6; j++) {
          const k = height * j * 0.255;
          a.set(originX + k * dx, 0, originZ + k * dz);
          shadow(a, j < 3 ? 0.24 : j === 6 ? 0.2 : 0.32, night ? 0.16 : 0.3);
        }
      }
    }
    for (const goal of goals) {
      shadow(a.set(goal.position.x, 0, -POST_Z), 0.2, 0.68);
      shadow(a.set(goal.position.x, 0, POST_Z), 0.2, 0.68);
    }
    if (ball.visible) {
      const altitude = Math.max(0, ball.position.y - 0.11 * ball.scale.x);
      shadow(
        a.set(ball.position.x + 0.97 * altitude, 0, ball.position.z - 0.67 * altitude),
        0.16 + 0.035 * altitude,
        0.55 / (1 + 0.52 * altitude),
      );
      if (altitude < 0.35) shadow(ball.position, 0.11, 0.55 * Math.exp(-altitude * 9));
    }
    for (const { group, kit, skin } of players) {
      if (!group.visible) continue;
      group.updateMatrixWorld(true);
      group.traverseVisible((o) => {
        if (o instanceof Mesh && o.name !== "HairDetail") raster.draw(o, kit, skin, vp);
      });
    }
    for (const goal of goals) {
      goal.updateMatrixWorld(true);
      const frame = goal.getObjectByName("goal-frame");
      if (frame instanceof Mesh) raster.draw(frame, official, 0, vp);
    }
    g.putImageData(image, 0, 0);
    const d = -p.copy(ball.position).applyMatrix4(camera.matrixWorldInverse).z;
    project(p.copy(ball.position));
    if (d > 0.1 && ball.visible && raster.depthAt(p.x, p.y) < 1 / d + 0.003) {
      const radius = Math.max(
        2.45,
        (0.055 * ball.scale.x * h * camera.projectionMatrix.elements[5]) / d,
      );
      const shine = g.createRadialGradient(
        p.x - radius * 0.3,
        p.y - radius * 0.4,
        0,
        p.x,
        p.y,
        radius,
      );
      shine.addColorStop(0, "white");
      shine.addColorStop(0.57, "#edf1f8");
      shine.addColorStop(1, "#72889e");
      g.fillStyle = shine;
      g.strokeStyle = "#203246";
      g.lineWidth = 0.8;
      g.beginPath();
      g.arc(p.x, p.y, radius, 0, 2 * Math.PI);
      g.fill();
      g.stroke();
      // Yakın planda panel dikişleri topun kendi dönüşünü izler.
      if (radius >= 6) {
        g.save();
        g.translate(p.x, p.y);
        g.rotate(ball.rotation.z);
        g.lineWidth = Math.max(0.65, radius * 0.045);
        for (let i = 0; i < 3; i++) {
          g.rotate((2 * Math.PI) / 3);
          g.beginPath();
          g.moveTo(0, -0.96 * radius);
          g.quadraticCurveTo(0.46 * radius, -0.55 * radius, 0, -0.12 * radius);
          g.quadraticCurveTo(0.18 * radius, -0.58 * radius, 0, -0.96 * radius);
          g.fillStyle = panelColors[i]!;
          g.fill();
          g.stroke();
        }
        g.restore();
      } else {
        g.fillStyle = "#182f66";
        g.beginPath();
        g.arc(p.x + radius * 0.27 * Math.sin(ball.rotation.z), p.y, radius * 0.28, 0, 2 * Math.PI);
        g.fill();
      }
    }
    for (const goal of goals) {
      const mesh = goal.getObjectByName("net");
      if (mesh instanceof Mesh) net(mesh);
    }
  }
  return {
    render,
    setSize(width, height) {
      if (!width || !height) return;
      cssWidth = width;
      cssHeight = height;
      pace.reset();
      maxStep = ratio(0) > ratio(2) ? 2 : 0;
      minStep = maxStep && ratio(0) === ratio(1) ? 1 : 0;
      pace.step = Math.max(minStep, Math.min(maxStep, pace.step));
      allocate();
    },
    setGrade() {},
    dispose() {
      image = undefined;
      pixels = new Uint32Array(0);
    },
  };
}

import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

import { ARRIVAL_MS } from "./arrival-time";
type Team = { name: string; primaryColor: string; secondaryColor: string };
type Context = CanvasRenderingContext2D;
function paint(w: number, h: number, draw: (c: Context) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext("2d");
  if (!c) throw Error("Canvas");
  draw(c);
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
function label(
  c: Context,
  name: string,
  x: number,
  y: number,
  size: number,
  width: number,
  color = "#fff",
) {
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = color;
  c.font = "900 " + size + "px Arial, sans-serif";
  c.fillText(name.toLocaleUpperCase("tr-TR"), x, y, width);
}
function gradient(c: Context, height: number, ...colors: string[]) {
  const g = c.createLinearGradient(0, 0, 0, height);
  colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v));
  return g;
}
function side(team: Team) {
  return paint(2048, 544, (c) => {
    const a = team.primaryColor,
      b = team.secondaryColor;
    c.fillStyle = a;
    c.fillRect(0, 0, 2048, 544);
    c.fillStyle = b;
    c.beginPath();
    c.moveTo(0, 90);
    c.lineTo(1100, 544);
    c.lineTo(0, 544);
    c.fill();
    for (let i = 0; i < 5; i++) {
      c.fillStyle = "#ffffff32";
      c.beginPath();
      c.moveTo(300 + i * 110, 200);
      c.lineTo(380 + i * 110, 200);
      c.lineTo(840 + i * 110, 544);
      c.lineTo(760 + i * 110, 544);
      c.fill();
    }
    c.fillStyle = gradient(c, 544, "#ffffff82", "#00152818", "#ffffff1c", "#000b2566", "#00061cc2");
    c.fillRect(0, 0, 2048, 544);
    c.fillStyle = "#051020";
    c.fillRect(0, 29, 2048, 233);
    for (let i = 0; i < 11; i++) {
      const x = 12 + i * 168;
      c.fillStyle = gradient(c, 282, "#102032", "#50708c", "#152a40", "#061526");
      c.fillRect(x, 44, 161, 200);
      for (let j = 0; j < 2; j++) {
        const px = x + 35 + j * 72;
        c.fillStyle = "#061728";
        c.beginPath();
        c.arc(px, 164, 19, 0, Math.PI * 2);
        c.fill();
        c.fillRect(px - 24, 182, 50, 62);
        c.fillStyle = "#fdd698ae";
        c.fillRect(px - 17, 56, 48, 3);
      }
      c.fillStyle = "#cceeff22";
      c.beginPath();
      c.moveTo(x, 74);
      c.lineTo(x + 161, 49);
      c.lineTo(x + 161, 121);
      c.lineTo(x, 160);
      c.fill();
    }
    c.fillStyle = "#0c1e30";
    c.fillRect(1860, 43, 188, 464);
    c.fillStyle = gradient(c, 490, "#0d1c29", "#4b6983", "#0d2131", "#06131e");
    c.fillRect(1874, 58, 147, 395);
    c.fillStyle = "#829aaf";
    c.fillRect(1938, 58, 4, 395);
    c.fillRect(1871, 475, 148, 4);
    c.fillRect(1871, 492, 148, 4);
    c.fillStyle = "#040e1e";
    c.fillRect(0, 255, 2048, 7);
    c.fillRect(0, 525, 2048, 19);
    c.fillStyle = "#fff8";
    c.fillRect(0, 263, 2048, 3);
    for (let i = 0; i < 9; i++) {
      c.fillStyle = "#08111d9a";
      c.fillRect(22 + i * 211, 445, 2, 78);
      c.fillStyle = "#ffd284";
      c.fillRect(60 + i * 221, 502, 16, 5);
    }
    c.shadowColor = "#000b1c";
    c.shadowBlur = 9;
    c.shadowOffsetY = 3;
    label(c, team.name, 1170, 351, 102, 1090);
    c.shadowBlur = 0;
    c.shadowOffsetY = 0;
    label(c, "K A G Z    /    S Ü P E R    L İ G", 1170, 423, 28, 740);
    for (let i = 0; i < 9; i++) {
      c.fillStyle = "#091224aa";
      c.fillRect(12, 338 + 10 * i, 178, 6);
    }
    c.fillStyle = "#ff423a";
    c.fillRect(0, 311, 13, 167);
  });
}
function front(team: Team) {
  return paint(512, 640, (c) => {
    c.fillStyle = team.primaryColor;
    c.fillRect(0, 0, 512, 640);
    c.fillStyle = gradient(c, 500, "#071220", "#39516a", "#142738", "#061222", "#182637");
    c.fillRect(0, 24, 512, 465);
    c.fillStyle = "#030d17";
    c.fillRect(23, 48, 466, 68);
    label(c, team.name, 256, 83, 34, 426, "#ffdc88");
    c.fillStyle = "#9ad5ff26";
    c.beginPath();
    c.moveTo(0, 197);
    c.lineTo(512, 112);
    c.lineTo(512, 192);
    c.lineTo(0, 320);
    c.fill();
    c.strokeStyle = "#020914";
    c.lineWidth = 6;
    for (const x of [25, 261]) {
      c.beginPath();
      c.moveTo(x, 400);
      c.lineTo(x + 210, 355);
      c.stroke();
    }
    c.fillStyle = "#030f1d";
    c.fillRect(100, 502, 312, 107);
    for (let i = 0; i < 6; i++) {
      c.fillStyle = "#8292a0";
      c.fillRect(105, 512 + 12 * i, 302, 3);
    }
    for (const x of [8, 420]) {
      c.fillStyle = "#e7ffff";
      c.fillRect(x, 492, 84, 20);
      c.fillRect(x + 33, 517, 19, 36);
    }
    label(c, "K A G Z", 256, 456, 24, 160);
    c.fillStyle = "#e8f0f7";
    c.fillRect(182, 562, 148, 36);
    label(c, "34  KZ  51", 256, 581, 21, 120, "#0b1421");
  });
}
export function createArrival(canvas: HTMLCanvasElement, home: Team, away: Team, stadium: string) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: false });
  const scene = new T.Scene(),
    cam = new T.PerspectiveCamera(35, 1.8, 0.1, 130);
  scene.background = new T.Color("#102443");
  scene.fog = new T.FogExp2("#162b44", 0.013);
  const cube = new T.BoxGeometry(),
    panel = new T.PlaneGeometry();
  const mats = new Map<string, T.MeshBasicMaterial>();
  function box(
    parent: T.Object3D,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: string,
  ) {
    let mat = mats.get(color);
    if (!mat) {
      mat = new T.MeshBasicMaterial({ color });
      mats.set(color, mat);
    }
    const mesh = new T.Mesh(cube, mat);
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, d);
    parent.add(mesh);
    return mesh;
  }
  function surface(
    parent: T.Object3D,
    map: T.Texture,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    glow = false,
  ) {
    const mat = new T.MeshBasicMaterial({
      map,
      transparent: glow,
      depthWrite: !glow,
      blending: glow ? T.AdditiveBlending : T.NormalBlending,
    });
    const mesh = new T.Mesh(panel, mat);
    mesh.scale.set(w, h, 1);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }
  const haze = paint(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "#efffff");
    g.addColorStop(0.2, "#9addff70");
    g.addColorStop(1, "#70bcff00");
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
  const asphalt = paint(1024, 512, (c) => {
    c.fillStyle = gradient(c, 512, "#203f5d", "#172438", "#131928", "#0f1923");
    c.fillRect(0, 0, 1024, 512);
    let seed = 90;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 45000; i++) {
      c.fillStyle = rand() > 0.55 ? "#aecce91c" : "#02091442";
      c.fillRect(rand() * 1024, rand() * 512, 1 + rand() * 5, 1);
    }
  });
  surface(scene, asphalt, 0, 0, 3, 76, 38).rotation.x = -Math.PI / 2;
  for (let i = -8; i < 9; i++) box(scene, i * 5, 0.008, 3.6, 2.6, 0.012, 0.1, "#8c9eaa");
  const facade = paint(2048, 640, (c) => {
    c.fillStyle = gradient(c, 640, "#27425d", "#1e344b", "#071624", "#0c1825");
    c.fillRect(0, 0, 2048, 640);
    for (let i = 0; i < 128; i++) {
      c.fillStyle = "#050f1e88";
      c.fillRect(i * 16, 0, 5, 640);
      c.fillStyle = "#89c0fa33";
      c.fillRect(i * 16 + 5, 0, 1, 640);
    }
    c.fillStyle = "#0b1627";
    c.fillRect(0, 204, 2048, 158);
    for (let i = 0; i < 28; i++) {
      c.fillStyle = gradient(c, 381, "#243a56", "#101e30", i % 4 === 0 ? "#d79354" : "#639ab8");
      c.fillRect(i * 74, 218, 68, 120);
    }
    c.fillStyle = "#f1ffff";
    c.fillRect(0, 202, 2048, 4);
    for (let i = 0; i < 8; i++) {
      c.fillStyle = "#213244";
      c.fillRect(i * 256, 367, 241, 273);
      c.fillStyle = "#05101b";
      c.fillRect(i * 256 + 11, 420, 217, 220);
      c.fillStyle = "#baeaff";
      c.fillRect(i * 256 + 44, 407, 148, 4);
      label(c, "0" + (i + 1), i * 256 + 120, 462, 32, 94, "#90aabe");
    }
  });
  for (let i = -1; i <= 1; i++) surface(scene, facade, -6 + 40 * i, 6.25, -9, 40, 12.5);
  box(scene, -6, 12.6, -8.6, 98, 0.36, 2, "#122134");
  box(scene, -6, 12.38, -7.6, 98, 0.09, 0.1, "#b3f3ff");
  const banner = paint(2048, 240, (c) => {
    c.fillStyle = "#0b1b2a";
    c.fillRect(0, 0, 2048, 240);
    label(c, stadium || "KAGZ   /   SÜPER LİG", 1024, 122, 134, 1870);
  });
  surface(scene, banner, -6, 7.25, -8.24, 18, 2.11);
  for (let i = -8; i <= 8; i++) {
    const x = i * 5;
    box(scene, x, 2.45, -6, 0.09, 4.9, 0.09, "#344357");
    box(scene, x, 4.91, -6, 0.8, 0.09, 0.22, "#ecffff");
    surface(scene, haze, x, 4.9, -5.84, 3, 2, true).material.opacity = 0.7;
    surface(scene, haze, x, 0.026, -4.6, 2, 6, true).rotation.x = -Math.PI / 2;
    box(scene, x, 5.4, -8.5, 0.15, 10.8, 0.18, "#31435a").rotation.z = -0.24;
  }
  const shadow = paint(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "#02060de6");
    g.addColorStop(0.72, "#010716c0");
    g.addColorStop(1, "#01071600");
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
  function coach(team: Team) {
    const root = new T.Group();
    scene.add(root);
    const shade = surface(root, shadow, 0, 0.042, 0, 17, 5.4);
    shade.rotation.x = -Math.PI / 2;
    shade.material.transparent = true;
    const shell = new T.Mesh(
      new RoundedBoxGeometry(12, 3.32, 2.6, 3, 0.19),
      new T.MeshBasicMaterial({ color: team.primaryColor }),
    );
    root.add(shell);
    shell.position.y = 2.07;
    surface(root, side(team), 0, 2.07, 1.304, 11.78, 3.17);
    surface(root, front(team), 6.008, 2.07, 0, 2.38, 3.13).rotation.y = Math.PI / 2;
    box(root, -0.4, 3.8, 0, 6.2, 0.18, 2.15, "#9aaab6");
    box(root, 0, 0.39, 0, 11.65, 0.26, 2.18, "#0c1421");
    box(root, 0, 0.44, 1.27, 11.7, 0.1, 0.1, "#081523");
    const wheels: T.Group[] = [];
    for (const x of [-4.3, -2.95, 3.8]) {
      for (const z of [1.14, -1.14]) {
        const tyre = new T.Mesh(
          new T.CylinderGeometry(0.56, 0.56, 0.33, 32),
          new T.MeshBasicMaterial({ color: "#080e18" }),
        );
        tyre.rotation.x = Math.PI / 2;
        tyre.position.set(x, 0.56, z);
        root.add(tyre);
      }
      const wheel = new T.Group();
      root.add(wheel);
      wheel.position.set(x, 0.56, 1.305);
      wheels.push(wheel);
      for (const [r, z, color] of [
        [0.56, 0.01, "#070b12"],
        [0.53, 0.04, "#17202a"],
        [0.395, 0.07, "#9eadb9"],
        [0.337, 0.09, "#48596b"],
        [0.21, 0.11, "#ccd5de"],
      ] as const) {
        const disc = new T.Mesh(new T.CircleGeometry(r, 32), new T.MeshBasicMaterial({ color }));
        disc.position.z = z;
        wheel.add(disc);
      }
      for (let j = 0; j < 10; j++) {
        const a = (j * Math.PI) / 5;
        box(wheel, Math.cos(a) * 0.28, Math.sin(a) * 0.28, 0.108, 0.07, 0.07, 0.016, "#081727");
      }
    }
    for (const sign of [-1, 1]) {
      box(root, 5.84, 3.38, sign * 1.49, 0.4, 0.08, 0.52, "#111e29");
      box(root, 6, 3.06, sign * 1.69, 0.19, 0.59, 0.17, "#111e29");
      const beam = surface(root, haze, 6.07, 1.19, sign, 1.7, 0.94, true);
      beam.rotation.y = 1.18;
      const light = surface(root, haze, 7.65, 0.044, sign, 4.9, 1.4, true);
      light.rotation.x = -Math.PI / 2;
      light.material.opacity = 0.55;
    }
    return { root, wheels };
  }
  const buses = [coach(home), coach(away)];
  const stripe = box(scene, 0, 5.25, -8.1, 80, 0.17, 0.13, home.primaryColor);
  let width = 0,
    height = 0;
  function draw(ms: number, w: number, h: number) {
    if (!w || !h) return;
    if (w !== width || h !== height) {
      width = w;
      height = h;
      renderer.setSize(w, h, false);
      cam.aspect = w / h;
      cam.fov = Math.max(34, (2 * Math.atan(0.55 / cam.aspect) * 180) / Math.PI);
      cam.updateProjectionMatrix();
    }
    const which = ms < ARRIVAL_MS / 2 ? 0 : 1;
    const p = T.MathUtils.clamp((ms - (which * ARRIVAL_MS) / 2) / (ARRIVAL_MS / 2), 0, 1);
    stripe.material.color.set(which === 0 ? home.primaryColor : away.primaryColor);
    buses.forEach(({ root, wheels }, i) => {
      root.visible = i === which;
      if (!root.visible) return;
      const x = 0.45 - 10 * (1 - p) ** 2.2;
      root.position.x = x;
      for (const wheel of wheels) wheel.rotation.z = -x / 0.56;
    });
    const x = buses[which]!.root.position.x;
    cam.position.set(
      10.8 + x * 0.48 - 1.65 * p + which * 1.6,
      2.1 + 1.1 * p - which * 0.9,
      13.1 - 1.3 * p - which * 1.1,
    );
    cam.lookAt(x + 1, 2.56, 0);
    renderer.render(scene, cam);
  }
  function dispose() {
    const seen = new Set<T.BufferGeometry | T.Material | T.Texture>();
    scene.traverse((o) => {
      if (o instanceof T.Mesh) {
        seen.add(o.geometry);
        seen.add(o.material);
        if (o.material.map) seen.add(o.material.map);
      }
    });
    for (const item of seen) item.dispose();
    renderer.dispose();
  }
  return { draw, dispose };
}

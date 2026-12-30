import * as T from "three";
import { modelRig, keeperKits, type Kit } from "../goal3d/players";
import { coachKit } from "../goal3d/bench";
import { armAim } from "../goal3d/arm-aim";
import type { GoalAssets } from "../goal3d/assets";
import type { Side, MatchLineups } from "@kagz/shared";

export function lockerRoom(
  canvas: HTMLCanvasElement,
  player: NonNullable<GoalAssets["player"]>,
  kits: Record<Side, Kit>,
  lineups: MatchLineups,
  side: Side,
  name: string,
  places: ReadonlyMap<number, { left: string; top: string }>,
) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true });
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(43, 1.8, 0.04, 28);
  scene.background = new T.Color("#111b2a");
  const kit = kits[side],
    keeper = keeperKits(kits.home, kits.away)[side];
  const people = [...lineups[side]].sort((a, b) => a.slot - b.slot);
  const cube = new T.BoxGeometry(),
    plane = new T.PlaneGeometry();
  const materials = new Map<string, T.Material>();
  function box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: string,
    lit = false,
  ) {
    const key = color + lit;
    let mat = materials.get(key);
    if (!mat) {
      mat = lit ? new T.MeshBasicMaterial({ color }) : new T.MeshLambertMaterial({ color });
      materials.set(key, mat);
    }
    const obj = new T.Mesh(cube, mat);
    obj.position.set(x, y, z);
    obj.scale.set(w, h, d);
    scene.add(obj);
    return obj;
  }
  function sign(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    draw: (c: CanvasRenderingContext2D) => void,
  ) {
    const el = document.createElement("canvas");
    el.width = 1024;
    el.height = 512;
    const c = el.getContext("2d")!;
    draw(c);
    const map = new T.CanvasTexture(el);
    map.colorSpace = T.SRGBColorSpace;
    map.anisotropy = 4;
    const mesh = new T.Mesh(plane, new T.MeshBasicMaterial({ map }));
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, 1);
    scene.add(mesh);
  }
  const fill = (c: CanvasRenderingContext2D, color: string) => {
    c.fillStyle = color;
    c.fillRect(0, 0, 1024, 512);
  };
  function text(c: CanvasRenderingContext2D, value: string, y: number, size: number) {
    c.font = "bold " + size + "px Arial";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = "white";
    c.fillText(value.toLocaleUpperCase("tr-TR"), 512, y, c.getTransform().a < 1 ? 3700 : 940);
  }
  box(0, -0.06, 0, 16, 0.12, 15, "#364253");
  box(0, 1.8, -3.6, 14, 3.8, 0.2, "#102134");
  box(0, 3.65, 0, 14, 0.1, 12, "#192839");
  for (const i of [-1, 1]) {
    box(5.65 * i, 1.8, 0, 0.16, 3.8, 12, "#1c2d45");
    box(2.6 * i, 3.55, -0.35, 0.18, 0.05, 6, "#e6f6ff", true);
  }
  for (let i = -6; i <= 6; i++) box(i, 0.003, 0, 0.012, 0.006, 13, "#1e2630");
  const coach = modelRig(scene, player, {
    side,
    slot: 10,
    actions: [],
    kit: coachKit(kit, side),
    playerId: "coach-" + side,
  });
  const arm = armAim(coach.group);
  const rigs = people.map((p, i) => {
    const x = (i - 5) * 0.97;
    box(x, 1.35, -3.37, 0.93, 2.68, 0.12, "#24384c");
    box(x - 0.475, 1.36, -3.12, 0.055, 2.72, 0.62, "#121d2d");
    box(x, 2.22, -3.13, 0.94, 0.055, 0.55, "#0a1423");
    box(x, 2.18, -2.87, 0.82, 0.021, 0.025, "#ffe6b5", true);
    box(x, 0.49, -2.97, 0.935, 0.13, 0.82, "#97603d");
    box(x, 0.25, -3.02, 0.92, 0.39, 0.68, "#101e2d");
    box(x, 0.35, -2.67, 0.16, 0.03, 0.036, "#788899");
    sign(x, 2.46, -2.84, 0.915, 0.4, (c) => {
      fill(c, "#0c1727");
      text(c, p.name.split(" ").at(-1) ?? p.name, 178, 144);
      text(c, String(p.shirtNumber ?? "–"), 386, 174);
      c.fillStyle = kit.primary;
      c.fillRect(0, 0, 1024, 22);
    });
    box(x, 1.89, -3.24, 0.05, 0.11, 0.11, "#b7bec8");
    box(x, 1.44, -3.16, 0.51, 0.82, 0.16, "#0e1725");
    for (let j = 0; j < 4; j++)
      box(x - 0.15 + j * 0.1, 1.45, -3.066, 0.028, 0.78, 0.025, "#182834");
    box(x, 1.16, -3.04, 0.52, 0.04, 0.02, kit.primary);
    const rig = modelRig(scene, player, {
      side,
      slot: p.slot,
      kit: p.slot === 0 ? keeper : kit,
      playerId: p.playerId,
      position: p.position,
      shirtNumber: p.shirtNumber ?? undefined,
      actions: [],
    });
    rig.setDistant?.(true);
    const index = i < 6 ? i : i - 6,
      dir = i < 6 ? -1 : 1;
    return { rig, x: dir * (2.48 - 0.062 * index * index), z: -1.53 + index * 0.78 };
  });
  box(0, 2.83, -3.11, 11.3, 0.22, 0.7, "#09121f");
  box(0, 2.76, -2.74, 11.3, 0.033, 0.04, kit.primary, true);
  sign(0, 3.19, -3.22, 5.6, 0.62, (c) => {
    fill(c, "#101d2d");
    c.save();
    c.translate(512, 0);
    c.scale(0.24, 1);
    c.translate(-512, 0);
    text(c, name, 264, 252);
    c.restore();
  });
  const boardX = 1.09;
  box(boardX, 1.43, -2.3, 1.68, 1.19, 0.07, "#bac5cb");
  for (const x of [-0.64, 0.64]) box(boardX + x, 0.43, -2.3, 0.042, 0.85, 0.042, "#778496");
  sign(boardX, 1.43, -2.25, 1.58, 1.09, (c) => {
    fill(c, "#124b49");
    c.lineWidth = 4;
    c.strokeStyle = "#99ccc2";
    c.strokeRect(25, 22, 974, 468);
    c.strokeRect(25, 128, 146, 256);
    c.strokeRect(853, 128, 146, 256);
    c.beginPath();
    c.arc(512, 256, 76, 0, 2 * Math.PI);
    c.moveTo(512, 22);
    c.lineTo(512, 490);
    c.stroke();
    const pts = people.map((p) => {
      const point = places.get(p.slot);
      return point ? [1024 - 10.24 * parseFloat(point.top), 5.12 * parseFloat(point.left)] : null;
    });
    pts.forEach((pos, i) => {
      if (!pos) return;
      const [x, y] = pos;
      c.fillStyle = "#e8ffff";
      c.beginPath();
      c.arc(x!, y!, 24, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "#122134";
      c.textAlign = "center";
      c.font = "bold 26px Arial";
      c.fillText(String(people[i]?.shirtNumber ?? ""), x!, y! + 9);
    });
  });
  const hemi = new T.HemisphereLight(0xe3efff, 0xa9bad3, 1.6);
  scene.add(hemi);
  const key = new T.DirectionalLight(0xffeddc, 2.1);
  key.position.set(3, 6, 4);
  scene.add(key);
  const rim = new T.DirectionalLight(0xaaddff, 1.4);
  rim.position.set(-3, 4, -5);
  scene.add(rim);
  const shadow = new T.CircleGeometry(1, 24),
    shadowMat = new T.MeshBasicMaterial({ color: 0x030811, transparent: true, opacity: 0.42 });
  for (const pos of [...rigs, { x: -0.28, z: -1.53 }]) {
    const m = new T.Mesh(shadow, shadowMat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(pos.x, 0.012, pos.z);
    m.scale.set(0.39, 0.27, 1);
    scene.add(m);
  }
  const look = new T.Vector3(),
    aim = new T.Vector3();
  let last = -1;
  function draw(t: number, w: number, h: number) {
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) renderer.setSize(w, h, false);
    const snap = last < 0 || t < last || t - last > 0.3,
      dt = snap ? 0 : t - last;
    last = t;
    arm.restore();
    const x = -0.29 + 0.13 * Math.sin(1.33 * t);
    coach.update(x, -1.53, t, dt, look.set(0.95 * Math.sin(t * 1.6), 1.45, 1.1), snap);
    arm.point(
      "l",
      aim.set(1, 0.08 + 0.28 * Math.sin(4 * t), 0.24).normalize(),
      T.MathUtils.smoothstep(t, 0.2, 0.92) * (1 - T.MathUtils.smoothstep(t, 2, 2.7)) * 0.95,
    );
    arm.point(
      "r",
      aim.set(-0.33, 0.17 * Math.cos(6 * t), 1).normalize(),
      T.MathUtils.smoothstep(t, 2.1, 2.85) * (1 - T.MathUtils.smoothstep(t, 4.1, 4.9)) * 0.9,
    );
    rigs.forEach(({ rig, x: px, z }, i) => {
      rig.update(px, z, t, dt, look.set(x + 0.12 * Math.sin(t * 2 + i), 1.65, -1.52), snap);
    });
    const k = T.MathUtils.smoothstep(t, 0, 5);
    camera.aspect = w / h;
    camera.fov = Math.min(85, Math.max(39, (2 * Math.atan(0.59 / camera.aspect) * 180) / Math.PI));
    camera.updateProjectionMatrix();
    camera.position.set(
      (side === "home" ? 1 : -1) * (0.28 - 0.55 * k),
      2.14 - 0.55 * k,
      5.25 - 3.49 * k,
    );
    camera.lookAt(-0.12, 1.48, -1.65);
    renderer.render(scene, camera);
  }
  function dispose() {
    const used = new Set<{ dispose(): void }>();
    scene.traverse((o) => {
      if (o instanceof T.Mesh) {
        used.add(o.geometry);
        if (o instanceof T.SkinnedMesh) used.add(o.skeleton);
        for (const mat of Array.isArray(o.material) ? o.material : [o.material]) {
          used.add(mat);
          if (mat.map) used.add(mat.map);
        }
      }
    });
    used.forEach((o) => o.dispose());
    renderer.dispose();
  }
  return { draw, dispose };
}

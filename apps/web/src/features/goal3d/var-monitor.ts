import * as THREE from "three";
import type { PositionFrame } from "@kagz/shared";
import type { Review } from "./var-review";

function display(w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = false;
  map.minFilter = THREE.LinearFilter;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1, h / w),
    new THREE.MeshBasicMaterial({ map, toneMapped: false }),
  );
  return { mesh, ctx, map };
}
// Monitör gerçek kayıttaki top ve oyuncuların kuşbakışı tekrarını gösterir.
export function reviewMonitor(scene: THREE.Scene) {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  body.position.set(-5.2, 0, -37);
  body.rotation.y = -0.18;
  function box(w: number, h: number, d: number, y: number, color: number) {
    const o = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshStandardMaterial({ color }),
    );
    o.position.y = y;
    body.add(o);
  }
  box(1, 0.13, 0.72, 0.065, 0x141d29);
  box(0.24, 1.02, 0.25, 0.61, 0x223141);
  box(1.46, 0.94, 0.16, 1.56, 0x111723);
  box(1.49, 0.045, 0.44, 2.04, 0x172333);
  box(1.44, 0.04, 0.18, 1.12, 0x1dedcf);
  const screen = display(384, 216),
    banner = display(704, 124);
  screen.mesh.position.set(0, 1.56, 0.09);
  screen.mesh.scale.setScalar(1.33);
  body.add(screen.mesh);
  const hud = banner.mesh;
  hud.material.depthTest = false;
  hud.material.depthWrite = false;
  hud.material.transparent = true;
  hud.renderOrder = 9999;
  group.add(hud);
  scene.add(group);
  let prior = "",
    last = -1;
  function update(
    r: Review,
    camera: THREE.PerspectiveCamera,
    frames: PositionFrame[],
    interval: number,
    broadcast: boolean,
  ) {
    const i = Math.max(
      0,
      Math.min(frames.length - 1, Math.floor((r.at - 2.5 + (r.age % 5) * 0.5) / interval)),
    );
    const f = frames[i];
    if (f && last !== i) {
      last = i;
      const c = screen.ctx;
      c.fillStyle = "#135543";
      c.fillRect(0, 0, 384, 216);
      c.strokeStyle = "#b4e9df";
      c.lineWidth = 2;
      c.strokeRect(8, 8, 368, 200);
      c.beginPath();
      c.moveTo(192, 8);
      c.lineTo(192, 208);
      c.stroke();
      c.beginPath();
      c.arc(192, 108, 29, 0, Math.PI * 2);
      c.stroke();
      function dot(x: number, y: number, color: string, radius: number) {
        c.beginPath();
        c.fillStyle = color;
        c.arc(8 + x * 0.35, 8 + y * 0.294, radius, 0, Math.PI * 2);
        c.fill();
      }
      for (const side of ["home", "away"] as const) {
        const team = f[side];
        for (let k = 0; k + 1 < team.length; k += 2)
          dot(team[k]!, team[k + 1]!, side === "home" ? "#80cfff" : "#ff9440", 5);
      }
      dot(f.ball[0], f.ball[1], "white", 6);
      c.fillStyle = "#071833";
      c.fillRect(10, 10, 90, 34);
      c.fillStyle = "white";
      c.font = "bold 25px Arial";
      c.fillText("VAR", 25, 36);
      screen.map.needsUpdate = true;
    }
    hud.visible = broadcast;
    if (!broadcast) return;
    const text = r.decision ? r.label : "POZİSYON İNCELENİYOR";
    if (text !== prior) {
      prior = text;
      const c = banner.ctx;
      c.fillStyle = "#06152c";
      c.fillRect(0, 0, 704, 124);
      c.fillStyle = r.decision ? "#54efbc" : "#ffd64e";
      c.fillRect(0, 0, 140, 124);
      c.font = "bold 52px Arial";
      c.fillStyle = "#07152c";
      c.fillText("VAR", 15, 81);
      c.fillStyle = "#adcedf";
      c.font = "bold 25px Arial";
      c.fillText(r.decision ? "SAHA KARARI" : "KAGZ   /   İNCELEME", 166, 42);
      c.font = "bold 39px Arial";
      c.fillStyle = "white";
      c.fillText(text, 165, 95, 515);
      banner.map.needsUpdate = true;
    }
    const dist = Math.max(1, camera.near + 0.3),
      h = 2 * dist * Math.tan((camera.fov * Math.PI) / 360),
      w = h * camera.aspect;
    const width = Math.min(w * 0.88, h * 0.79);
    hud.scale.setScalar(width);
    hud.position
      .set(-w * 0.46 + width / 2, -h * 0.44 + width * 0.088, -dist)
      .applyQuaternion(camera.quaternion)
      .add(camera.position);
    hud.quaternion.copy(camera.quaternion);
  }
  return { group, update };
}

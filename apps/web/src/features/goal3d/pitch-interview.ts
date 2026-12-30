import * as THREE from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { modelRig, type Kit } from "./players";
import { armAim } from "./arm-aim";
import type { Interview } from "./interview";

export function pitchInterview(scene: THREE.Scene, asset: GLTF, kit: Kit, info: Interview) {
  const player = modelRig(scene, asset, {
    side: info.side,
    slot: info.position === "GK" ? 0 : 9,
    kit,
    actions: [],
    playerId: info.id,
    shirtNumber: info.number,
    position: info.position,
  });
  const reporter = modelRig(scene, asset, {
    side: "away",
    slot: 7,
    kit: { wear: "suit", primary: "#151f33", secondary: "#0a1835", collarColor: "#34dabb" },
    actions: [],
    playerId: "kagz-pitch-reporter",
  });
  const arm = armAim(reporter.group);
  const mic = new THREE.Group();
  const black = new THREE.MeshStandardMaterial({ color: 0x101421 });
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.019, 0.31, 16), black);
  handle.position.y = 0.065;
  const foam = new THREE.Mesh(new THREE.SphereGeometry(0.053, 18, 12), black);
  foam.position.y = 0.26;
  const flag = new THREE.Mesh(
    new THREE.BoxGeometry(0.104, 0.078, 0.104),
    new THREE.MeshStandardMaterial({ color: 0x10caaa }),
  );
  flag.position.y = 0.166;
  mic.add(handle, foam, flag);
  const canvas = document.createElement("canvas");
  canvas.width = 1440;
  canvas.height = 226;
  const c = canvas.getContext("2d")!;
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const hud = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 226 / 1440),
    new THREE.MeshBasicMaterial({
      map,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      toneMapped: false,
    }),
  );
  hud.renderOrder = 9999;
  const keyLight = new THREE.PointLight(0xffefda, 4.6, 4.5, 2);
  keyLight.position.set(-0.15, 2.34, 24.52);
  scene.add(mic, hud, keyLight);
  const objects = [player.group, reporter.group, mic, hud, keyLight];
  const look = new THREE.Vector3(),
    axis = new THREE.Vector3(),
    up = new THREE.Vector3(0, 1, 0);
  let prior = -1;
  function update(camera: THREE.PerspectiveCamera, time: number, dt: number, snap: boolean) {
    const s = time / 3;
    const phase = s < 4 ? 0 : s < 8 ? 1 : 2;
    const pass = THREE.MathUtils.smoothstep(s, 3.4, 4.12);
    const z = 23;
    arm.restore();
    player.update(
      -0.48,
      z,
      time,
      dt,
      look.set(0.51, 1.54, z + 0.8 + pass * 0.5 + 0.18 * Math.sin(s * 2)),
      snap,
    );
    reporter.update(0.52, z, time, dt, look.set(-0.55, 1.56, z + 0.68), snap);
    axis.set(-0.36 - pass * 0.58, -0.81 + pass * 0.72, 0.45 - 0.32 * pass).normalize();
    look.set(-0.32 - pass * 0.59, 0.86 - pass * 0.61, 0.26 - 0.12 * pass).normalize();
    arm.point("r", axis, 1, look);
    mic.visible = arm.grip("r", mic.position, look);
    mic.position.x -= 0.04;
    mic.position.y -= 0.018;
    mic.quaternion.setFromUnitVectors(up, axis.set(0.39 - pass * 1.56, 1, 0.04).normalize());
    camera.position.set(0, 1.6, z + 3.12);
    camera.fov = Math.min(74, 26 * Math.max(1, 1.62 / camera.aspect));
    camera.updateProjectionMatrix();
    camera.lookAt(0, 1.33, z);
    if (phase !== prior) {
      prior = phase;
      c.clearRect(0, 0, 1440, 226);
      c.fillStyle = "#07172bf7";
      c.fillRect(0, 0, 1440, 226);
      c.fillStyle = "#58f6c6";
      c.fillRect(0, 0, 12, 226);
      c.font = "bold 31px Arial";
      c.fillText("KAGZ   /   MAÇIN OYUNCUSU", 42, 46);
      c.fillStyle = "#ffffff";
      c.font = "bold 52px Arial";
      c.fillText(info.name, 40, 108, 685);
      c.fillStyle = "#a9c9df";
      c.font = "bold 34px Arial";
      const stat =
        info.position === "GK"
          ? info.saves + " kurtarış"
          : info.goals + " gol    " + info.assists + " asist";
      c.fillText(
        stat + "     /     " + info.rating.toFixed(1).replace(".", ",") + " puan",
        736,
        103,
        650,
      );
      c.fillStyle = "#1b3651";
      c.fillRect(12, 130, 1428, 96);
      c.fillStyle = "#58f6c6";
      c.font = "bold 31px Arial";
      c.fillText(phase ? "OYUNCU" : "MUHABİR", 42, 189);
      c.fillStyle = "white";
      c.font = "bold 42px Arial";
      c.fillText([info.question, info.answer, info.closing][phase]!, 224, 192, 1180);
      map.needsUpdate = true;
    }
    const d = Math.max(1, camera.near + 0.3),
      h = 2 * d * Math.tan((camera.fov * Math.PI) / 360),
      w = h * camera.aspect;
    const width = Math.min(0.91 * w, 1.47 * h);
    hud.scale.setScalar(width);
    hud.position
      .set(0, -0.345 * h + width * 0.0785, -d)
      .applyQuaternion(camera.quaternion)
      .add(camera.position);
    hud.quaternion.copy(camera.quaternion);
  }
  return { objects, update };
}

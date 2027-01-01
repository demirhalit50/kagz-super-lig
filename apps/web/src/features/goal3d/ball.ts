import { loftSpin, type Loft } from "./cross-kinds";
import { ballSpin } from "./shot-kinds";
import type { DrivenShot } from "./strike";
import * as THREE from "three";
import { ballSkin } from "./ball-skin";

export const BALL_R = 0.11;

export function createBall() {
  const skin = ballSkin();
  const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(BALL_R, 6), skin.material);
  // Yakında ışık topu yuvarlak gösterir; uzakta birkaç piksele düşen top parlak kalır.
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    const far = THREE.MathUtils.smoothstep(camera.position.distanceTo(mesh.position), 12, 48);
    mesh.material.emissiveIntensity = 0.45 + 3.4 * far;
  };
  mesh.castShadow = true;
  const axis = new THREE.Vector3();
  const undo = new THREE.Quaternion();
  let lastX = 0,
    lastZ = 0;
  /** `press`: temasın ezdiği yön (dünya) ve pay; top o yöne doğru basık çizilir. */
  function move(
    x: number,
    z: number,
    height: number,
    snap: boolean,
    shot?: DrivenShot | Loft,
    press?: THREE.Vector3,
  ) {
    const r = BALL_R * mesh.scale.x;
    axis.set(z - lastZ, 0, lastX - x);
    lastX = x;
    lastZ = z;
    const distance = axis.length();
    let turned = 0;
    if (snap) mesh.quaternion.identity();
    else if (distance > 0) {
      // Havada topun dönüşü sürer, zeminle aynı açısal hızda yuvarlanmaz.
      const air = THREE.MathUtils.smoothstep(height, 0.02, 0.32);
      const spin = shot && "hops" in shot ? loftSpin(shot, air) : ballSpin(shot, air);
      // Yatay sapmanın metre cinsinden büyüklüğü, yan dönüşü belirler.
      // Top yere indiğinde dönme ekseni yeniden yuvarlanma eksenine yaklaşır.
      let side = spin.side;
      if (shot && !("hops" in shot) && shot.bend && side * shot.bend > 0) {
        const arc = Math.abs(shot.bend) * Math.hypot(shot.dx, shot.dz);
        side *= THREE.MathUtils.lerp(0.64, 1.26, THREE.MathUtils.smoothstep(arc, 0.08, 1.6));
      }
      axis.multiplyScalar(spin.roll).setY(distance * side * (shot ? 0.22 + 0.78 * air : 1));
      const angle = (spin.rate * distance) / r;
      if (axis.lengthSq() > 0) mesh.rotateOnWorldAxis(axis.normalize(), angle);
      turned = Math.abs(angle);
    }
    // Bir karede üçte bir turdan fazla dönen topun deseni göze karışır.
    skin.spin.value = THREE.MathUtils.smoothstep(turned, 1.1, 3);
    skin.press.value.set(0, 0, 0);
    if (press) skin.press.value.copy(press).applyQuaternion(undo.copy(mesh.quaternion).invert());
    mesh.position.set(x, r + height, z);
  }
  return { mesh, move };
}

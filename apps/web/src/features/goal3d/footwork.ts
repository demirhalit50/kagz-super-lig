import * as THREE from "three";

// Analitik iki kemik çözümü. Diz, klibin mevcut bükülme düzleminde kalır.
// Ayak açısı çözümden sonra korunur, böylece topuk serbestçe kalkabilir.
export function footwork(root: THREE.Object3D, remember: (name: string) => void) {
  const ankle = new THREE.Vector3(),
    knee = new THREE.Vector3(),
    hip = new THREE.Vector3();
  const goal = new THREE.Vector3(),
    direction = new THREE.Vector3(),
    pole = new THREE.Vector3(),
    aim = new THREE.Vector3(),
    from = new THREE.Vector3();
  const angle = new THREE.Quaternion(),
    sole = new THREE.Quaternion();
  function rotate(bone: THREE.Object3D, child: THREE.Object3D, to: THREE.Vector3) {
    const parent = bone.parent!;
    parent.worldToLocal(child.getWorldPosition(from)).sub(bone.position).normalize();
    parent.worldToLocal(aim.copy(to)).sub(bone.position).normalize();
    bone.quaternion.premultiply(angle.setFromUnitVectors(from, aim));
  }
  const legs = ["_l", "_r"].map((end, i) => {
    const a = root.getObjectByName("thigh" + end),
      b = root.getObjectByName("calf" + end),
      c = root.getObjectByName("foot" + end);
    if (!a || !b || !c) return;
    // Tabanın topuk ve ön dişleri, kemik uzayında. Ölçüler boots.ts ile aynı.
    const solePoint = (z: number) =>
      c.worldToLocal(new THREE.Vector3(i ? -0.127 : 0.127, -0.009, z));
    return {
      toe: root.getObjectByName("ball" + end),
      a,
      b,
      c,
      front: solePoint(0.122),
      back: solePoint(-0.116),
      point: new THREE.Vector3(),
      heel: new THREE.Vector3(),
      anchor: new THREE.Vector3(),
      locked: false,
      strain: 0,
    };
  });
  function release() {
    for (const leg of legs) if (leg) leg.locked = false;
  }
  function plant(weight: number, speed: number) {
    if (weight < 0.02) {
      release();
      return;
    }
    for (const leg of legs) {
      if (!leg) continue;
      const { a, b, c, point, heel, anchor } = leg;
      c.localToWorld(point.copy(leg.front));
      c.localToWorld(heel.copy(leg.back));
      const h = Math.min(point.y, heel.y);
      if (h > 0.105) {
        leg.locked = false;
        continue;
      }
      c.getWorldPosition(ankle);
      a.getWorldPosition(hip);
      b.getWorldPosition(knee);
      const lengthA = knee.distanceTo(hip),
        lengthB = knee.distanceTo(ankle);
      if (!leg.locked) {
        // İlk temasın az önünde, ağırlık merkezinin altına doğru bas.
        anchor.copy(point);
        leg.strain = 0;
        const reach = direction.subVectors(point, hip).setY(0);
        anchor.addScaledVector(reach, -0.31 * THREE.MathUtils.smoothstep(speed, 1, 5));
        leg.locked = true;
      }
      const gap = Math.hypot(anchor.x - point.x, anchor.z - point.z);
      // İtiş bitince aynı basışta eski noktaya tekrar kilitlenme.
      leg.strain = Math.max(leg.strain, gap);
      const grip =
        weight *
        (1 - THREE.MathUtils.smoothstep(h, 0.012, 0.105)) *
        (1 - THREE.MathUtils.smoothstep(leg.strain, 0.49, 0.84));
      goal.copy(ankle);
      goal.x += (anchor.x - point.x) * grip;
      goal.z += (anchor.z - point.z) * grip;
      goal.y -= Math.min(h, h * grip);
      solve(leg, lengthA, lengthB);
    }
  }

  function solve(leg: NonNullable<(typeof legs)[number]>, lengthA: number, lengthB: number) {
    const { a, b, c } = leg;
    direction.subVectors(goal, hip);
    const d = THREE.MathUtils.clamp(
      direction.length(),
      Math.abs(lengthA - lengthB) + 0.001,
      lengthA + lengthB - 0.001,
    );
    direction.normalize();
    goal.copy(hip).addScaledVector(direction, d);
    // Diz düzleşirken bir önceki bükülmenin yönünü tersine çevirme.
    pole.subVectors(knee, hip);
    from.subVectors(ankle, hip).normalize();
    pole.addScaledVector(from, -pole.dot(from));
    if (pole.lengthSq() < 1e-6) return;
    pole.addScaledVector(direction, -pole.dot(direction)).normalize();
    const along = (lengthA * lengthA - lengthB * lengthB + d * d) / (2 * d);
    knee
      .copy(hip)
      .addScaledVector(direction, along)
      .addScaledVector(pole, Math.sqrt(Math.max(0, lengthA * lengthA - along * along)));
    c.getWorldQuaternion(sole).normalize();
    remember(a.name);
    remember(b.name);
    remember(c.name);
    rotate(a, b, knee);
    rotate(b, c, goal);
    c.quaternion
      .copy(c.parent!.getWorldQuaternion(angle).normalize().invert())
      .multiply(sole)
      .normalize();
  }

  function strike(foot: number, x: number, y: number, z: number, w: number) {
    const leg = legs[foot === 1 ? 0 : 1];
    if (!leg?.toe || w <= 0) return;
    const { a, b, c, toe } = leg;
    a.getWorldPosition(hip);
    b.getWorldPosition(knee);
    c.getWorldPosition(ankle);
    goal.set(x, y, z).sub(toe.getWorldPosition(from)).multiplyScalar(w).add(ankle);
    solve(leg, knee.distanceTo(hip), knee.distanceTo(ankle));
  }
  return { release, plant, strike };
}

import type { ShotSteps } from "./shot-steps";
import { STYLES } from "./shot-kinds";
import type { StrikePlan } from "./technique";
import { BALL_R } from "./ball";
import * as THREE from "three";

/** Topa değen yüzey: açıklık ve eğim, gerekirse türün temas noktasından farklı bir nokta. */
type KickFace = Pick<StrikePlan, "kind" | "opening" | "pitch"> & Partial<Pick<StrikePlan, "touch">>;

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
      c.worldToLocal(
        new THREE.Vector3((i ? -1 : 1) * (0.127 + 0.006 * Math.cos(z * 25)), -0.013, z),
      );
    return {
      bind: c.getWorldQuaternion(new THREE.Quaternion()).normalize(),
      scale: c.getWorldScale(new THREE.Vector3()),
      contact: new THREE.Vector3(),
      face: undefined as KickFace | undefined,
      toe: root.getObjectByName("ball" + end),
      a,
      b,
      c,
      front: solePoint(0.09),
      toeTip: c.worldToLocal(new THREE.Vector3(i ? -0.121 : 0.121, 0.003, 0.135)),
      tip: new THREE.Vector3(),
      pivot: 0,
      back: solePoint(-0.116),
      point: new THREE.Vector3(),
      heel: new THREE.Vector3(),
      anchor: new THREE.Vector3(),
      locked: false,
      strain: 0,
    };
  });
  // Her destek adımında ayak saha üzerinde sabit bir noktadan geçer.
  // Uçuşta topuk önce arkada yükselir, sonra diz öne gelir. Poz yalnız
  // maçta kat edilen yolun fazından türetilir, kök konumu değişmez.
  function cycle(
    group: THREE.Object3D,
    phase: number,
    width: number,
    stride: number,
    sprint: number,
    w: number,
    cut: number,
    brake: number,
    drive: number,
    travel: number,
  ) {
    // Kalça viraja erken döner. Basan ayak gerçek ilerleme ekseninde
    // geriye çalışır, dış ayak yeni yöne doğru itiş yapar.
    const yaw =
        group.rotation.y +
        THREE.MathUtils.clamp(Math.atan2(Math.sin(travel), Math.cos(travel)), -0.66, 0.66),
      sin = Math.sin(yaw),
      cos = Math.cos(yaw);
    const support = (0.77 + 0.04 * sprint) / stride;
    for (let i = 0; i < 2; i++) {
      const leg = legs[i];
      if (!leg) continue;
      const side = i === 0 ? 1 : -1;
      const u = (phase + i * 0.5 + 1) % 1;
      const flight = Math.max(0, (u - support) / (1 - support));
      const stance = Math.min(1, u / support);
      const push = THREE.MathUtils.smoothstep(stance, 0.71, 1);
      const heel =
        THREE.MathUtils.smoothstep(flight, 0, 0.28) *
        (1 - THREE.MathUtils.smoothstep(flight, 0.28, 0.74));
      const swing = THREE.MathUtils.smoothstep(flight, 0.06, 0.8);
      // Dönüşte dış taban geniş basar. İlk adım kalçanın altında,
      // duruş adımı önde. Destekteki ayağın hızı gövdeye göre geri.
      const outside = Math.max(0, -side * cut);
      const advance = 0.3 + 0.02 * sprint + 0.13 * brake + 0.065 * outside - 0.11 * drive;
      const behind = advance - support * stride;
      const z =
        flight === 0
          ? advance - u * stride
          : behind +
            (advance - behind) * swing -
            stride * (1 - support) * flight * (1 - flight) * (1 - 2 * flight);
      const pitch =
        0.035 + 0.58 * push * (1 - THREE.MathUtils.smoothstep(flight, 0.27, 0.79)) + 0.57 * heel;
      face(leg, yaw + side * 0.035 + cut * 0.24 * (1 - push), pitch, w);
      leg.a.getWorldPosition(hip);
      leg.b.getWorldPosition(knee);
      leg.c.getWorldPosition(ankle);
      leg.c.localToWorld(leg.point.copy(leg.front));
      leg.c.localToWorld(leg.tip.copy(leg.toeTip));
      const soleY = ankle.y - Math.min(leg.point.y, leg.tip.y) + 0.003;
      const shift = 0.15 - ((leg.point.x - ankle.x) * sin + (leg.point.z - ankle.z) * cos);
      const along = z + shift;
      const lift = (0.16 + 0.11 * sprint) * heel + 0.21 * Math.sin(Math.PI * flight);
      const x = side * (width + 0.034 * heel + 0.148 * outside * (1 - heel));
      goal
        .set(
          group.position.x + x * cos + along * sin,
          soleY + lift,
          group.position.z - x * sin + along * cos,
        )
        .lerp(ankle, 1 - w);
      solve(leg, knee.distanceTo(hip), knee.distanceTo(ankle), yaw);
    }
  }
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
      // Ön dişler kalkarken son temas kramponun burnuna geçer.
      c.localToWorld(leg.tip.copy(leg.toeTip));
      const h = Math.min(point.y, heel.y, leg.tip.y);
      const touch = THREE.MathUtils.smoothstep(speed, 1, 6);
      // Yük alırken aşağı, bırakırken yukarı eşik. Eşik çevresinde çifte basışı önle.
      const clearance = 0.074 - 0.026 * touch + (leg.locked ? 0.018 * touch : 0);
      if (h > clearance) {
        leg.locked = false;
        continue;
      }
      c.getWorldPosition(ankle);
      a.getWorldPosition(hip);
      b.getWorldPosition(knee);
      const lengthA = knee.distanceTo(hip),
        lengthB = knee.distanceTo(ankle);
      if (!leg.locked) {
        // Yavaş adımda topuk, sprintte ön dişler ağırlığı alır.
        leg.pivot = THREE.MathUtils.smoothstep(point.y - heel.y, 0.012, 0.086) * (1 - touch);
        point.lerp(heel, leg.pivot);
        anchor.copy(point);
        leg.strain = 0;
        // Kramponun zemine değdiği gerçek nokta sabit kalır.
        anchor.addScaledVector(direction.subVectors(point, hip).setY(0), -0.09 * touch);
        leg.locked = true;
      } else point.lerp(heel, leg.pivot);
      const gap = Math.hypot(anchor.x - point.x, anchor.z - point.z);
      // İtiş bitince aynı basışta eski noktaya tekrar kilitlenme.
      leg.strain = Math.max(leg.strain, gap);
      // Önce topuğu kaldır, sonra yatay sabitlemeyi bırak. Çok uzun
      // adımda dizi germek yerine itişe geç. İki kemiğin boyu sabittir.
      const push = THREE.MathUtils.smoothstep(leg.strain, 0.21, 0.44);
      const lift = THREE.MathUtils.smoothstep(h, 0.035, clearance);
      const grip = weight * (1 - lift) * (1 - THREE.MathUtils.smoothstep(leg.strain, 0.25, 0.49));
      goal.copy(ankle);
      goal.x += (anchor.x - point.x) * grip;
      goal.z += (anchor.z - point.z) * grip;
      goal.y -= Math.min(h, h * grip);
      goal.y += weight * push * (0.086 * touch) * (1 - lift);
      solve(leg, lengthA, lengthB);
    }
  }

  function solve(
    leg: NonNullable<(typeof legs)[number]>,
    lengthA: number,
    lengthB: number,
    forward?: number,
  ) {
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
    if (forward === undefined) {
      pole.subVectors(knee, hip);
      from.subVectors(ankle, hip).normalize();
      pole.addScaledVector(from, -pole.dot(from));
    } else pole.set(Math.sin(forward), 0, Math.cos(forward));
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

  const orientation = new THREE.Quaternion(),
    euler = new THREE.Euler();
  type Leg = NonNullable<(typeof legs)[number]>;

  // Ayağın kemik eksenleri saha eksenlerinden farklı. Yönü, bağlanma
  // pozundaki krampondan başlayarak saha uzayında kur.
  function face(leg: Leg, yaw: number, pitch: number, w: number) {
    if (w <= 0) return;
    remember(leg.c.name);
    orientation.setFromEuler(euler.set(pitch, yaw, 0, "YXZ")).multiply(leg.bind);
    angle.copy(leg.c.parent!.getWorldQuaternion(sole)).normalize().invert().multiply(orientation);
    leg.c.quaternion.slerp(angle, w);
  }

  function support(foot: number, yaw: number, w: number) {
    const leg = legs[foot === 1 ? 1 : 0];
    if (leg) face(leg, yaw, 0, w);
  }

  // Topa göre sabit bir bilek hedefi. Dizi koşu yönünde tutarak
  // gövdenin dönüşünü çime basan krampona aktarma.
  function step(
    foot: number,
    sign: number,
    stance: { x: number; z: number; yaw: number },
    target: ShotSteps["support"],
    w: number,
  ) {
    const leg = legs[sign === 1 ? 0 : 1];
    if (!leg || w <= 0) return;
    const { x, z, yaw } = stance;
    const heading = yaw + foot * target.yaw;
    face(leg, heading, target.pitch, w);
    leg.a.getWorldPosition(hip);
    leg.b.getWorldPosition(knee);
    leg.c.getWorldPosition(ankle);
    const sin = Math.sin(yaw),
      cos = Math.cos(yaw);
    goal
      .set(
        x + foot * target.u * cos + target.z * sin,
        target.y,
        z - foot * target.u * sin + target.z * cos,
      )
      .lerp(ankle, 1 - w);
    solve(leg, knee.distanceTo(hip), knee.distanceTo(ankle), heading);
  }

  // Vuruşa göre tabanı çimin üzerinde tut, sonra kramponu topa doğru
  // kaydır. Kürenin ilk değdiği yüzey bileğin hedefini belirler.
  // Bir bacakta aynı teknik sürerken geometri tekrar taranmaz.
  function calibrate(leg: Leg, foot: number, plan: KickFace) {
    if (
      leg.face?.kind === plan.kind &&
      leg.face.pitch === plan.pitch &&
      leg.face.opening === plan.opening
    )
      return true;
    const shoe = leg.c.getObjectByName("Boot");
    if (!(shoe instanceof THREE.Mesh)) return false;
    const vertices = shoe.geometry.getAttribute("position");
    orientation
      .setFromEuler(euler.set(plan.pitch, foot * plan.opening, 0, "YXZ"))
      .multiply(leg.bind);
    const vertex = (i: number) =>
      from.fromBufferAttribute(vertices, i).multiply(leg.scale).applyQuaternion(orientation);
    let floor = Infinity;
    for (let i = 0; i < vertices.count; i++) floor = Math.min(floor, vertex(i).y);
    const y = 0.012 - floor;
    // Plase ayağın iç kenarında, dış ayak küçük parmak tarafında,
    // açık bilekte ise bağcıkların iç kenarında karşılanır.
    const x = foot * (plan.touch ?? STYLES[plan.kind].touch);
    let front = -Infinity;
    for (let i = 0; i < vertices.count; i++) {
      const p = vertex(i);
      const depth = BALL_R ** 2 - (p.x + x) ** 2 - (p.y + y - BALL_R) ** 2;
      if (depth >= 0) front = Math.max(front, p.z + Math.sqrt(depth));
    }
    if (!Number.isFinite(front)) return false;
    leg.contact.set(x, y, -front);
    leg.face = plan;
    return true;
  }

  // Savrulan bacak destek dizinin arkasına çaprazlanmasın. Topuk
  // kalçanın dışından yükselir, uyluk öne gelince bilek geride kalır.
  function chamber(
    foot: number,
    yaw: number,
    x: number,
    z: number,
    width: number,
    height: number,
    back: number,
    w: number,
  ) {
    const leg = legs[foot === 1 ? 0 : 1];
    if (!leg || !w) return;
    face(leg, yaw + foot * 0.32, 1.96, w);
    leg.a.getWorldPosition(hip);
    leg.b.getWorldPosition(knee);
    leg.c.getWorldPosition(ankle);
    const sin = Math.sin(yaw),
      cos = Math.cos(yaw);
    goal
      .set(x + foot * width * cos - back * sin, height, z - foot * width * sin - back * cos)
      .lerp(ankle, 1 - w);
    solve(leg, knee.distanceTo(hip), knee.distanceTo(ankle));
  }

  function impact(
    foot: number,
    plan: KickFace,
    yaw: number,
    x: number,
    z: number,
    across: number,
    lift: number,
    swing: number,
    w: number,
    lock: number,
  ) {
    const leg = legs[foot === 1 ? 0 : 1];
    if (!leg || !calibrate(leg, foot, plan)) return false;
    face(leg, yaw + foot * plan.opening, plan.pitch, lock);
    if (w <= 0) return true;
    const { a, b, c, contact } = leg;
    a.getWorldPosition(hip);
    b.getWorldPosition(knee);
    c.getWorldPosition(ankle);
    const dx = contact.x + across,
      dz = contact.z + swing;
    const sin = Math.sin(yaw),
      cos = Math.cos(yaw);
    goal.set(x + dz * sin + dx * cos, contact.y + lift, z + dz * cos - dx * sin).lerp(ankle, 1 - w);
    solve(leg, knee.distanceTo(hip), knee.distanceTo(ankle));
    return true;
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
  return { cycle, release, plant, strike, impact, support, chamber, step };
}

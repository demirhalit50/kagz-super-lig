import * as THREE from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { OpeningData } from "../match/MatchOpening";
import { dressPlayer } from "./appearance";
import { loadGoalAssets } from "./assets";
import {
  entranceRank,
  entranceStep,
  EXIT_SECONDS,
  warmStep,
  WARMUP_SECONDS,
} from "./entrance-motion";
import { fromDesign, kitCrestOf } from "./kit";
import { contactShadows } from "./pitch-details";
import { keeperKits } from "./players";
import {
  cameraFlashes,
  glowTexture,
  NIGHT_SKY,
  rain,
  roofLampSpots,
  skyGradient,
} from "./atmosphere";
import { resolveAtmosphere } from "./match-weather";
import { buildStands, END_GAP } from "./stands";
import { upperTier } from "./upper-tier";

function tunnel(scene: THREE.Scene, data: OpeningData) {
  const box = new THREE.BoxGeometry();
  const dark = new THREE.MeshStandardMaterial({ color: 0x12223b, roughness: 0.7 });
  const light = new THREE.MeshBasicMaterial({ color: 0xd9fdff, toneMapped: false });
  function bar(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    material: THREE.Material,
  ) {
    const part = new THREE.Mesh(box, material);
    part.scale.set(w, h, d);
    part.position.set(x, y, z);
    scene.add(part);
  }
  bar(0, 1.5, -16, 5, 3, 0.1, dark);
  bar(0, 3, -8, 4.7, 0.2, 16, dark);
  bar(0, -0.025, -8, 4.6, 0.04, 16, dark);
  for (const sign of [-1, 1]) {
    const club = sign < 0 ? data.home : data.away;
    const trim = new THREE.MeshBasicMaterial({ color: club.primaryColor });
    bar(sign * 2.32, 1.5, -8, 0.2, 3, 16, dark);
    bar(sign * 2.2, 1.05, -8, 0.06, 0.26, 16, trim);
    bar(sign * 2.18, 0.1, -8, 0.05, 0.04, 16, light);
    bar(sign * 2.39, 1.62, 0, 0.46, 3.24, 0.55, dark);
    bar(sign * 2.2, 1.47, 0.3, 0.055, 2.94, 0.04, light);
    bar(sign * 2.45, 1.47, 0.29, 0.24, 2.94, 0.05, trim);
    bar(sign * 31.3, 1.65, -2.8, 57.4, 3.3, 5.6, dark);
    const band = document.createElement("canvas");
    band.width = 1536;
    band.height = 192;
    const g = band.getContext("2d")!;
    const fill = g.createLinearGradient(0, 0, 1536, 0);
    fill.addColorStop(0, "#081329");
    fill.addColorStop(0.5, club.primaryColor);
    fill.addColorStop(1, "#081329");
    g.fillStyle = fill;
    g.fillRect(0, 0, 1536, 192);
    g.fillStyle = "#ffffff19";
    for (let i = 20; i < 1536; i += 80) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i + 36, 0);
      g.lineTo(i - 44, 192);
      g.lineTo(i - 80, 192);
      g.fill();
    }
    g.fillStyle = "#f3fcff";
    g.textAlign = "center";
    g.font = "italic bold 114px sans-serif";
    g.fillText(club.name.toLocaleUpperCase("tr"), 768, 137, 1350);
    const cloth = new THREE.CanvasTexture(band);
    cloth.colorSpace = THREE.SRGBColorSpace;
    const flag = new THREE.Mesh(
      new THREE.PlaneGeometry(12, 1.5),
      new THREE.MeshBasicMaterial({ map: cloth, toneMapped: false }),
    );
    flag.position.set(sign * 8.85, 1.48, 0.06);
    scene.add(flag);
    bar(sign * 31.3, 2.7, 0.01, 57.4, 0.24, 0.04, trim);
    bar(sign * 31.3, 0.28, 0.01, 57.4, 0.08, 0.04, light);
    for (let i = 0; i < 6; i++) {
      bar(sign * 1.6, 2.85, -1 - i * 2.5, 0.11, 0.05, 1.85, light);
    }
  }
  const banner = document.createElement("canvas");
  banner.width = 1024;
  banner.height = 128;
  const ctx = banner.getContext("2d")!;
  ctx.fillStyle = "#091a34";
  ctx.fillRect(0, 0, 1024, 128);
  ctx.fillStyle = "#f3fbff";
  ctx.textAlign = "center";
  ctx.font = "bold 66px sans-serif";
  ctx.fillText((data.home.stadiumName || data.home.name).toLocaleUpperCase("tr"), 512, 89, 930);
  const map = new THREE.CanvasTexture(banner);
  map.colorSpace = THREE.SRGBColorSpace;
  const fascia = new THREE.Mesh(
    new THREE.PlaneGeometry(5.3, 0.66),
    new THREE.MeshBasicMaterial({ map, toneMapped: false }),
  );
  fascia.position.set(0, 3.22, 0.34);
  scene.add(fascia);
  bar(0, 3.57, 0.34, 5.3, 0.035, 0.05, light);
  bar(0, 0.001, 4.4, 110, 0.002, 0.115, light);
  bar(0, 0.001, 32, 0.115, 0.002, 55, light);
}

/** Biçme şeritleri ve gece ışık havuzu: tek doku, çimin üstünde ince koyuluk. */
function pitchShade(night: boolean) {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 512;
  const g = c.getContext("2d")!;
  const stripes = 24;
  g.fillStyle = "rgba(0,18,6,.2)";
  for (let i = 0; i < stripes; i += 2)
    g.fillRect((i * c.width) / stripes, 0, c.width / stripes, c.height);
  if (night) {
    // Işık tünelin önünde toplanır, sahanın uzağı koyulaşır.
    const pool = g.createRadialGradient(512, 0, 60, 512, 0, 470);
    pool.addColorStop(0, "rgba(0,8,14,0)");
    pool.addColorStop(1, "rgba(0,8,14,.62)");
    g.fillStyle = pool;
    g.fillRect(0, 0, c.width, c.height);
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(140, 70),
    new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, -0.008, 35.3);
  return mesh;
}

/** Kısa yayın planı. Yürüyüşten hafif koşuya geçilir, maç saati ilerlemez. */
export async function prepareEntrance(
  canvas: HTMLCanvasElement,
  data: OpeningData,
  signal: AbortSignal,
) {
  const assets = await loadGoalAssets(false);
  const model = assets.player;
  const jog = model?.animations.find((clip) => clip.name === "jog");
  const walk = model?.animations.find((clip) => clip.name === "walk");
  if (signal.aborted || !model || !walk) return;
  const low = window.innerWidth < 780 || navigator.hardwareConcurrency <= 4;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !low, alpha: false });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.08, 180);
  const dispose = () => {
    scene.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      if (obj instanceof THREE.InstancedMesh) obj.dispose();
      if (obj instanceof THREE.SkinnedMesh) obj.skeleton.dispose();
      obj.geometry.dispose();
      for (const m of Array.isArray(obj.material) ? obj.material : [obj.material]) {
        m.map?.dispose();
        m.dispose();
      }
    });
    renderer.dispose();
    renderer.forceContextLoss();
  };
  signal.addEventListener("abort", dispose, { once: true });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  // Maçın havası: gece maçında çıkış da projektör altında (Burak, 2026-12-22).
  const { night, rain: wet } = resolveAtmosphere(data.fixture.id, data.fixture.scheduledAt);
  scene.background = night ? skyGradient(NIGHT_SKY) : new THREE.Color(0x95bcd8);
  scene.add(
    night
      ? new THREE.HemisphereLight(0x8fa9d8, 0x27402c, 0.42)
      : new THREE.HemisphereLight(0xe8f6ff, 0xb9b1a6, 1.43),
  );
  const key = new THREE.DirectionalLight(night ? 0xf4f7ff : 0xfff0dc, night ? 2.7 : 2.25);
  const keyOffset = night ? new THREE.Vector3(7, 11, 9) : new THREE.Vector3(6, 7, 5);
  key.position.copy(keyOffset);
  if (!low) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    key.castShadow = true;
    key.shadow.mapSize.setScalar(1536);
    key.shadow.normalBias = 0.02;
    key.shadow.bias = -0.0003;
    Object.assign(key.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, far: 36 });
  }
  scene.add(key, key.target);
  const edge = new THREE.DirectionalLight(night ? 0xdbe8ff : 0xd4eeff, night ? 2.4 : 2.1);
  edge.position.set(-2, 3, -4);
  scene.add(edge);
  if (assets.stadium && !night) {
    const sky = assets.stadium;
    sky.colorSpace = THREE.SRGBColorSpace;
    const sphere = new THREE.SphereGeometry(130, 48, 24).scale(-1, 1, 1);
    scene.add(new THREE.Mesh(sphere, new THREE.MeshBasicMaterial({ map: sky, toneMapped: false })));
  }
  if (assets.grass) {
    assets.grass.wrapS = assets.grass.wrapT = THREE.RepeatWrapping;
    assets.grass.repeat.set(42, 30);
    assets.grass.anisotropy = 4;
    assets.grass.colorSpace = THREE.SRGBColorSpace;
  }
  const turf = new THREE.Mesh(
    new THREE.PlaneGeometry(140, 100),
    new THREE.MeshStandardMaterial({
      color: assets.grass ? (night ? 0x86c9a4 : 0x74bbad) : 0x257633,
      map: assets.grass,
      roughness: wet ? 0.9 : 1,
    }),
  );
  turf.rotation.x = -Math.PI / 2;
  turf.position.set(0, -0.015, 50);
  turf.receiveShadow = true;
  scene.add(turf, pitchShade(night));
  const kit = (side: "home" | "away") => ({
    ...(data.kits
      ? fromDesign(data.kits[side])
      : {
          primary: data[side].primaryColor,
          secondary: data[side].secondaryColor,
          numberColor: "#ffffff",
        }),
    crest: kitCrestOf(data[side]),
  });
  const kits = { home: kit("home"), away: kit("away") };
  const keepers = keeperKits(kits.home, kits.away);
  const stands = buildStands(kits.home, kits.away, low);
  stands.group.position.set(0, 3.25, 43.9);
  scene.add(stands.group);
  const flashes = night ? cameraFlashes(END_GAP, low ? 90 : 220) : null;
  if (night) {
    const upper = upperTier(kits.home, kits.away, { home: data.home.name, away: data.away.name });
    stands.group.add(upper);
    // Tribün loş, ışık sahada: maç sahnesindeki gibi (atmosphere.ts).
    const seen = new Set<THREE.Material>();
    stands.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      for (const m of [o.material].flat() as THREE.MeshStandardMaterial[]) {
        if (!m.color || seen.has(m)) continue;
        seen.add(m);
        const lamp = !m.toneMapped && !m.map;
        m.color.multiplyScalar(lamp ? 4 : 0.55);
      }
    });
    const halo = new THREE.SpriteMaterial({
      map: glowTexture(),
      color: 0xeef4ff,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    for (const spot of roofLampSpots()) {
      const s = new THREE.Sprite(halo);
      s.position.copy(spot);
      s.scale.setScalar(10);
      stands.group.add(s);
    }
    stands.group.add(flashes!.points);
  }
  const drops = wet ? rain(low ? 3000 : 6000) : null;
  if (drops) {
    // Tünelin içine yağmaz: yağmur kutusu ağzın önünde başlar.
    drops.mesh.position.z = 36;
    scene.add(drops.mesh);
  }
  tunnel(scene, data);
  const cones = new THREE.Group();
  const marker = new THREE.CylinderGeometry(0.045, 0.18, 0.23, 12);
  const disk = new THREE.CylinderGeometry(0.2, 0.2, 0.035, 16);
  const orange = new THREE.MeshBasicMaterial({ color: 0xff6314 });
  const stripe = new THREE.MeshBasicMaterial({ color: 0xfff7e4 });
  for (const center of [-10, 10])
    for (const lane of [-1, 1])
      for (let i = -4; i <= 7; i++) {
        const x = center + lane * 1.58,
          z = 23 + 3.6 * i;
        const cone = new THREE.Mesh(marker, orange),
          base = new THREE.Mesh(disk, stripe);
        cone.position.set(x, 0.133, z);
        base.position.set(x, 0.017, z);
        cones.add(cone, base);
      }
  scene.add(cones);
  const shadows = contactShadows();
  scene.add(shadows.mesh);
  const actors = (["home", "away"] as const).flatMap((side) => {
    const order = [...data.lineups[side]].sort(
      (a, b) => entranceRank(a.slot) - entranceRank(b.slot),
    );
    return order.map((player, rank) => {
      const root = clone(model.scene);
      const group = new THREE.Group();
      group.add(root);
      scene.add(group);
      const keeper = player.slot === 0;
      const look = dressPlayer(
        root,
        keeper ? keepers[side] : kits[side],
        keeper,
        player.playerId,
        player.shirtNumber ?? undefined,
        player.position,
        player.slot * 2 + (side === "home" ? 0 : 1),
      );
      const mixer = new THREE.AnimationMixer(root);
      const walking = mixer.clipAction(walk).play();
      const running = jog ? mixer.clipAction(jog).play() : null;
      const head = root.getObjectByName("Head");
      const feet = ["foot_l", "foot_r"].map((name) => root.getObjectByName(name));
      const foot = new THREE.Vector3();
      let turn = 0;
      return (t: number, n: number, warming: boolean) => {
        const pose = warming ? warmStep(side, rank, t) : entranceStep(side, rank, t);
        group.visible = pose.z > -10;
        if (!group.visible) return n;
        group.position.set(pose.x, 0, pose.z);
        group.rotation.y = pose.yaw;
        look.setDistant(pose.z < -1.5 || rank > 5);
        if (head) head.rotateY(-turn);
        walking.setEffectiveWeight(running ? 1 - pose.jog : 1);
        walking.time = pose.cycle * walk.duration;
        if (running && jog) {
          running.setEffectiveWeight(pose.jog);
          running.time = ((pose.cycle + 0.03) % 1) * jog.duration;
        }
        mixer.update(0);
        turn = pose.glance;
        if (head) head.rotateY(turn);
        look.updateExpression(t, 1.5, 0, 10, turn, 0, undefined, 0);
        shadows.put(n++, pose.x, pose.z, 1.14, 0.8);
        for (const joint of feet)
          if (joint) {
            joint.getWorldPosition(foot);
            const size = Math.max(0.1, 0.51 - foot.y);
            shadows.put(n++, foot.x, foot.z + 0.05, size, size * 1.5, pose.yaw);
          }
        return n;
      };
    });
  });
  return (seconds: number, warming = false) => {
    if (renderer.getContext().isContextLost()) throw new Error("WebGL");
    const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
    const w = Math.min(
      low ? 900 : 1440,
      Math.round(canvas.clientWidth * Math.min(1.5, window.devicePixelRatio || 1)),
    );
    const h = Math.min(900, Math.round(w / aspect));
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) renderer.setSize(w, h, false);
    const t = Math.min(seconds, warming ? WARMUP_SECONDS : EXIT_SECONDS);
    cones.visible = warming;
    const side = t < WARMUP_SECONDS / 2 ? "home" : "away";
    const lead = warming ? warmStep(side, 0, t) : entranceStep("home", 0, t);
    const widen = Math.max(1, 1.58 / aspect);
    camera.aspect = aspect;
    if (warming) {
      const center = side === "home" ? -10 : 10;
      const angle = side === "home" ? 1 : -1;
      camera.fov = 40;
      camera.position.set(center + angle * 6.4 * widen, 2.18, lead.z + 6.6 * widen);
      camera.lookAt(center, 1.04, lead.z - 2.4);
    } else if (t < 3.8) {
      camera.fov = 36;
      camera.position.set(-0.85 + 0.38 * t, 1.22 + 0.06 * t, lead.z + (3.78 + 0.2 * t) * widen);
      camera.lookAt(0, 1.03 + 0.033 * t, lead.z - 0.45);
    } else {
      const u = (t - 3.8) / (EXIT_SECONDS - 3.8);
      const lift = THREE.MathUtils.smoothstep(u, 0.45, 1);
      camera.fov = 37 + 6 * lift;
      camera.position.set(
        (6.2 + u * 5.8) * widen,
        1.34 + u * u * 2.3 + 2.4 * lift,
        lead.z + 4.5 + 1.7 * u,
      );
      camera.lookAt(0, 1.08 - 0.62 * u, lead.z - 2.4 - u);
    }
    camera.updateProjectionMatrix();
    // Takımlar çıkarken bütün stat ayakta.
    const roar = warming ? 0.14 : 0.6 + 0.18 * Math.sin(t * 2);
    stands.update({
      time: t,
      cheer: [roar, roar],
      sad: [0, 0],
      tense: [0, 0],
      ball: [0, lead.z],
    });
    shadows.mesh.count = actors.reduce((n, actor) => actor(t, n, warming), 0);
    shadows.mesh.instanceMatrix.needsUpdate = true;
    key.target.position.set(warming ? lead.x : 0, 0, lead.z - 2);
    key.position.copy(keyOffset).add(key.target.position);
    if (flashes) flashes.material.uniforms.uTime!.value = t;
    if (drops) drops.material.uniforms.uTime!.value = t;
    renderer.render(scene, camera);
  };
}

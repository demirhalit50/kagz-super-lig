import { renderPortrait } from "./portrait";
import { goalMesh, netImpact } from "./goal";
import { contactShadows, perimeter } from "./pitch-details";
import { BALL_R, createBall } from "./ball";
import type { Movement } from "./spacing";
import { groundPlay, type planDuels } from "./duels";
import type { PositionFrame, Side, MatchLineups, ConditionSample } from "@kagz/shared";
import * as THREE from "three";
import type { GoalAssets } from "./assets";
import { shotPosition, toWorld, type ClipAction } from "./clip";
import { capsuleRig, keeperKits, type Kit, modelRig, type PlayerRig } from "./players";
import { buildStands, cheerAmount } from "./stands";

/**
 * 3D gol sahnesi (Three.js). Yalnızca 3D tekrar açılınca yüklenir. Stadyum panorama (HDRI'nin
 * ton eşlenmiş hâli), çim dokulu saha, forma renginde iskeletli oyuncular (model yüklenemezse
 * kapsül); golü atan oyuncunun altında sarı halka. Kodla çizilen tribün ve seyirci (`stands.ts`),
 * golde seyirci zıplar. Kamera hazır açılardan biriyle topu izler.
 */

export const CAMERA_MODES = ["broadcast", "behindGoal", "shooter", "close"] as const;
export type CameraMode = (typeof CAMERA_MODES)[number];

export interface SceneOptions {
  continuous?: boolean;
  lowPower?: boolean;
  home: Kit;
  away: Kit;
  /** Hücum edilen kalenin x'i (motor birimi). */
  goalX: number;
  scorer: { side: Side; slot: number } | null;
  /** Tekrardaki oyuncu hareketleri (vuruş, kafa, uçuş…). */
  actions: ClipAction[];
  /** İlk karedeki oyuncu kimlikleri ve forma numaraları. */
  lineup?: MatchLineups;
  /** Seyircinin zıpladığı an (golün maç saati); kavga tekrarında yok. */
  cheerT?: number | null;
}

export interface RenderState {
  frame: PositionFrame;
  /** Maç saati (sn): animasyonlar buna bağlı. */
  t: number;
  ballHeight: number;
  contacts?: ReturnType<typeof planDuels>;
  movement?: Movement;
  swapped?: boolean;
  mode: CameraMode | "wide";
  live?: {
    carrier: { side: Side; slot: number } | null;
    lineups: MatchLineups | null;
    sentOff: ReadonlySet<string>;
    condition?: ConditionSample | null;
    cheerT: number | null;
  };
  /** Kamera ve oyuncular yumuşatmadan yerine geçer (ilk kare, baştan oynatma). */
  snap?: boolean;
  cameraCut?: boolean;
}

export interface GoalScene {
  render(state: RenderState): void;
  portrait?(side: Side, slot: number): string | undefined;
  pick(x: number, y: number): { side: Side; slot: number } | null;
  resize(width: number, height: number): void;
  dispose(): void;
}

const PITCH_L = 105;
const PITCH_W = 68;
/** Kale arkası kamerası: kale çizgisinin kaç metre gerisinde ve kaç metre yüksekte. */
const BEHIND_GOAL_DISTANCE = 22;
const BEHIND_GOAL_HEIGHT = 9;
/** Kameranın dikey görüş açısı (derece) ve kadrajın tasarlandığı en-boy oranı. */
const BASE_FOV = 40;
const BASE_ASPECT = 16 / 9;
/** Çok geniş tuvalde de açı bundan dar olmaz: top çevresinden fazlası kadraj dışında kalmasın. */
const MIN_BROADCAST_FOV = 20;

/**
 * Yayın kamerasının dikey görüş açısı. Kadraj 16:9 için tasarlandı; tuval daha genişse (telefonda
 * yatay sahne 3:1'i geçer) yatay görüş 16:9'daki kadar kalır, dikey açı daralır. Böylece geniş
 * ve alçak tuvalde sahanın tamamı yerine topun çevresi görünür ve oyuncular büyür: 774×236
 * tuvalde oyuncu boyu ~20 px'ten ~36 px'e çıkar (arayüz incelemesi, madde 22).
 */
export function broadcastFov(aspect: number): number {
  if (!(aspect > BASE_ASPECT)) return BASE_FOV;
  const halfWidth = Math.tan((BASE_FOV / 2) * (Math.PI / 180)) * BASE_ASPECT;
  const fov = 2 * Math.atan(halfWidth / aspect) * (180 / Math.PI);
  return Math.max(MIN_BROADCAST_FOV, fov);
}

/** Zemin (çim) genişliği; ötesinde panoramanın tribünleri görünür. */
const GROUND = 400;
/** Çim dokusunun bir karesi kaç metre. */
const GRASS_TILE = 3.2;

/** Saha çizgileri ve biçilmiş çim şeritleri: çimin üstüne yarı saydam katman. */
function linesTexture(): THREE.CanvasTexture {
  const scale = 18;
  const c = document.createElement("canvas");
  c.width = PITCH_L * scale;
  c.height = PITCH_W * scale;
  const g = c.getContext("2d")!;
  // Büyük ölçekli renk farkları, küçük çim dokusunun tekrarını kırar.
  // Saha başına bir kez, aynı çizgi katmanında üretilir.
  const band = c.width / 18;
  for (let i = 0; i < 18; i++) {
    const x = i * band;
    g.fillStyle = i % 2 ? "rgba(168,211,108,0.105)" : "rgba(4,49,36,0.13)";
    g.fillRect(x, 0, band, c.height);
    g.fillStyle = "rgba(18,55,36,0.075)";
    g.fillRect(x, 0, 2, c.height);
  }
  let seed = 321;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 2700; i++) {
    const x = rand() * c.width,
      y = rand() * c.height;
    g.fillStyle = i % 2 ? "rgba(150,178,89,0.035)" : "rgba(13,53,44,0.042)";
    g.fillRect(x, y, 2 + rand() * 6, 12 + rand() * 86);
  }
  // Kaleci adımlarının ve penaltı noktasının çevresinde seyrelmiş çim.
  for (const dir of [-1, 1]) {
    for (let i = 0; i < 1150; i++) {
      const penalty = i < 110;
      const dx = penalty ? 11 + (rand() - rand()) * 0.65 : 0.75 + rand() * rand() * 2.9;
      const x = (dir === 1 ? dx : PITCH_L - dx) * scale;
      const y = c.height / 2 + (rand() - rand()) * (penalty ? 0.55 : 4.8) * scale;
      g.fillStyle = i % 3 ? "rgba(179,149,80,0.23)" : "rgba(69,54,22,0.25)";
      g.fillRect(x, y, 1 + rand() * 4, 1 + rand() * 2);
    }
  }
  g.fillStyle = "white";
  g.beginPath();
  g.arc(c.width / 2, c.height / 2, 0.16 * scale, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = "rgba(255,255,255,0.9)";
  g.lineWidth = 0.12 * scale;
  const m = (v: number) => v * scale;
  g.strokeRect(m(0.1), m(0.1), m(PITCH_L - 0.2), m(PITCH_W - 0.2));
  g.beginPath();
  g.moveTo(m(PITCH_L / 2), 0);
  g.lineTo(m(PITCH_L / 2), c.height);
  g.stroke();
  g.beginPath();
  g.arc(m(PITCH_L / 2), m(PITCH_W / 2), m(9.15), 0, Math.PI * 2);
  g.stroke();
  for (const left of [true, false]) {
    const x = (d: number) => m(left ? d : PITCH_L - d);
    g.strokeRect(Math.min(x(0), x(16.5)), m(PITCH_W / 2 - 20.16), m(16.5), m(40.32));
    g.strokeRect(Math.min(x(0), x(5.5)), m(PITCH_W / 2 - 9.16), m(5.5), m(18.32));
    const angle = Math.acos(5.5 / 9.15);
    const center = left ? 0 : Math.PI;
    g.beginPath();
    g.arc(x(11), m(PITCH_W / 2), m(9.15), center - angle, center + angle);
    g.stroke();
    for (const y of [0, PITCH_W]) {
      g.beginPath();
      g.arc(x(0), m(y), m(1), 0, Math.PI * 2);
      g.stroke();
    }
    g.beginPath();
    g.arc(x(11), m(PITCH_W / 2), m(0.25), 0, Math.PI * 2);
    g.fillStyle = "white";
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createGoalScene(
  canvas: HTMLCanvasElement,
  opts: SceneOptions,
  assets: GoalAssets = { player: null, stadium: null, grass: null },
): GoalScene {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !opts.lowPower });
  renderer.setPixelRatio(
    Math.min(window.devicePixelRatio || 1, opts.lowPower ? 1 : opts.continuous ? 1.35 : 2),
  );
  renderer.shadowMap.enabled = !opts.lowPower;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;

  const scene = new THREE.Scene();
  let envMap: THREE.Texture | null = null;
  // Tam maçta 4K panoramadan pahalı bir küp yansıma haritası üretme.
  // Arka planı kamerayı izleyen tek bir küreye kapla.
  let sky: THREE.Mesh | undefined;
  if (assets.stadium && opts.continuous) {
    assets.stadium.colorSpace = THREE.SRGBColorSpace;
    const dome = new THREE.SphereGeometry(400, 48, 24);
    dome.scale(-1, 1, 1);
    sky = new THREE.Mesh(
      dome,
      new THREE.MeshBasicMaterial({ map: assets.stadium, depthWrite: false, toneMapped: false }),
    );
    sky.renderOrder = -1;
    scene.add(sky);
  } else if (assets.stadium) {
    // Panorama hem arka plan hem ışık (yansıma) kaynağı.
    const pano = assets.stadium;
    pano.mapping = THREE.EquirectangularReflectionMapping;
    pano.colorSpace = THREE.SRGBColorSpace;
    scene.background = pano;
    const pmrem = new THREE.PMREMGenerator(renderer);
    envMap = pmrem.fromEquirectangular(pano).texture;
    pmrem.dispose();
    scene.environment = envMap;
    scene.environmentIntensity = 0.6;
  } else {
    scene.background = new THREE.Color(0x0b1220);
    scene.fog = new THREE.Fog(0x0b1220, 90, 180);
  }
  scene.add(new THREE.HemisphereLight(0xe0edff, 0xb3ae94, envMap ? 0.86 : 1.52));
  const rim = new THREE.DirectionalLight(0xd7edff, 0.95);
  rim.position.set(22, 16, -38);
  scene.add(rim);
  const sun = new THREE.DirectionalLight(0xfff2dd, 2.1);
  sun.shadow.normalBias = 0.025;
  sun.shadow.bias = -0.00022;
  const sunOffset = new THREE.Vector3(-38, 56, 26);
  sun.position.copy(sunOffset);
  sun.castShadow = !opts.lowPower;
  sun.shadow.mapSize.setScalar(opts.continuous ? 1024 : 2048);
  scene.add(sun, sun.target);
  function followLight(bx: number, bz: number, mode: RenderState["mode"]) {
    if (opts.lowPower) return;
    const close = mode === "close" || mode === "shooter";
    const wide = mode === "wide";
    const r = wide ? 65 : close ? 17 : 42;
    const view = sun.shadow.camera;
    if (view.right !== r) {
      Object.assign(view, { left: -r, right: r, top: r, bottom: -r, far: 160 });
      view.updateProjectionMatrix();
    }
    sun.target.position.set(wide ? 0 : bx, 0, wide ? 0 : bz);
    sun.position.copy(sunOffset).add(sun.target.position);
  }

  const grass = assets.grass;
  if (grass) {
    grass.wrapS = grass.wrapT = THREE.RepeatWrapping;
    grass.repeat.set(GROUND / GRASS_TILE, GROUND / GRASS_TILE);
    grass.colorSpace = THREE.SRGBColorSpace;
    grass.anisotropy = opts.lowPower ? 2 : 8;
  }
  const ground = new THREE.Mesh(
    // Saha çevresi geniş: kale arkası kamerasının önü boş kalmasın.
    new THREE.PlaneGeometry(GROUND, GROUND),
    new THREE.MeshStandardMaterial(
      grass ? { map: grass, color: 0x79bdac, roughness: 0.98 } : { color: 0x256a2f },
    ),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.02;
  ground.receiveShadow = true;
  scene.add(ground);
  const lines = new THREE.Mesh(
    new THREE.PlaneGeometry(PITCH_L, PITCH_W),
    new THREE.MeshStandardMaterial({
      map: linesTexture(),
      transparent: true,
      depthWrite: false,
      roughness: 0.95,
    }),
  );
  lines.rotation.x = -Math.PI / 2;
  lines.receiveShadow = true;
  scene.add(lines);
  const shadows = contactShadows();
  const leftGoal = goalMesh(-PITCH_L / 2),
    rightGoal = goalMesh(PITCH_L / 2);
  scene.add(shadows.mesh, perimeter(), leftGoal, rightGoal);
  const stands = buildStands(opts.home, opts.away, assets.crowd ?? [], opts.lowPower);
  scene.add(stands.group);

  const keepers = keeperKits(opts.home, opts.away);
  const makeTeam = (side: Side): PlayerRig[] =>
    Array.from({ length: 11 }, (_, slot) => {
      const kit = slot === 0 ? keepers[side] : opts[side];
      return assets.player
        ? modelRig(scene, assets.player, {
            side,
            slot,
            kit,
            actions: opts.actions,
            shirtNumber: opts.lineup?.[side][slot]?.shirtNumber ?? undefined,
            playerId: opts.lineup?.[side][slot]?.playerId,
            position: opts.lineup?.[side][slot]?.position,
          })
        : capsuleRig(scene, kit);
    });
  const teams = { home: makeTeam("home"), away: makeTeam("away") };

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.56, 0.605, 56),
    new THREE.MeshBasicMaterial({
      color: 0xfde06e,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.03;
  ring.visible = opts.scorer !== null;
  scene.add(ring);

  const ball = createBall();
  const contactPoint = new THREE.Vector3();
  if (opts.continuous) ball.mesh.scale.setScalar(1.4);
  scene.add(ball.mesh);

  const frustum = new THREE.Frustum();
  const projection = new THREE.Matrix4();
  const bounds = new THREE.Sphere(new THREE.Vector3(), 3.5);
  const camera = new THREE.PerspectiveCamera(BASE_FOV, BASE_ASPECT, 0.1, 1000);
  const camPos = new THREE.Vector3(0, 30, 60);
  const camLook = new THREE.Vector3();
  const [goalWorldX] = toWorld(opts.goalX, 0);
  const dir = goalWorldX > 0 ? 1 : -1;

  const target = { pos: new THREE.Vector3(), look: new THREE.Vector3() };
  function cameraTarget(mode: RenderState["mode"], bx: number, bz: number, sx: number, sz: number) {
    if (opts.continuous) {
      // Saha kenarında da top ile kamera arasındaki uzaklık değişmez.
      const wide = mode === "wide";
      const close = mode === "close";
      const attack = THREE.MathUtils.smoothstep(Math.abs(bx), 25, 51);
      const x = bx * (wide ? 0.65 : close ? 1 : 0.91);
      const z = bz * (wide ? 0.42 : 1);
      target.pos.set(
        wide ? x : close ? bx * 0.934 : x - Math.sign(bx) * attack * 15,
        wide ? 65 : close ? 2.55 : 18 - attack * 4,
        z + (wide ? 38 : close ? 7.25 : 34 - attack * 8),
      );
      target.look.set(x, close ? 0.95 : 0.5, z);
    } else if (mode === "behindGoal") {
      // Kalenin arkasından, yüksekten: bakış kaleyle top arasında ortalanır, top köşedeyken de
      // kale kadrajda kalır (iki yöne bakışın ortası; aralarındaki açı görüş açısından küçük).
      const cx = goalWorldX + dir * BEHIND_GOAL_DISTANCE;
      const cz = bz * 0.15;
      target.pos.set(cx, BEHIND_GOAL_HEIGHT, cz);
      const toGoal = new THREE.Vector2(goalWorldX - cx, -cz).normalize();
      const toBall = new THREE.Vector2(bx - cx, bz - cz).normalize();
      const mid = toGoal.add(toBall).normalize();
      target.look.set(cx + mid.x * 20, 1, cz + mid.y * 20);
    } else if (mode === "shooter") {
      // Golü atanın arkası: oyuncudan kaleye doğru bakan omuz üstü açı.
      const to = new THREE.Vector3(goalWorldX - sx, 0, -sz).normalize();
      target.pos.set(sx - to.x * 9, 4, sz - to.z * 9);
      target.look.set(goalWorldX, 1.2, 0);
    } else if (mode === "close") {
      // Yakın (kavga): topun olduğu yere yandan, göz hizasının biraz üstünden.
      target.pos.set(bx + 4, 3.2, bz + 8.5);
      target.look.set(bx, 1, bz);
    } else {
      target.pos.set(bx * 0.95, 12, bz * 0.4 + 28);
      target.look.set(bx, 0.5, bz);
    }
  }

  let lastT: number | null = null;
  return {
    portrait(side, slot) {
      const rig = teams[side][slot];
      if (!rig || !assets.player) return;
      try {
        rig.setDistant?.(false);
        return renderPortrait(renderer, rig.group);
      } catch {
        // Portre desteklenmiyorsa kart yine de açılabilsin.
        return undefined;
      }
    },
    pick(x, y) {
      const point = new THREE.Vector3();
      let best = 24;
      let picked = null;
      for (const side of ["home", "away"] as const)
        teams[side].forEach(({ group }, slot) => {
          if (!group.visible) return;
          point.copy(group.position);
          point.y += 0.9;
          point.project(camera);
          if (Math.abs(point.z) > 1) return;
          const distance = Math.hypot(
            ((point.x + 1) * canvas.clientWidth) / 2 - x,
            ((1 - point.y) * canvas.clientHeight) / 2 - y,
          );
          if (distance < best) {
            best = distance;
            picked = { side, slot };
          }
        });
      return picked;
    },
    render({
      frame: record,
      t,
      ballHeight,
      mode,
      live,
      contacts = [],
      movement,
      swapped,
      snap = false,
      cameraCut = false,
    }) {
      const { frame, cues } = groundPlay(record, contacts, t, ballHeight, swapped, movement);
      const dt = lastT === null || snap ? 0 : t - lastT;
      // Geri sarıldıysa (baştan oynatma) oyuncular da atlar.
      const jump = snap || lastT === null || dt < 0;
      lastT = t;
      stands.update(t, cheerAmount(t, live?.cheerT ?? opts.cheerT ?? null));
      const [bx, bz] = shotPosition(opts.actions, t, ...toWorld(...frame.ball), swapped);
      if (opts.continuous)
        ball.mesh.scale.setScalar(mode === "close" ? 1 : mode === "wide" ? 1.55 : 1.36);
      const hit = netImpact(opts.actions, t, swapped);
      leftGoal.updateNet(hit);
      rightGoal.updateNet(hit);
      const rebound = hit ? 1 - THREE.MathUtils.smoothstep(hit.age, 0.08, 0.65) : 0;
      ball.move(
        hit ? THREE.MathUtils.lerp(bx, hit.side * (PITCH_L / 2 + hit.depth), rebound) : bx,
        hit ? THREE.MathUtils.lerp(bz, hit.z, rebound) : bz,
        ballHeight,
        jump,
      );
      let nearest = Infinity;
      let shadowCount = 0;
      let weight = 0;
      for (const side of ["home", "away"] as const) {
        const coords = frame[side];
        teams[side].forEach((rig, i) => {
          if (live) {
            const player = live.lineups?.[side][i];
            rig.group.visible = !player || !live.sentOff.has(player.playerId);
            if (!rig.group.visible) return;
            if (player) rig.setIdentity?.(player.playerId, player.position);
            rig.setNumber?.(player?.shirtNumber ?? undefined);
          }
          const [x, z] = toWorld(coords[i * 2]!, coords[i * 2 + 1]!);
          if (mode === "close" && live) nearest = Math.min(nearest, (x - bx) ** 2 + (z - bz) ** 2);
          shadows.put(shadowCount++, x, z, 1.33, 0.94);
          rig.update(
            x,
            z,
            t,
            jump ? 0 : dt,
            ball.mesh.position,
            jump,
            cues[side][i],
            live?.condition?.[side][i],
          );
          const c = rig.contact;
          if (c && c.weight > 0) {
            // Görsel düzeltme yalnızca yakın temasta. Diğer oyuncuların baktığı top ve kayıt değişmez.
            const distance = c.point.distanceTo(ball.mesh.position);
            const w = c.weight * (1 - THREE.MathUtils.smoothstep(distance, 0.75, 1.25));
            if (w > weight) {
              weight = w;
              contactPoint.copy(c.point);
            }
          }
        });
      }
      if (weight > 0) {
        ball.mesh.position.lerp(contactPoint, weight);
        ball.mesh.position.y = Math.max(ball.mesh.position.y, BALL_R * ball.mesh.scale.x);
      }
      const shadow = 0.48 + Math.min(0.45, ballHeight * 0.15);
      shadows.put(shadowCount++, ball.mesh.position.x, ball.mesh.position.z, shadow, shadow);
      shadows.mesh.count = shadowCount;
      shadows.mesh.instanceMatrix.needsUpdate = true;
      let sx = bx;
      let sz = bz;
      const focus = live ? live.carrier : opts.scorer;
      ring.visible = false;
      if (focus) {
        const s = teams[focus.side][focus.slot];
        if (s?.group.visible) {
          ring.visible = true;
          ring.position.x = sx = s.group.position.x;
          ring.position.z = sz = s.group.position.z;
        }
      }
      cameraTarget(mode, bx, bz, sx, sz);
      followLight(bx, bz, mode);
      if (live && mode === "close") {
        const rise = Math.max(0, ball.mesh.position.y - 1.65);
        // Pas boşluğa çıktığında topu tek başına izlemek yerine alıcıyı da kadraja al.
        const pull = THREE.MathUtils.smoothstep(Math.sqrt(nearest), 1.6, 9);
        target.look.y += 0.8 * rise;
        target.pos.y += rise + pull * 4.6;
        target.pos.z += 0.75 * rise + pull * 7.5;
      }
      // Yakın çekimde hızlı şut kadrajdan çıkmadan kamerayı topa yetiştir.
      const tracking =
        live &&
        mode === "close" &&
        opts.actions.some((a) => a.flight && t >= a.flight.release && t <= a.flight.end + 0.15);
      const k =
        jump || cameraCut
          ? 1
          : live
            ? 1 - Math.exp(-dt * (tracking ? 14 : mode === "close" ? 7 : 5))
            : 0.08;
      camPos.lerp(target.pos, k);
      camLook.lerp(target.look, k);
      // Öbür açılar oyuncuya zaten yakın; daraltılırsa ayakları kadraj dışında kalır.
      const fov = mode === "broadcast" ? broadcastFov(camera.aspect) : BASE_FOV;
      if (Math.abs(camera.fov - fov) > 0.01) {
        camera.fov += (fov - camera.fov) * k;
        camera.updateProjectionMatrix();
      }
      camera.position.copy(camPos);
      camera.lookAt(camLook);
      sky?.position.copy(camera.position);
      if (live) {
        // Animasyon saati ilerler. Kamera dışında kalan iskeletleri GPU'ya göndermeyiz.
        camera.updateMatrixWorld();
        frustum.setFromProjectionMatrix(
          projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
        );
        for (const side of ["home", "away"] as const) {
          for (const { group, setDistant } of teams[side]) {
            if (!group.visible) continue;
            bounds.center.copy(group.position);
            bounds.center.y += 1;
            group.visible = frustum.intersectsSphere(bounds);
            if (group.visible)
              setDistant?.(camera.position.distanceToSquared(bounds.center) > 18 * 18);
          }
        }
      }
      renderer.render(scene, camera);
    },
    resize(width, height) {
      renderer.setSize(width, height, false);
      camera.aspect = width / Math.max(1, height);
      camera.updateProjectionMatrix();
    },
    dispose() {
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) {
          if (o instanceof THREE.InstancedMesh) o.dispose();
          if (o instanceof THREE.SkinnedMesh) o.skeleton.dispose();
          o.geometry.dispose();
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            (m as THREE.MeshStandardMaterial).map?.dispose();
            m.dispose();
          }
        }
      });
      sun.shadow.dispose();
      envMap?.dispose();
      assets.stadium?.dispose();
      renderer.dispose();
    },
  };
}

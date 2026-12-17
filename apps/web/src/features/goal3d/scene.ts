import type { PositionFrame, Side } from "@kagz/shared";
import * as THREE from "three";
import type { GoalAssets } from "./assets";
import { toWorld, type ClipAction } from "./clip";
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
  home: Kit;
  away: Kit;
  /** Hücum edilen kalenin x'i (motor birimi). */
  goalX: number;
  scorer: { side: Side; slot: number } | null;
  /** Tekrardaki oyuncu hareketleri (vuruş, kafa, uçuş…). */
  actions: ClipAction[];
  /** Yuva sırasında sırt numaraları (tekrarın başındaki kadro); yoksa numara çizilmez. */
  numbers?: Record<Side, (number | undefined)[]>;
  /** Seyircinin zıpladığı an (golün maç saati); kavga tekrarında yok. */
  cheerT?: number | null;
}

export interface RenderState {
  frame: PositionFrame;
  /** Maç saati (sn): animasyonlar buna bağlı. */
  t: number;
  ballHeight: number;
  mode: CameraMode;
  /** Kamera ve oyuncular yumuşatmadan yerine geçer (ilk kare, baştan oynatma). */
  snap?: boolean;
}

export interface GoalScene {
  render(state: RenderState): void;
  resize(width: number, height: number): void;
  dispose(): void;
}

const PITCH_L = 105;
const PITCH_W = 68;
const GOAL_W = 7.32;
const GOAL_H = 2.44;
/** Top yarıçapı (m): gerçek top ~0,11; uzak kamerada da seçilsin diye biraz büyük. */
const BALL_R = 0.12;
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
const GRASS_TILE = 4;

/** Saha çizgileri ve biçilmiş çim şeritleri: çimin üstüne yarı saydam katman. */
function linesTexture(): THREE.CanvasTexture {
  const scale = 10;
  const c = document.createElement("canvas");
  c.width = PITCH_L * scale;
  c.height = PITCH_W * scale;
  const g = c.getContext("2d")!;
  for (let i = 0; i < 14; i++) {
    g.fillStyle = i % 2 ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.08)";
    g.fillRect((i * c.width) / 14, 0, c.width / 14 + 1, c.height);
  }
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

function goalMesh(x: number): THREE.Group {
  const group = new THREE.Group();
  const post = new THREE.MeshStandardMaterial({ color: 0xffffff });
  const r = 0.06;
  const upright = new THREE.CylinderGeometry(r, r, GOAL_H, 12);
  for (const z of [-GOAL_W / 2, GOAL_W / 2]) {
    const m = new THREE.Mesh(upright, post);
    m.position.set(0, GOAL_H / 2, z);
    group.add(m);
  }
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(r, r, GOAL_W, 12), post);
  bar.rotation.x = Math.PI / 2;
  bar.position.set(0, GOAL_H, 0);
  group.add(bar);
  // File: kalenin arkasında yarı saydam kutu.
  const depth = 2;
  const net = new THREE.Mesh(
    new THREE.BoxGeometry(depth, GOAL_H, GOAL_W),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.18,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const dir = x > 0 ? 1 : -1;
  net.position.set((dir * depth) / 2, GOAL_H / 2, 0);
  group.add(net);
  group.position.set(x, 0, 0);
  return group;
}

export function createGoalScene(
  canvas: HTMLCanvasElement,
  opts: SceneOptions,
  assets: GoalAssets = { player: null, stadium: null, grass: null },
): GoalScene {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;

  const scene = new THREE.Scene();
  let envMap: THREE.Texture | null = null;
  if (assets.stadium) {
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
  scene.add(new THREE.HemisphereLight(0xffffff, 0x335533, assets.stadium ? 0.8 : 1.4));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(-30, 60, 25);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 40, bottom: -40 });
  scene.add(sun);

  const grass = assets.grass;
  if (grass) {
    grass.wrapS = grass.wrapT = THREE.RepeatWrapping;
    grass.repeat.set(GROUND / GRASS_TILE, GROUND / GRASS_TILE);
    grass.colorSpace = THREE.SRGBColorSpace;
    grass.anisotropy = 8;
  }
  const ground = new THREE.Mesh(
    // Saha çevresi geniş: kale arkası kamerasının önü boş kalmasın.
    new THREE.PlaneGeometry(GROUND, GROUND),
    new THREE.MeshStandardMaterial(
      grass ? { map: grass, color: 0xb8d0a0, roughness: 0.95 } : { color: 0x256a2f },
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
  scene.add(goalMesh(-PITCH_L / 2), goalMesh(PITCH_L / 2));
  const stands = buildStands(opts.home, opts.away, assets.crowd ?? []);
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
            shirtNumber: opts.numbers?.[side][slot],
          })
        : capsuleRig(scene, kit);
    });
  const teams = { home: makeTeam("home"), away: makeTeam("away") };

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.55, 0.75, 32),
    new THREE.MeshBasicMaterial({ color: 0xfacc15, side: THREE.DoubleSide }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.03;
  ring.visible = opts.scorer !== null;
  scene.add(ring);

  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(BALL_R, 20, 16),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }),
  );
  ball.castShadow = true;
  scene.add(ball);

  const camera = new THREE.PerspectiveCamera(BASE_FOV, BASE_ASPECT, 0.1, 1000);
  const camPos = new THREE.Vector3(0, 30, 60);
  const camLook = new THREE.Vector3();
  const [goalWorldX] = toWorld(opts.goalX, 0);
  const dir = goalWorldX > 0 ? 1 : -1;

  const target = { pos: new THREE.Vector3(), look: new THREE.Vector3() };
  function cameraTarget(mode: CameraMode, bx: number, bz: number, sx: number, sz: number) {
    if (mode === "behindGoal") {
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
    render({ frame, t, ballHeight, mode, snap = false }) {
      const dt = lastT === null || snap ? 0 : t - lastT;
      // Geri sarıldıysa (baştan oynatma) oyuncular da atlar.
      const jump = snap || lastT === null || dt < 0;
      lastT = t;
      stands.update(t, cheerAmount(t, opts.cheerT ?? null));
      const [bx, bz] = toWorld(frame.ball[0], frame.ball[1]);
      ball.position.set(bx, BALL_R + ballHeight, bz);
      for (const side of ["home", "away"] as const) {
        const coords = frame[side];
        teams[side].forEach((rig, i) => {
          const [x, z] = toWorld(coords[i * 2]!, coords[i * 2 + 1]!);
          rig.update(x, z, t, jump ? 0 : dt, ball.position, jump);
        });
      }
      let sx = bx;
      let sz = bz;
      if (opts.scorer) {
        const s = teams[opts.scorer.side][opts.scorer.slot];
        if (s) {
          ring.position.x = sx = s.group.position.x;
          ring.position.z = sz = s.group.position.z;
        }
      }
      cameraTarget(mode, bx, bz, sx, sz);
      const k = snap ? 1 : 0.08;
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
      renderer.render(scene, camera);
    },
    resize(width, height) {
      renderer.setSize(width, height, false);
      camera.aspect = width / Math.max(1, height);
      camera.updateProjectionMatrix();
    },
    dispose() {
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            (m as THREE.MeshStandardMaterial).map?.dispose();
            m.dispose();
          }
        }
      });
      envMap?.dispose();
      assets.stadium?.dispose();
      renderer.dispose();
    },
  };
}

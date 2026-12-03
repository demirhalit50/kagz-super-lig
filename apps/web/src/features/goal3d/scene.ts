import type { PositionFrame, Side } from "@kagz/shared";
import * as THREE from "three";
import { toWorld } from "./clip";

/**
 * 3D gol sahnesi (Three.js). Yalnızca 3D tekrar açılınca yüklenir. Oyuncular basit kapsül,
 * golü atan oyuncunun altında sarı halka var. Kamera hazır açılardan biriyle topu izler.
 */

export const CAMERA_MODES = ["broadcast", "behindGoal", "shooter"] as const;
export type CameraMode = (typeof CAMERA_MODES)[number];

export interface SceneOptions {
  homeColor: string;
  awayColor: string;
  /** Hücum edilen kalenin x'i (motor birimi). */
  goalX: number;
  scorer: { side: Side; slot: number } | null;
}

export interface GoalScene {
  render(frame: PositionFrame, ballHeight: number, mode: CameraMode, snap?: boolean): void;
  resize(width: number, height: number): void;
  dispose(): void;
}

const PITCH_L = 105;
const PITCH_W = 68;
const GOAL_W = 7.32;
const GOAL_H = 2.44;
const BALL_R = 0.22;
/** Kale arkası kamerası: kale çizgisinin kaç metre gerisinde ve kaç metre yüksekte. */
const BEHIND_GOAL_DISTANCE = 22;
const BEHIND_GOAL_HEIGHT = 9;

/** Çim ve saha çizgileri tek dokuda. */
function pitchTexture(): THREE.CanvasTexture {
  const scale = 10;
  const c = document.createElement("canvas");
  c.width = PITCH_L * scale;
  c.height = PITCH_W * scale;
  const g = c.getContext("2d")!;
  for (let i = 0; i < 14; i++) {
    g.fillStyle = i % 2 ? "#2f7d3a" : "#2a7034";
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

export function createGoalScene(canvas: HTMLCanvasElement, opts: SceneOptions): GoalScene {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b1220);
  scene.fog = new THREE.Fog(0x0b1220, 90, 180);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x335533, 1.4));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(-30, 60, 25);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 40, bottom: -40 });
  scene.add(sun);

  const pitch = new THREE.Mesh(
    // Saha çevresi geniş: kale arkası kamerasının önü boş (karanlık) kalmasın.
    new THREE.PlaneGeometry(PITCH_L + 2 * BEHIND_GOAL_DISTANCE + 30, PITCH_W + 60),
    new THREE.MeshStandardMaterial({ color: 0x256a2f }),
  );
  pitch.rotation.x = -Math.PI / 2;
  pitch.position.y = -0.02;
  scene.add(pitch);
  const lines = new THREE.Mesh(
    new THREE.PlaneGeometry(PITCH_L, PITCH_W),
    new THREE.MeshStandardMaterial({ map: pitchTexture() }),
  );
  lines.rotation.x = -Math.PI / 2;
  lines.receiveShadow = true;
  scene.add(lines);
  scene.add(goalMesh(-PITCH_L / 2), goalMesh(PITCH_L / 2));

  const body = new THREE.CapsuleGeometry(0.33, 1.1, 4, 10);
  const head = new THREE.SphereGeometry(0.2, 12, 10);
  const skin = new THREE.MeshStandardMaterial({ color: 0xe0b48f });
  const makeTeam = (color: string) => {
    const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(color) });
    return Array.from({ length: 11 }, () => {
      const g = new THREE.Group();
      const b = new THREE.Mesh(body, mat);
      b.position.y = 0.88;
      b.castShadow = true;
      const h = new THREE.Mesh(head, skin);
      h.position.y = 1.83;
      h.castShadow = true;
      g.add(b, h);
      scene.add(g);
      return g;
    });
  };
  const teams = { home: makeTeam(opts.homeColor), away: makeTeam(opts.awayColor) };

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

  const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 400);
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
    } else {
      target.pos.set(bx * 0.95, 12, bz * 0.4 + 28);
      target.look.set(bx, 0.5, bz);
    }
  }

  return {
    render(frame, height, mode, snap = false) {
      for (const side of ["home", "away"] as const) {
        const coords = frame[side];
        teams[side].forEach((g, i) => {
          const [x, z] = toWorld(coords[i * 2]!, coords[i * 2 + 1]!);
          // Oyuncu hareket yönüne döner.
          const dx = x - g.position.x;
          const dz = z - g.position.z;
          if (dx * dx + dz * dz > 1e-4) g.rotation.y = Math.atan2(dx, dz);
          g.position.set(x, 0, z);
        });
      }
      const [bx, bz] = toWorld(frame.ball[0], frame.ball[1]);
      ball.position.set(bx, BALL_R + height, bz);
      let sx = bx;
      let sz = bz;
      if (opts.scorer) {
        const s = teams[opts.scorer.side][opts.scorer.slot];
        if (s) {
          ring.position.x = sx = s.position.x;
          ring.position.z = sz = s.position.z;
        }
      }
      cameraTarget(mode, bx, bz, sx, sz);
      const k = snap ? 1 : 0.08;
      camPos.lerp(target.pos, k);
      camLook.lerp(target.look, k);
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
      renderer.dispose();
    },
  };
}

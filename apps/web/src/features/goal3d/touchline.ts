import type { PositionFrame, Side } from "@kagz/shared";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as THREE from "three";
import { armAim } from "./arm-aim";
import { assistantAt } from "./assistants";
import { toWorld } from "./clip";
import type { Track } from "./play-track";
import { modelRig, type Kit, type PlayerRig } from "./players";
import { refereeKit } from "./referee";
import { boardAt, extrasAt } from "./swaps";

/**
 * Çizgi kenarındakiler (yalnızca tam maçta): iki yan hakem, dördüncü hakem ve tabelası, oyuna
 * girmeyi bekleyen ya da çıkan oyuncular. Yerleri `assistants.ts` ve `swaps.ts`'den gelir.
 */

/** Aynı takımdan aynı anda en çok bu kadar oyuncu değişir (motorda en çok iki görüldü). */
const WAITING = 2;

export interface Touchline {
  groups: THREE.Group[];
  update(
    frames: readonly PositionFrame[],
    interval: number,
    track: Track,
    /** Topun kayıttaki (çevrilmemiş) yeri. */
    ball: readonly [number, number],
    t: number,
    dt: number,
    snap: boolean,
    swapped: boolean,
  ): void;
}

function flagMesh() {
  const group = new THREE.Group();
  const stick = new THREE.Mesh(
    new THREE.CylinderGeometry(0.012, 0.012, 0.62, 6),
    new THREE.MeshStandardMaterial({ color: 0xf1f1f1, roughness: 0.6 }),
  );
  stick.position.y = 0.26;
  // Gerçeğinden biraz büyük: yayın kamerasından seçilsin.
  const cloth = new THREE.Mesh(
    new THREE.PlaneGeometry(0.46, 0.36),
    new THREE.MeshStandardMaterial({
      color: 0xff7a1a,
      emissive: 0xff5a00,
      emissiveIntensity: 0.35,
      roughness: 0.8,
      side: THREE.DoubleSide,
    }),
  );
  cloth.position.set(0.23, 0.39, 0);
  group.add(stick, cloth);
  return group;
}

/** Tabela: solda çıkan (kırmızı), sağda giren (yeşil) numara. */
function boardMesh() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 144;
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const face = new THREE.MeshBasicMaterial({ map, toneMapped: false });
  const edge = new THREE.MeshStandardMaterial({ color: 0x14181d, roughness: 0.7 });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.52, 0.05), [
    edge,
    edge,
    edge,
    edge,
    face,
    face,
  ]);
  let shown = "";
  return {
    mesh,
    show(out: number | null, enter: number | null) {
      const key = `${out}/${enter}`;
      if (key === shown) return;
      shown = key;
      const g = canvas.getContext("2d");
      if (!g) return;
      g.fillStyle = "#0b0f14";
      g.fillRect(0, 0, 256, 144);
      g.font = "bold 104px system-ui, sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillStyle = "#ff4646";
      g.fillText(String(out ?? "–"), 66, 78, 112);
      g.fillStyle = "#3dff8b";
      g.fillText(String(enter ?? "–"), 190, 78, 112);
      map.needsUpdate = true;
    },
  };
}

export function touchline(
  scene: THREE.Scene,
  gltf: GLTF,
  kits: { home: Kit; away: Kit },
): Touchline {
  const kit = refereeKit(kits.home, kits.away);
  const person = (id: string, side: Side, wear: Kit) =>
    modelRig(scene, gltf, { side, slot: 10, kit: wear, actions: [], playerId: id });
  const lines = ([0, 1] as const).map((who) => {
    const rig = person(`assistant-${who}`, "home", kit);
    const flag = flagMesh();
    scene.add(flag);
    return { who, rig, flag, arm: armAim(rig.group) };
  });
  const fourth = {
    rig: person("fourth-official", "home", kit),
    arm: null as ReturnType<typeof armAim> | null,
  };
  fourth.arm = armAim(fourth.rig.group);
  const board = boardMesh();
  scene.add(board.mesh);
  const waiting: { side: Side; rig: PlayerRig; key: number }[] = (
    ["home", "away"] as const
  ).flatMap((side) =>
    Array.from({ length: WAITING }, (_, i) => ({
      side,
      rig: person(`${side}-waiting-${i}`, side, kits[side]),
      key: -1,
    })),
  );
  const look = new THREE.Vector3();
  const aim = new THREE.Vector3();
  const hand = new THREE.Vector3();
  const along = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  /** Görünmüyorken güncellenmeyen gövde, görününce eski yerinden koşarak gelmesin. */
  const seen = new Set<PlayerRig>();
  const place = (
    rig: PlayerRig,
    p: { x: number; y: number; lookX: number; lookY: number },
    m: number,
    t: number,
    dt: number,
    snap: boolean,
  ) => {
    const [x, z] = toWorld(p.x, p.y);
    const [lx, lz] = toWorld(p.lookX, p.lookY);
    const fresh = !seen.has(rig);
    seen.add(rig);
    rig.group.visible = true;
    rig.update(m * x, m * z, t, dt, look.set(m * lx, 0.1, m * lz), snap || fresh);
  };

  return {
    groups: [...lines, fourth, ...waiting].map((v) => v.rig.group),
    update(frames, interval, track, ball, t, dt, snap, swapped) {
      const m = swapped ? -1 : 1;
      for (const { who, rig, flag, arm } of lines) {
        arm.restore();
        const pose = assistantAt(frames, interval, track.flags, ball, t, who);
        place(rig, pose, m, t, dt, snap);
        const [ax, ay, h] = pose.aim;
        arm.point("r", aim.set(m * ax, h, m * ay).normalize(), pose.raise);
        if (arm.grip("r", hand, along)) {
          // Bayrak kolun devamıdır; inikken yere doğru sarkar.
          along.lerp(aim.set(0, -1, 0), 0.55 * (1 - pose.raise)).normalize();
          flag.position.copy(hand).addScaledVector(along, 0.04);
          flag.quaternion.setFromUnitVectors(up, along);
        }
      }

      fourth.arm!.restore();
      const official = boardAt(track.swaps, t);
      fourth.rig.group.visible = board.mesh.visible = !!official;
      if (official) {
        place(fourth.rig, official, m, t, dt, snap);
        board.show(official.out, official.in);
        const facing = fourth.rig.group.rotation.y;
        const fx = Math.sin(facing);
        const fz = Math.cos(facing);
        // İki eliyle başının üstüne kaldırır; inikken göğsünde tutar.
        for (const [side, s] of [
          ["l", 1],
          ["r", -1],
        ] as const) {
          aim
            .set(fx * 0.35 + fz * 0.22 * s, 0.2 + 0.85 * official.raise, fz * 0.35 - fx * 0.22 * s)
            .normalize();
          fourth.arm!.point(side, aim, 0.35 + 0.65 * official.raise);
        }
        const { x, z } = fourth.rig.group.position;
        board.mesh.position.set(
          x + fx * (0.42 - 0.14 * official.raise),
          1.12 + 1.12 * official.raise,
          z + fz * (0.42 - 0.14 * official.raise),
        );
        board.mesh.rotation.y = facing;
      } else seen.delete(fourth.rig);

      const extras = extrasAt(track.swaps, t);
      const free = new Set(waiting);
      const taken = new Map<number, (typeof waiting)[number]>();
      // Aynı oyuncu aynı gövdede kalır.
      for (const w of waiting)
        if (extras.some((e) => e.key === w.key && e.side === w.side)) {
          taken.set(w.key, w);
          free.delete(w);
        }
      for (const e of extras) {
        let w = taken.get(e.key);
        if (!w) {
          w = [...free].find((v) => v.side === e.side);
          if (!w) continue;
          free.delete(w);
          w.key = e.key;
          seen.delete(w.rig);
          w.rig.setIdentity?.(e.player.playerId, e.player.position);
          w.rig.setNumber?.(e.player.shirtNumber ?? undefined);
        }
        place(w.rig, e, m, t, dt, snap);
      }
      for (const w of free) {
        w.key = -1;
        w.rig.group.visible = false;
        seen.delete(w.rig);
      }
    },
  };
}

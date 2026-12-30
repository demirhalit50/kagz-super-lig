import { rushAt, rushPose } from "./bench-rush";
import type { MatchEvent, MatchLineups, PositionFrame, Side } from "@kagz/shared";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as THREE from "three";
import { eventCountAt } from "../match/replay";
import { armAim } from "./arm-aim";
import { assistantAt } from "./assistants";
import { coachAt, coachKit, warmupAt, warmups, type Person } from "./bench";
import { medicsAt } from "./care";
import { toWorld } from "./clip";
import type { Track } from "./play-track";
import { modelRig, type Kit, type PlayerRig } from "./players";
import { refereeKit } from "./referee-kit";
import { boardAt, extrasAt } from "./swaps";

/**
 * Çizgi kenarındakiler (yalnızca tam maçta): iki yan hakem, dördüncü hakem ve tabelası, oyuna
 * girmeyi bekleyen ya da çıkan oyuncular, ısınan yedekler, teknik direktörler ve sağlık ekibi.
 * Yerleri `assistants.ts`, `swaps.ts`, `bench.ts` ve `care.ts`'den gelir.
 */

/** Aynı takımdan aynı anda en çok bu kadar oyuncu değişir (motorda en çok iki görüldü). */
const WAITING = 2;
/** Yedekler bu andan sonra ısınır (sn). */
const WARMUP_FROM = 600;

export interface Touchline {
  groups: THREE.Group[];
  /** Yönetmenin gösterdiği teknik direktörler. */
  coaches: Record<Side, THREE.Group>;
  update(
    frames: readonly PositionFrame[],
    interval: number,
    track: Track,
    events: readonly MatchEvent[],
    /** Çizilen anın kayıt eksenindeki (çevrilmemiş) konumları. */
    frame: PositionFrame,
    t: number,
    dt: number,
    snap: boolean,
    swapped: boolean,
    /** Bu yer kadrajda mı: dışındakiler ne güncellenir ne çizilir. */
    inView: (x: number, z: number) => boolean,
    /** Yakın plan: ayrıntılı çizilir. */
    close: boolean,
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

/** İlk yardım çantası: omuz askısıyla taşınır, çalışırken yanda yerdedir. */
function bagMesh() {
  const group = new THREE.Group();
  const cloth = new THREE.MeshStandardMaterial({ color: 0xc62828, roughness: 0.75 });
  const pale = new THREE.MeshStandardMaterial({ color: 0xf4f6f7, roughness: 0.7 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x20262c, roughness: 0.8 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.26, 0.2), cloth);
  body.position.y = 0.13;
  const band = new THREE.Mesh(new THREE.BoxGeometry(0.43, 0.05, 0.21), pale);
  band.position.y = 0.15;
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.013, 6, 14, Math.PI), dark);
  handle.position.y = 0.26;
  group.add(body, band, handle);
  for (const o of group.children) o.castShadow = true;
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
  kits: { home: Kit; away: Kit; lineup?: MatchLineups },
  lowPower: boolean,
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
  const coaches = (["home", "away"] as const).map((side) => ({
    side,
    rig: person(`coach-${side}`, side, coachKit(kits[side], side)),
  }));
  // Sağlık ekibi parlak yeşil: iki takımdan ve hakemden ayrılır.
  const medicKit: Kit = {
    primary: "#c8f53c",
    secondary: "#1d2a33",
    wear: "track",
  };
  const medics = [0, 1].map((i) => person(`medic-${i}`, "home", medicKit));
  // Çantayı birinci görevli taşır.
  const bag = bagMesh();
  bag.visible = false;
  scene.add(bag);
  const carry = medics[0]!.group.getObjectByName("hand_r");
  const look = new THREE.Vector3();
  const aim = new THREE.Vector3();
  const hand = new THREE.Vector3();
  const along = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  /** Görünmüyorken güncellenmeyen gövde, görününce eski yerinden koşarak gelmesin. */
  const seen = new Set<PlayerRig>();
  let visible: (x: number, z: number) => boolean = () => true;
  let near: boolean | null = null;
  const all = [
    ...lines.map((l) => l.rig),
    fourth.rig,
    ...waiting.map((w) => w.rig),
    ...coaches.map((c) => c.rig),
    ...medics,
  ];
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
    return stand(rig, { x: m * x, z: m * z, lookX: m * lx, lookZ: m * lz }, t, dt, snap);
  };

  /** Dünya ekseninde duran kişi. */
  const stand = (rig: PlayerRig, p: Person, t: number, dt: number, snap: boolean) => {
    if (!visible(p.x, p.z)) {
      // Yönetmen yine yerini bilsin; görününce eski yerinden koşarak gelmesin.
      rig.group.position.set(p.x, 0, p.z);
      rig.group.visible = false;
      seen.delete(rig);
      return false;
    }
    const fresh = !seen.has(rig);
    seen.add(rig);
    rig.group.visible = true;
    look.set(p.lookX, 0.1, p.lookZ);
    const none = undefined;
    rig.update(
      p.x,
      p.z,
      t,
      dt,
      look,
      snap || fresh,
      none,
      none,
      none,
      none,
      none,
      none,
      none,
      p.gesture,
    );
    return true;
  };

  return {
    coaches: { home: coaches[0]!.rig.group, away: coaches[1]!.rig.group },
    groups: [
      ...[...lines, fourth, ...waiting, ...coaches].map((v) => v.rig.group),
      ...medics.map((rig) => rig.group),
    ],
    update(frames, interval, track, events, frame, t, dt, snap, swapped, inView, close) {
      visible = inView;
      if (near !== close) {
        near = close;
        for (const rig of all) rig.setDistant?.(!close);
      }
      const m = swapped ? -1 : 1;
      const { ball } = frame;
      const count = eventCountAt(events as MatchEvent[], t);
      const [bx, bz] = toWorld(ball[0], ball[1]);
      const rush = rushAt(events, count, t);
      for (const { side, rig } of coaches) {
        const normal = coachAt(events, count, side, t, m * bx, m * bz);
        stand(rig, rush?.side === side ? rushPose(rush, t, -1, normal) : normal, t, dt, snap);
      }

      const care = medicsAt(track.cares, t, (c) => [
        frame[c.side][2 * c.slot]!,
        frame[c.side][2 * c.slot + 1]!,
      ]);
      medics.forEach((rig, i) => {
        const p = care?.[i];
        rig.group.visible = !!p;
        if (!p) {
          seen.delete(rig);
          return;
        }
        const [x, z] = toWorld(p.x, p.y);
        const [lx, lz] = toWorld(p.lookX, p.lookY);
        stand(
          rig,
          {
            x: m * x,
            z: m * z,
            lookX: m * lx,
            lookZ: m * lz,
            ...(p.gesture ? { gesture: p.gesture } : {}),
          },
          t,
          dt,
          snap,
        );
        if (i === 0 && rig.group.visible && carry) {
          // Koşarken elinde sallanır, diz çökünce yanına, yere konur.
          const down = p.gesture?.weight ?? 0;
          const facing = rig.group.rotation.y;
          carry.getWorldPosition(hand);
          bag.position.set(
            hand.x + (rig.group.position.x + 0.62 * Math.cos(facing) - hand.x) * down,
            Math.max(0, hand.y - 0.36) * (1 - down),
            hand.z + (rig.group.position.z - 0.62 * Math.sin(facing) - hand.z) * down,
          );
          bag.rotation.y = facing + Math.PI / 2 - 1.2 * down;
        }
      });
      bag.visible = !!care && medics[0]!.group.visible;

      for (const { who, rig, flag, arm } of lines) {
        arm.restore();
        const pose = assistantAt(frames, interval, track.flags, ball, t, who, track.corners);
        flag.visible = place(rig, pose, m, t, dt, snap);
        if (!flag.visible) continue;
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
        board.mesh.visible = place(fourth.rig, official, m, t, dt, snap);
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
          w.rig.setWear?.(undefined);
        }
        place(w.rig, e, m, t, dt, snap);
      }
      // Boş gövdeler ısınan yedeklerdir; hafif sahnede çizilmezler.
      const used = new Set<string>();
      for (let i = 0; i < count; i++) {
        const e = events[i]!;
        if ((e.type === "substitution" || e.type === "redCard") && e.playerId) used.add(e.playerId);
      }
      for (const s of track.swaps) if (t > s.t - 14) used.add(s.after.playerId);
      const over = track.finale && t > track.finale.t;
      for (const side of ["home", "away"] as const) {
        const ready =
          (lowPower && rush?.side !== side) || over || t < WARMUP_FROM
            ? []
            : warmups(kits.lineup ?? null, used, side);
        [...free]
          .filter((w) => w.side === side)
          .forEach((w, i) => {
            const player = ready[i];
            const key = player ? -10 - ready.indexOf(player) : -1;
            if (!player) {
              w.key = -1;
              w.rig.group.visible = false;
              seen.delete(w.rig);
              return;
            }
            if (w.key !== key) seen.delete(w.rig);
            w.key = key;
            w.rig.setIdentity?.(player.playerId, player.position);
            w.rig.setNumber?.(player.shirtNumber ?? undefined);
            // Isınırken eşofman ve yelek; oyuna girerken forması.
            w.rig.setWear?.("bib");
            const normal = warmupAt(side, i, t);
            stand(
              w.rig,
              rush?.side === side ? rushPose(rush, t, i, normal, lowPower) : normal,
              t,
              dt,
              snap,
            );
          });
      }
    },
  };
}

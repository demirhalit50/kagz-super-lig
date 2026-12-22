import { PITCH_LENGTH, PITCH_WIDTH, type PositionFrame, type Side } from "@kagz/shared";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as THREE from "three";
import { toWorld } from "./clip";
import { modelRig, type Kit, type PlayerRig } from "./players";
import { FOUL_LEAD, type FoulScene } from "./staging";
import type { Wall } from "./wall";

/**
 * Orta hakem (Burak, 2026-12-22): kayıtta hakem yok, yeri topun son saniyelerdeki yerinden
 * hesaplanır: oyunu 10 m geriden, insan hızıyla koşarak izler; faulde olay yerine koşar, kullanacak takımın hücum
 * yönünü gösterir ve kart varsa çıkarır. Yalnızca görüntüdür, maça etkisi yoktur. Aynı an hep
 * aynı yerdedir (geri sarınca da). Ölçüler desimetre, saatler maç saniyesi.
 */

/** Hakemin topa uzaklığı ve oyuncular arasında açtığı boşluk. */
const TRAIL = 105;
const ROOM = 24;
/** En yüksek hızı (dm/sn) ve hızlanması (dm/sn²). */
const SPEED = 72;
const ACCEL = 70;
/** Düdük temastan bu kadar sonra (staging.ts › FOUL_LEAD). */
const WHISTLE = FOUL_LEAD;
/** Faulde düşen oyuncuya uzaklığı. */
const NEAR_FOUL = 36;
/** Düdükten sonra yön gösterdiği süre, kartın çıktığı an ve havada kaldığı süre. */
const POINT = 3.4;
const CARD_AT = 3.8;
const CARD_FOR = 3.6;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const smooth = (a: number, b: number, v: number) => {
  const u = clamp((v - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
};

export interface RefereePose {
  x: number;
  y: number;
  /** Baktığı yer: top, faulde yerdeki oyuncu. */
  lookX: number;
  lookY: number;
  /** Kolun yön gösterme ağırlığı (0–1) ve gösterdiği yön (birim vektör). */
  point: number;
  aimX: number;
  aimY: number;
  /** Kartın havadaki ağırlığı (0–1). */
  raise: number;
  card?: "yellow" | "red";
}

/** Faul olmadığında: topun son dört saniyedeki ortalamasının gerisi, sahanın içi. */
function trail(frames: readonly PositionFrame[], interval: number, t: number): [number, number] {
  let x = 0;
  let y = 0;
  let sum = 0;
  const at = t / interval;
  const back = 4 / interval;
  const ahead = 1.5 / interval;
  for (let i = Math.ceil(at - back); i <= at + ahead; i++) {
    const f = frames[clamp(i, 0, frames.length - 1)]!;
    const w = i < at ? 1 - (at - i) / back : 1 - (i - at) / ahead;
    x += f.ball[0] * w;
    y += f.ball[1] * w;
    sum += w;
  }
  x /= sum;
  y /= sum;
  // Karşı tribün tarafında durur (kamerayı kapatmaz); top o kenardaysa içeri geçer.
  const turn = Math.PI * smooth(130, 250, y);
  const inward = clamp((PITCH_LENGTH / 2 - x) / 80, -1, 1);
  return [
    clamp(x + TRAIL * Math.sin(turn) * inward + 30 * inward, 70, PITCH_LENGTH - 70),
    clamp(y + TRAIL * Math.cos(turn), 40, PITCH_WIDTH - 40),
  ];
}

/** Hakemin 0,5 sn'lik adımlarla koştuğu yol: konum ve hız. */
interface Path {
  frames: readonly PositionFrame[];
  /** x, y, vx, vy art arda. */
  data: number[];
}
/** Canlı maçta kayıt uzar, dizi yenilenir ama ilk kare aynı kalır: yol kaldığı yerden sürer. */
const paths = new WeakMap<PositionFrame, Path>();

function pathOf(
  frames: readonly PositionFrame[],
  interval: number,
  fouls: readonly FoulScene[],
  walls: readonly Wall[],
): number[] {
  const known = paths.get(frames[0]!);
  if (known?.frames === frames) return known.data;
  // Hedef biraz ileriye bakar: eski kaydın sonu yeni karelerle yeniden koşulur.
  const redo = known ? known.frames.length - Math.ceil(3 / interval) : 0;
  const keep = known && redo > 1 && known.frames[redo] === frames[redo] ? redo : 0;
  const data = keep ? known!.data.slice(0, keep * 4) : [...trail(frames, interval, 0), 0, 0];
  let x = data[data.length - 4]!;
  let y = data[data.length - 3]!;
  let vx = data[data.length - 2]!;
  let vy = data[data.length - 1]!;
  let next = 0;
  let row = 0;
  const steps = 2;
  const dt = interval / steps;
  for (let i = data.length / 4; i < frames.length; i++) {
    for (let n = 1; n <= steps; n++) {
      const t = (i - 1) * interval + n * dt;
      while (next < fouls.length && fouls[next]!.resume <= t) next++;
      const foul = fouls[next];
      let [tx, ty] = trail(frames, interval, t);
      if (foul && t > foul.t + WHISTLE && t < foul.resume - 4) {
        const away = Math.max(1, Math.hypot(x - foul.x, y - foul.y));
        tx = foul.x + ((x - foul.x) / away) * NEAR_FOUL;
        ty = foul.y + ((y - foul.y) / away) * NEAR_FOUL;
      }
      while (row < walls.length && walls[row]!.kick + 1.8 <= t) row++;
      const wall = walls[row];
      if (wall && t > wall.from) {
        // Barajın yanında, kale tarafında değil: hem barajı hem topu görür.
        const ux = (wall.x - wall.ballX) / 95;
        const uy = (wall.y - wall.ballY) / 95;
        const inward = (PITCH_WIDTH / 2 - wall.y) * ux >= 0 ? 1 : -1;
        tx = wall.x - ux * 22 - uy * 52 * inward;
        ty = wall.y - uy * 22 + ux * 52 * inward;
      }
      // Hedefe yaklaştıkça yavaşlar; oyuncunun ve topun yanından dolanır.
      const gap = Math.hypot(tx - x, ty - y);
      const pace = Math.min(SPEED, gap * 0.9);
      let wx = gap > 3 ? ((tx - x) / gap) * pace : 0;
      let wy = gap > 3 ? ((ty - y) / gap) * pace : 0;
      const g = frames[i]!;
      const avoid = (px: number, py: number, room: number) => {
        const dx = x - px;
        const dy = y - py;
        const d = Math.hypot(dx, dy);
        if (d >= room) return;
        const push = ((room - d) / room) * SPEED * 1.6;
        wx += (d > 0.5 ? dx / d : 0) * push;
        wy += (d > 0.5 ? dy / d : 1) * push;
      };
      for (const team of [g.home, g.away])
        for (let j = 0; j + 1 < team.length; j += 2) avoid(team[j]!, team[j + 1]!, ROOM);
      if (!foul || t < foul.t) avoid(g.ball[0], g.ball[1], ROOM * 1.6);
      const want = Math.hypot(wx, wy);
      if (want > SPEED) {
        wx *= SPEED / want;
        wy *= SPEED / want;
      }
      const ax = wx - vx;
      const ay = wy - vy;
      const change = Math.hypot(ax, ay);
      const k = change > ACCEL * dt ? (ACCEL * dt) / change : 1;
      vx += ax * k;
      vy += ay * k;
      x = clamp(x + vx * dt, 15, PITCH_LENGTH - 15);
      y = clamp(y + vy * dt, 15, PITCH_WIDTH - 15);
    }
    data.push(x, y, vx, vy);
  }
  paths.set(frames[0]!, { frames, data });
  return data;
}

export function refereeAt(
  frames: readonly PositionFrame[],
  interval: number,
  fouls: readonly FoulScene[],
  ball: readonly [number, number],
  t: number,
  walls: readonly Wall[] = [],
): RefereePose {
  const data = pathOf(frames, interval, fouls, walls);
  const last = data.length / 4 - 1;
  const at = clamp(t / interval, 0, last);
  const i = Math.min(Math.floor(at), Math.max(0, last - 1));
  const u = at - i;
  const a = i * 4;
  const b = Math.min(i + 1, last) * 4;
  // İki adım arası hızıyla birlikte eğri geçer: koşuda kırılma olmaz.
  const curve = (n: number) => {
    const u2 = u * u;
    const u3 = u2 * u;
    return (
      (2 * u3 - 3 * u2 + 1) * data[a + n]! +
      (u3 - 2 * u2 + u) * interval * data[a + n + 2]! +
      (3 * u2 - 2 * u3) * data[b + n]! +
      (u3 - u2) * interval * data[b + n + 2]!
    );
  };
  const pose: RefereePose = {
    x: curve(0),
    y: curve(1),
    lookX: ball[0],
    lookY: ball[1],
    point: 0,
    aimX: 1,
    aimY: 0,
    raise: 0,
  };
  const wall = walls.find((v) => t > v.from && t < v.kick + 1);
  if (wall && t > wall.ready - 7) {
    // Barajı geriye alır: eliyle yerini gösterir, sonra vuruşa bakar.
    const w =
      smooth(wall.ready - 7, wall.ready - 6, t) * (1 - smooth(wall.kick - 2, wall.kick - 1, t));
    pose.lookX += w * (wall.x - pose.lookX);
    pose.lookY += w * (wall.y - pose.lookY);
    const d = Math.max(1, Math.hypot(wall.x - wall.ballX, wall.y - wall.ballY));
    pose.aimX = (wall.x - wall.ballX) / d;
    pose.aimY = (wall.y - wall.ballY) / d;
    pose.point =
      smooth(wall.ready - 5, wall.ready - 4.4, t) *
      (1 - smooth(wall.ready + 0.4, wall.ready + 1, t));
    return pose;
  }
  const foul = fouls.find((v) => t > v.t && t < v.resume);
  if (!foul) return pose;
  const since = t - foul.t - WHISTLE;
  const w = smooth(0, 0.6, since) * (1 - smooth(foul.resume - 4, foul.resume - 3, t));
  pose.lookX += w * (foul.x - pose.lookX);
  pose.lookY += w * (foul.y - pose.lookY);
  pose.aimX = foul.victim.side === "home" ? 1 : -1;
  pose.point = smooth(0, 0.35, since) * (1 - smooth(POINT - 0.4, POINT, since));
  if (foul.card) {
    pose.card = foul.card;
    pose.raise =
      smooth(CARD_AT, CARD_AT + 0.5, since) *
      (1 - smooth(CARD_AT + CARD_FOR - 0.5, CARD_AT + CARD_FOR, since));
  }
  return pose;
}

/** Hakem forması: siyah; takımlardan biri koyu giyiyorsa ikisine de benzemeyen parlak renk. */
const REFEREE_COLORS = ["#15171c", "#e8ff3a", "#22d3ee", "#ff7a59"];
export function refereeKit(home: Kit, away: Kit): Kit {
  const rgb = (v: string) => new THREE.Color(v).convertLinearToSRGB();
  const far = (c: string) =>
    Math.min(
      ...[home, away].map((k) => {
        const a = rgb(c);
        const b = rgb(k.primary);
        return Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);
      }),
    );
  const primary =
    REFEREE_COLORS.find((c) => far(c) > 0.45) ??
    REFEREE_COLORS.reduce((best, c) => (far(c) > far(best) ? c : best));
  // Şort hep siyah, kol ve yaka karşıt renkte.
  const dark = REFEREE_COLORS[0]!;
  const trim = primary === dark ? "#e8ff3a" : dark;
  return { primary, secondary: dark, sleeve: trim, collarColor: trim };
}

export interface RefereeRig {
  rig: PlayerRig;
  update(pose: RefereePose | null, t: number, dt: number, snap: boolean, swapped: boolean): void;
}

export function refereeRig(scene: THREE.Scene, gltf: GLTF, home: Kit, away: Kit): RefereeRig {
  const rig = modelRig(scene, gltf, {
    side: "home" as Side,
    slot: 10,
    kit: refereeKit(home, away),
    actions: [],
    playerId: "referee",
  });
  const upper = rig.group.getObjectByName("upperarm_r");
  const lower = rig.group.getObjectByName("lowerarm_r");
  const hand = rig.group.getObjectByName("hand_r");
  const colors = { yellow: new THREE.Color("#ffd60a"), red: new THREE.Color("#e11d2e") };
  const card = new THREE.Mesh(
    // Gerçek karttan büyük: yayın kamerasından seçilsin.
    new THREE.BoxGeometry(0.17, 0.24, 0.01),
    new THREE.MeshStandardMaterial({ roughness: 0.5, emissiveIntensity: 0.55 }),
  );
  card.visible = false;
  scene.add(card);
  const look = new THREE.Vector3();
  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  const aim = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  const parent = new THREE.Quaternion();
  const own = new THREE.Quaternion();
  const none = new THREE.Quaternion();
  // Animasyonun yazdığı açılar: bir sonraki karede kol kendi duruşundan başlasın.
  const saved: [THREE.Object3D, THREE.Quaternion][] = [];

  /** Kemiği, çocuğu dünyada `aim` yönünde kalacak kadar çevirir. */
  function swing(bone: THREE.Object3D, child: THREE.Object3D, weight: number) {
    saved.push([bone, bone.quaternion.clone()]);
    bone.updateWorldMatrix(true, true);
    bone.getWorldPosition(from);
    child.getWorldPosition(to);
    turn.setFromUnitVectors(to.sub(from).normalize(), aim);
    turn.copy(none.identity().slerp(turn, weight));
    bone.parent!.getWorldQuaternion(parent);
    bone.getWorldQuaternion(own);
    bone.quaternion.copy(parent.invert().multiply(turn).multiply(own));
  }

  return {
    rig,
    update(pose, t, dt, snap, swapped) {
      for (const [bone, q] of saved.splice(0)) bone.quaternion.copy(q);
      card.visible = false;
      rig.group.visible = !!pose;
      if (!pose) return;
      const m = swapped ? -1 : 1;
      const [x, z] = toWorld(pose.x, pose.y);
      const [lx, lz] = toWorld(pose.lookX, pose.lookY);
      rig.update(m * x, m * z, t, dt, look.set(m * lx, 0.1, m * lz), snap);
      const weight = Math.max(pose.point, pose.raise);
      if (weight <= 0 || !upper || !lower || !hand) return;
      if (pose.raise > pose.point) aim.set(0, 1, 0);
      else aim.set(m * pose.aimX, 0.28, m * pose.aimY).normalize();
      swing(upper, lower, weight);
      swing(lower, hand, weight);
      if (pose.card && pose.raise > 0.3) {
        hand.updateWorldMatrix(true, false);
        hand.getWorldPosition(card.position).addScaledVector(aim, 0.2);
        card.rotation.y = rig.group.rotation.y;
        card.material.color.copy(colors[pose.card]);
        card.material.emissive.copy(colors[pose.card]);
        card.visible = true;
      }
    },
  };
}

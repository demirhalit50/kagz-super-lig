import { PITCH_LENGTH, PITCH_WIDTH, type PositionFrame, type Side } from "@kagz/shared";
import type { Vector3 } from "three";
import type { PlayerRig } from "./players";

import { playFrame } from "./play-track";
import type { ClipAction } from "./clip";
import { IMPACT } from "./strike";
import { passDrag, passProgress } from "./pass-kinds";

type Step = { side: Side; slot: number; at: number; dx: number; dz: number };
export interface Crossing {
  start: number;
  end: number;
  steps: Step[];
}
export interface GroundPass extends Crossing {
  x: number;
  z: number;
  dx: number;
  dz: number;
  drag: number;
  /** Çıkıştaki kayma payı ve sert pasın ilk sekmesi (m). */
  skid: number;
  hop?: number;
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));

// Ayaklar arasındaki tek uçuş. Top krampon yüzeyinden ayrılır, alıcının
// önüne kadar sürekli yavaşlar. Zamanlar maç saati, ölçüler metre.
export function passSpot(p: GroundPass, t: number, sign: number): [number, number] {
  const u = clamp((t - p.start - IMPACT) / (p.end - p.start - IMPACT));
  const s = passProgress(u, p.drag, p.skid);
  return [sign * (p.x + p.dx * s), sign * (p.z + p.dz * s)];
}

// Top iki kayıt arasında bir oyuncuyu tümüyle geçebilir. Top ve
// oyuncunun bağıl hareketini doğru parçası üzerinde en yakın anda ölç.
// Yaklaşan oyuncu pasın önünden kısa bir yana adımla çekilir.
export function passLane(
  a: ClipAction,
  frames: PositionFrame[],
  interval: number,
  end: number,
  goal: [number, number],
): GroundPass | undefined {
  const d = a.drive;
  if (!d || a.kind !== "kick" || !a.stance || a.passTarget === undefined || !a.kick) return;
  const start = d.release;
  const seconds = end - start;
  if (seconds < 0.28 || seconds > 4 || end > (frames.length - 1) * interval) return;
  const dx = goal[0] - d.x,
    dz = goal[1] - d.z;
  const distance = Math.hypot(dx, dz);
  const speed = distance / seconds;
  if (speed < 4 || speed > 26 || dx * d.dx + dz * d.dz <= 0) return;
  const launch = Math.hypot(d.dx, d.dz) / (d.end - start);
  const p: GroundPass = {
    start,
    end,
    x: d.x,
    z: d.z,
    dx,
    dz,
    drag: passDrag(distance, seconds, Math.min(0.38, launch / speed - 1 + 0.09)),
    skid: 0.026,
    steps: [],
  };
  return scan(p, a, frames, interval, p) ? p : undefined;
}

// Temas tam çözülemediğinde kayıtlı yolu koru. Pası görsel olarak
// kabul eden oyuncu ile pasörün dışındaki oyuncuları yine denetle.
export function recordedCrossing(
  a: ClipAction,
  frames: PositionFrame[],
  interval: number,
  start: number,
  end: number,
) {
  if (start < 0 || end - start < 0.22 || end - start > 6 || end > (frames.length - 1) * interval)
    return;
  const result: Crossing = { start, end, steps: [] };
  if (scan(result, a, frames, interval)) return result;
}

function scan(
  c: Crossing,
  a: ClipAction,
  frames: PositionFrame[],
  interval: number,
  p?: GroundPass,
) {
  const { start, end } = c;
  const seconds = end - start;
  const samples = Math.ceil(seconds / 0.125);
  const nearest = new Map<number, { gap: number; step: Step }>();
  let prev = playFrame(frames, start, interval)!;
  const mx = PITCH_LENGTH / 2,
    mz = PITCH_WIDTH / 2;
  let x = p?.x ?? (prev.ball[0] - mx) / 10,
    z = p?.z ?? (prev.ball[1] - mz) / 10;
  for (let i = 1; i <= samples; i++) {
    const t = start + (i * seconds) / samples;
    const f = playFrame(frames, t, interval)!;
    const [bx, bz] = p
      ? passSpot(p, t, 1)
      : ([(f.ball[0] - mx) / 10, (f.ball[1] - mz) / 10] as const);
    const length = Math.hypot(bx - x, bz - z);
    // Seken, yükselen ya da kayıttaki yoldan ayrılan pası düzleştirme.
    if (
      (f.ballHeight ?? 0) > 1 ||
      (p &&
        Math.hypot((f.ball[0] - mx) / 10 - bx, (f.ball[1] - mz) / 10 - bz) >
          Math.min(3.5, 0.23 * Math.hypot(p.dx, p.dz) + 1))
    )
      return false;
    if (length < 0.32) {
      prev = f;
      x = bx;
      z = bz;
      continue;
    }
    const nx = -(bz - z) / length,
      nz = (bx - x) / length;
    for (const side of ["home", "away"] as const) {
      const team = f[side],
        before = prev[side];
      for (let j = 0; j + 1 < team.length; j += 2) {
        const slot = j / 2;
        if (side === a.side && (slot === a.slot || slot === a.passTarget)) continue;
        const sx = (before[j]! - mx) / 10 - x,
          sz = (before[j + 1]! - mz) / 10 - z;
        const vx = (team[j]! - mx) / 10 - bx - sx,
          vz = (team[j + 1]! - mz) / 10 - bz - sz;
        const u = clamp(-(sx * vx + sz * vz) / Math.max(0.00001, vx * vx + vz * vz));
        const cx = sx + vx * u,
          cz = sz + vz * u;
        const gap = cx * cx + cz * cz;
        if (gap > 0.62 ** 2) continue;
        const key = (side === "home" ? 0 : 11) + slot;
        if ((nearest.get(key)?.gap ?? Infinity) <= gap) continue;
        const sideGap = cx * nx + cz * nz;
        const step = (sideGap < 0 ? -0.62 : 0.62) - sideGap;
        nearest.set(key, {
          gap,
          step: { side, slot, at: t - ((1 - u) * seconds) / samples, dx: nx * step, dz: nz * step },
        });
      }
    }
    prev = f;
    x = bx;
    z = bz;
  }
  for (const { step } of nearest.values()) c.steps.push(step);
  return true;
}

// Kayıt değişmez. Önceden yönel, top geçtikten sonra yavaşça rotaya dön.
export function passSteps(
  actions: readonly ClipAction[],
  frame: PositionFrame,
  t: number,
  swapped: boolean,
) {
  let output = frame;
  for (const action of actions) {
    const p = action.passLane ?? action.crossing;
    if (!p || t < p.start - 0.38 || t > p.end + 0.38) continue;
    for (const step of p.steps) {
      const u = clamp((0.38 - Math.abs(t - step.at)) / 0.3);
      if (!u) continue;
      if (output === frame)
        output = { ...frame, home: frame.home.slice(), away: frame.away.slice() };
      const team = output[step.side],
        j = step.slot * 2;
      const w = u * u * (3 - 2 * u) * (swapped ? -10 : 10);
      team[j] = team[j]! + w * step.dx;
      team[j + 1] = team[j + 1]! + w * step.dz;
    }
  }
  return output;
}

// GLB'de kramponun en yakın parmak veya ayak bileği kemiğine uzaklığı
// 11,1 cm'ye kadar çıkıyor. Topun yarıçapını ve model ölçeğini de hesaba kat.
type Disc = { x: number; z: number; radius2: number };
export function clearBoots(
  rig: Pick<PlayerRig, "group" | "shadowJoints">,
  ball: Vector3,
  point: Vector3,
  radius = 0.11,
) {
  if (!rig.shadowJoints) return;
  const discs: Disc[] = [];
  let collision = false;
  const add = (p: Vector3) => {
    const radius2 = (radius + 0.12) ** 2 - (p.y - ball.y) ** 2;
    if (radius2 <= 0) return;
    const x = ball.x - p.x,
      z = ball.z - p.z;
    if (x * x + z * z < radius2) collision = true;
    discs.push({ x, z, radius2 });
  };
  for (const toe of rig.shadowJoints) {
    if (toe.name !== "ball_l" && toe.name !== "ball_r") continue;
    const heel = toe.parent;
    if (heel?.name === (toe.name === "ball_l" ? "foot_l" : "foot_r"))
      add(heel.getWorldPosition(point));
    add(toe.getWorldPosition(point));
  }
  if (!collision) return;

  // Tek ayağı itmek diğerini topa sokabilir. İki kramponun parmak ve
  // topuklarını birlikte kurtaran en kısa yatay adımı ara. Her ışında
  // bir daireden çıkarken başka birine girilebilir.
  let best = Infinity,
    dx = 0,
    dz = 0;
  for (let i = 0; i < 24; i++) {
    const a = rig.group.rotation.y + (i * Math.PI) / 12;
    const x = Math.cos(a),
      z = -Math.sin(a);
    let d = 0;
    for (let j = 0; j < discs.length && d < best; j++) {
      const before = d;
      for (const c of discs) {
        if ((d * x - c.x) ** 2 + (d * z - c.z) ** 2 >= c.radius2) continue;
        const along = c.x * x + c.z * z;
        d = along + Math.sqrt(Math.max(0, c.radius2 - (c.x * z - c.z * x) ** 2)) + 0.0001;
      }
      if (d === before) break;
    }
    if (d < best) {
      best = d;
      dx = d * x;
      dz = d * z;
    }
  }
  rig.group.position.x += dx;
  rig.group.position.z += dz;
}

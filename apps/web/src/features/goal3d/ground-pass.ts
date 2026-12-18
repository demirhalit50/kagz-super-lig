import { PITCH_LENGTH, PITCH_WIDTH, type PositionFrame, type Side } from "@kagz/shared";
import type { Vector3 } from "three";
import type { PlayerRig } from "./players";
import { interpolateFrame } from "../match/replay";
import type { ClipAction } from "./clip";
import { IMPACT } from "./strike";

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
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));

// Ayaklar arasındaki tek uçuş. Top krampon yüzeyinden ayrılır, alıcının
// önüne kadar sürekli yavaşlar. Zamanlar maç saati, ölçüler metre.
export function passSpot(p: GroundPass, t: number, sign: number): [number, number] {
  const u = clamp((t - p.start - IMPACT) / (p.end - p.start - IMPACT));
  const s = u * (1 + p.drag * (1 - u));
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
    drag: Math.max(0.04, Math.min(0.38, launch / speed - 1 + 0.09)),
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
  let prev = interpolateFrame(frames, start, interval)!;
  const mx = PITCH_LENGTH / 2,
    mz = PITCH_WIDTH / 2;
  let x = p?.x ?? (prev.ball[0] - mx) / 10,
    z = p?.z ?? (prev.ball[1] - mz) / 10;
  for (let i = 1; i <= samples; i++) {
    const t = start + (i * seconds) / samples;
    const f = interpolateFrame(frames, t, interval)!;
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

// Yakın planda parmak kemiği ile krampon ucu arasında 8,5 cm var.
// Top yarıçapı ve payla birlikte yatayda 21 cm koru. Topun hızını
// ya da yönünü değiştirme; pas yolundaki oyuncunun konumunu düzelt.
export function clearBoots(
  rig: Pick<PlayerRig, "group" | "shadowJoints">,
  ball: Vector3,
  point: Vector3,
) {
  if (!rig.shadowJoints) return;
  for (const joint of rig.shadowJoints) {
    if (joint.name !== "ball_l" && joint.name !== "ball_r") continue;
    joint.getWorldPosition(point);
    const x = point.x - ball.x,
      z = point.z - ball.z,
      y = point.y - ball.y;
    const gap = x * x + z * z;
    if (gap + y * y >= 0.21 ** 2) continue;
    const sign = joint.name === "ball_l" ? 1 : -1;
    const length = Math.sqrt(gap);
    const move = Math.sqrt(0.21 ** 2 - y * y) - length;
    rig.group.position.x +=
      move * (length > 0.001 ? x / length : sign * Math.cos(rig.group.rotation.y));
    rig.group.position.z +=
      move * (length > 0.001 ? z / length : -sign * Math.sin(rig.group.rotation.y));
  }
}

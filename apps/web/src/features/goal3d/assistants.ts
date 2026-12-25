import type { CornerScene } from "./corner-scene";
import {
  PITCH_LENGTH,
  PITCH_WIDTH,
  type MatchEvent,
  type PositionFrame,
  type Side,
} from "@kagz/shared";

/**
 * Yan hakemler (Burak, 2026-12-22): kayıtta yoklar. Biri üst çizgide sağ yarıyı, öteki alt çizgide
 * sol yarıyı izler; son ikinci savunmacının ya da topun hizasında koşar. Ofsaytta bayrak havaya,
 * taçta atan takımın hücum yönüne, kornerde köşeye kalkar. Yalnızca görüntüdür. Desimetre, maç
 * saniyesi.
 */

const LINE = 13;
const SPEED = 74;
const ACCEL = 85;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const smooth = (a: number, b: number, v: number) => {
  const u = clamp((v - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
};

export interface Flag {
  from: number;
  until: number;
  who: 0 | 1;
  /** Bayrağın yönü: yukarı ya da çizgi boyunca (`x` işareti), köşede aşağı eğik. */
  kind: "up" | "along" | "corner";
  sign: 1 | -1;
}

const other = (side: Side): Side => (side === "home" ? "away" : "home");

/** Olaylardan bayraklar. */
export function flagCalls(
  events: readonly MatchEvent[],
  frames: readonly PositionFrame[],
  interval: number,
): Flag[] {
  const out: Flag[] = [];
  events.forEach((e, i) => {
    if (!e.side) return;
    const attack = e.side === "home" ? 1 : -1;
    // Sağ kaleye hücumda (ev sahibi) üst çizgideki, solda alttaki yan hakem yetkilidir.
    const end: 0 | 1 = attack > 0 ? 0 : 1;
    if (e.type === "offside")
      out.push({ from: e.t + 0.1, until: e.t + 6, who: end, kind: "up", sign: attack });
    else if (e.type === "corner")
      out.push({ from: e.t + 0.2, until: e.t + 4.5, who: end, kind: "corner", sign: attack });
    else if (e.type === "throwIn") {
      const ball = frames[clamp(Math.round(e.t / interval), 0, frames.length - 1)]?.ball;
      if (!ball) return;
      const who: 0 | 1 = ball[1] < PITCH_WIDTH / 2 ? 0 : 1;
      const prev = events[i - 1]?.t ?? 0;
      const from = Math.max(prev + 0.3, e.t - 6);
      out.push({ from, until: Math.max(from + 2.2, e.t - 0.4), who, kind: "along", sign: attack });
    }
  });
  return out;
}

/** Yan hakemin izlemesi gereken hiza. */
function lineOf(f: PositionFrame, who: 0 | 1): number {
  const side: Side = other(who === 0 ? "home" : "away");
  const right = who === 0;
  // Kaleye en yakın iki savunmacı (kaleci dahil); ikincisi ofsayt çizgisidir.
  let first = -Infinity;
  let second = -Infinity;
  for (let j = 0; j < f[side].length; j += 2) {
    const depth = right ? f[side][j]! : PITCH_LENGTH - f[side][j]!;
    if (depth > first) {
      second = first;
      first = depth;
    } else if (depth > second) second = depth;
  }
  const ball = right ? f.ball[0] : PITCH_LENGTH - f.ball[0];
  const depth = clamp(Math.max(second, ball), PITCH_LENGTH / 2, PITCH_LENGTH);
  return right ? depth : PITCH_LENGTH - depth;
}

interface Path {
  frames: readonly PositionFrame[];
  data: [number[], number[]];
}
const paths = new WeakMap<PositionFrame, Path>();

/** Çizgide insan hızıyla koştuğu yol: her kayıt adımı için x ve hız (referee.ts deseni). */
function pathOf(frames: readonly PositionFrame[], interval: number) {
  const known = paths.get(frames[0]!);
  if (known?.frames === frames) return known.data;
  const keep =
    known && known.frames.at(-1) === frames[known.frames.length - 1] ? known.frames.length : 0;
  const data = ([0, 1] as const).map((who) => {
    const out = keep ? known!.data[who].slice() : [lineOf(frames[0]!, who), 0];
    let x = out[out.length - 2]!;
    let v = out[out.length - 1]!;
    for (let i = out.length / 2; i < frames.length; i++) {
      for (let n = 0; n < 2; n++) {
        const dt = interval / 2;
        const gap = lineOf(frames[i]!, who) - x;
        const want = Math.abs(gap) > 4 ? clamp(gap * 1.6, -SPEED, SPEED) : 0;
        v += clamp(want - v, -ACCEL * dt, ACCEL * dt);
        x += v * dt;
      }
      out.push(x, v);
    }
    return out;
  }) as [number[], number[]];
  paths.set(frames[0]!, { frames, data });
  return data;
}

/** Kornerde çizgiden fazladan açıldığı mesafe (dm). */
const BEHIND_FLAG = 22;

export interface AssistantPose {
  x: number;
  y: number;
  lookX: number;
  lookY: number;
  /** Bayrağın ağırlığı (0–1) ve dünyadaki yönü (saha ekseni: x, y; yukarı h). */
  raise: number;
  aim: [number, number, number];
}

export function assistantAt(
  frames: readonly PositionFrame[],
  interval: number,
  flags: readonly Flag[],
  ball: readonly [number, number],
  t: number,
  who: 0 | 1,
  corners: readonly CornerScene[] = [],
): AssistantPose {
  const data = pathOf(frames, interval)[who];
  const last = data.length / 2 - 1;
  const at = clamp(t / interval, 0, last);
  const i = Math.min(Math.floor(at), Math.max(0, last - 1));
  const j = Math.min(i + 1, last);
  const u = at - i;
  const x = data[2 * i]! + (data[2 * j]! - data[2 * i]!) * u;
  const pose: AssistantPose = {
    x,
    y: who === 0 ? -LINE : PITCH_WIDTH + LINE,
    lookX: ball[0],
    lookY: ball[1],
    raise: 0,
    aim: [0, 0, 1],
  };
  // Kendi köşesinden kornerde bayrak direğinin arkasına, kale çizgisi hizasına açılır: atanın koşu
  // yolunda ve yayın kamerasının önünde durmaz.
  const corner = corners.find((c) => t > c.from - 2 && t < c.land + 2.5);
  if (corner && corner.y > PITCH_WIDTH / 2 === (who === 1)) {
    const k =
      smooth(corner.from - 2, corner.from + 1, t) * (1 - smooth(corner.land, corner.land + 2.5, t));
    const right = corner.x > PITCH_LENGTH / 2;
    pose.x += ((right ? PITCH_LENGTH + 4 : -4) - pose.x) * k;
    pose.y += (who === 0 ? -1 : 1) * BEHIND_FLAG * k;
  }
  let lo = 0;
  let hi = flags.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (flags[mid]!.from < t - 8) lo = mid + 1;
    else hi = mid;
  }
  for (; lo < flags.length && flags[lo]!.from < t; lo++) {
    const f = flags[lo]!;
    if (f.who !== who || t > f.until) continue;
    pose.raise = smooth(f.from, f.from + 0.4, t) * (1 - smooth(f.until - 0.5, f.until, t));
    pose.aim =
      f.kind === "up"
        ? [0, 0, 1]
        : f.kind === "along"
          ? [f.sign * 0.8, 0, 0.6]
          : [f.sign * 0.82, 0, -0.57];
    // Bayrak kalkarken sahaya döner.
    pose.lookX = x + (ball[0] - x) * 0.4;
    pose.lookY = PITCH_WIDTH / 2;
  }
  return pose;
}

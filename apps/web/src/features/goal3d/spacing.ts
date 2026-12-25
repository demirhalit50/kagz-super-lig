import type { MotionRoster } from "./player-motion";
import {
  PITCH_LENGTH,
  PITCH_WIDTH,
  type MatchLineups,
  type MatchEvent,
  type PositionFrame,
  type Side,
} from "@kagz/shared";

import { ongoing, playFrame, trackOf } from "./play-track";

export interface Movement {
  profiles?: MotionRoster;
  events?: MatchEvent[];
  frames: PositionFrame[];
  interval: number;
  lineups?: MatchLineups | null;
  sentOff?: ReadonlySet<string>;
}

const WIDTH = 7.8; // İki oyuncunun merkezleri, desimetre.
const clamp = (x: number, limit: number) => Math.max(0, Math.min(limit, x));

type Slot = { side: Side; j: number };
// Sıkışık iki oyuncu için yönü birkaç santimlik örnekleme hatasından çıkarma.
// Kesişmeden önce ve sonra ayrı durdukları yönler arasında kısa yayı izle.
function separationAngle(motion: Movement, t: number, a: Slot, b: Slot) {
  const find = (step: number) => {
    const start = step > 0 ? Math.ceil(t / motion.interval) : Math.floor(t / motion.interval);
    for (let n = 0; n <= Math.ceil(3 / motion.interval); n++) {
      const f = motion.frames[start + n * step];
      if (!f) break;
      const x = f[a.side][a.j]! - f[b.side][b.j]!;
      const z = f[a.side][a.j + 1]! - f[b.side][b.j + 1]!;
      if (x * x + z * z >= 16) return { angle: Math.atan2(z, x), t: f.t };
    }
  };
  const from = find(-1),
    to = find(1);
  if (!from || !to || from.t >= to.t) return to?.angle ?? from?.angle ?? 0;
  const delta = to.angle - from.angle;
  const arc = Math.atan2(Math.sin(delta), Math.cos(delta));
  return from.angle + arc * clamp((t - from.t) / (to.t - from.t), 1);
}

/**
 * İkilinin kayıttaki en yakın geçişi: bağıl koşunun ekseni (birim) ve hangi yandan geçtikleri.
 * Karşılaşma boyunca sabittir. Bağıl hız azsa (yan yana koşu) ağırlığı söner.
 */
function crossing({ frames, interval }: Movement, t: number, a: Slot, b: Slot) {
  const rel = (i: number) => {
    const f = frames[i];
    return f && [f[a.side][a.j]! - f[b.side][b.j]!, f[a.side][a.j + 1]! - f[b.side][b.j + 1]!];
  };
  /** `i`–`i+1` aralığındaki en yakın an. */
  const nearest = (i: number) => {
    const p = rel(i);
    const q = rel(i + 1);
    if (!p || !q) return;
    const vx = q[0]! - p[0]!;
    const vz = q[1]! - p[1]!;
    const n = vx * vx + vz * vz;
    const u = n ? clamp(-(p[0]! * vx + p[1]! * vz) / n, 1) : 0;
    return { d: Math.hypot(p[0]! + u * vx, p[1]! + u * vz), at: i + u };
  };
  let i = Math.min(frames.length - 2, Math.max(0, Math.floor(t / interval)));
  let best = nearest(i);
  if (!best) return;
  const step = (nearest(i + 1)?.d ?? Infinity) < best.d ? 1 : -1;
  for (let n = 0; n < 4; n++) {
    const next = nearest(i + step);
    if (!next || next.d >= best.d) break;
    best = next;
    i += step;
  }
  // Eksen, en yakın anın yarım kayıt öncesiyle sonrasından: kayıt sınırında yön değiştirmez.
  const spot = (at: number) => {
    const u = clamp(at, frames.length - 1);
    const p = rel(Math.floor(u))!;
    const q = rel(Math.min(frames.length - 1, Math.floor(u) + 1))!;
    const k = u - Math.floor(u);
    return [p[0]! + (q[0]! - p[0]!) * k, p[1]! + (q[1]! - p[1]!) * k];
  };
  const from = spot(best.at - 0.5);
  const to = spot(best.at + 0.5);
  const now = spot(best.at);
  const speed = Math.hypot(to[0]! - from[0]!, to[1]! - from[1]!);
  const weight = clamp((speed / interval - 14) / 14, 1);
  if (!weight) return;
  const vx = (to[0]! - from[0]!) / speed;
  const vz = (to[1]! - from[1]!) / speed;
  return { vx, vz, weight, sign: now[0]! * vz - now[1]! * vx < -0.15 ? -1 : 1 };
}

/** Görüntü karesinde omuz mesafesini koru. Hızları önceki çizimden değil maç
 * saatinin iki yanından ölç ki geri sarma ve ağır çekim aynı yolu izlesin. */
export function spacePlayers(frame: PositionFrame, t: number, mirror: number, motion?: Movement) {
  const players = [];
  // Çalım ve müdahalede ikilinin arası sahnede kurulur (encounter.ts).
  const scenes = motion?.frames.length
    ? ongoing(trackOf(motion.frames, motion.interval).encounters, t)
    : [];
  const met = (a: Slot, b: Slot) =>
    scenes.some(({ attacker: p, defender: q }) =>
      [
        [a, b],
        [b, a],
      ].some(
        ([m, n]) =>
          m!.side === p.side && m!.j === 2 * p.slot && n!.side === q.side && n!.j === 2 * q.slot,
      ),
    );
  for (const side of ["home", "away"] as const) {
    const coords = frame[side];
    for (let j = 0; j < coords.length - 1; j += 2) {
      const id = motion?.lineups?.[side][j / 2]?.playerId;
      if (id && motion?.sentOff?.has(id)) continue;
      const x = coords[j]!,
        z = coords[j + 1]!;
      // Eksik oyuncuların köşedeki yer tutucularını ve çizgi dışındaki oyuncuları oynatma.
      if (
        x < 0 ||
        x > PITCH_LENGTH ||
        z < 0 ||
        z > PITCH_WIDTH ||
        ((x === 0 || x === PITCH_LENGTH) && (z === 0 || z === PITCH_WIDTH))
      )
        continue;
      const distance = Math.hypot(frame.ball[0] - x, frame.ball[1] - z);
      players.push({
        side,
        j,
        x,
        z,
        mobility: j === 0 ? 0 : 0.65 + 0.35 * clamp((distance - 6) / 6, 1),
      });
    }
  }
  let before: PositionFrame | null = null,
    after: PositionFrame | null = null;
  let changed = false;
  const apartness = new Map<number, number>();
  // İlk geçişte kesişen koşulara yandan yol aç. Sonraki geçişler sıkışık gruplarda
  // bir oyuncuyu ayırırken ötekinin içine itmemek için.
  for (let pass = 0; pass < 6; pass++) {
    let moved = false;
    for (let i = 0; i < players.length; i++) {
      const a = players[i]!;
      for (let k = i + 1; k < players.length; k++) {
        const b = players[k]!;
        const dx = a.x - b.x,
          dz = a.z - b.z;
        // Takım arkadaşları ve topsuz rakipler yaklaşırken önce koşu
        // koridorunu aç. Topun dibinde gerçek omuz mesafesine izin ver.
        const width =
          WIDTH +
          (a.side === b.side
            ? 1.55
            : 1.24 * clamp((Math.min(a.mobility, b.mobility) - 0.65) / 0.35, 1));
        const range = pass === 0 ? 18 : width;
        if (Math.abs(dx) >= range || Math.abs(dz) >= range || !(a.mobility + b.mobility)) continue;
        const d = Math.hypot(dx, dz);
        if (d >= range) continue;
        let nx = d > 0.01 ? dx / d : mirror,
          nz = d > 0.01 ? dz / d : 0;
        let push = width - d;
        if (!pass && motion?.frames.length) {
          before ??= playFrame(motion.frames, t - 0.16, motion.interval);
          after ??= playFrame(motion.frames, t + 0.16, motion.interval);
          if (before && after) {
            const velocity = (side: Side, j: number) =>
              mirror * (after![side][j]! - before![side][j]!);
            const vx = velocity(a.side, a.j) - velocity(b.side, b.j);
            const vz = velocity(a.side, a.j + 1) - velocity(b.side, b.j + 1);
            const speed = Math.hypot(vx, vz);
            const apart = Math.hypot(
              before[a.side][a.j]! - before[b.side][b.j]!,
              before[a.side][a.j + 1]! - before[b.side][b.j + 1]!,
            );
            if (speed <= 5 && d < 4 && apart < 12) {
              const angle = separationAngle(motion, t, a, b);
              const mix = clamp((d - 2) / 2, 1);
              const x = mirror * Math.cos(angle) * (1 - mix) + (dx / Math.max(d, 0.01)) * mix;
              const z = mirror * Math.sin(angle) * (1 - mix) + (dz / Math.max(d, 0.01)) * mix;
              const norm = Math.hypot(x, z);
              if (norm > 0.01) {
                nx = x / norm;
                nz = z / norm;
                push = width - dx * nx - dz * nz;
              }
            }
            // Yan yana geçişin yönü ve ekseni karşılaşmanın kendisinden gelir: anlık hızdan
            // çıkarılırsa ikili tam kesişirken yan bir karede ters dönüp oyuncuyu sıçratıyordu.
            const cross = met(a, b) ? undefined : crossing(motion, t, a, b);
            if (cross) {
              const { vx, vz, sign } = cross;
              const across = mirror * (dx * vz - dz * vx);
              const along = mirror * (dx * vx + dz * vz);
              const reach =
                Math.max(0, 1 - (along / 18) ** 2) ** 2 *
                (1 - clamp((Math.abs(across) - width) / (18 - width), 1)) *
                cross.weight;
              // Yerleşim ikiliyi öteki yana aldıysa o yandan geçer: yan, 6 dm içinde değişir.
              const lane = Math.max(-1, Math.min(1, 1 + (across * sign) / 3));
              if (Math.abs(across) < width) {
                const room = reach * (lane * width - across * sign);
                const way = mirror * sign * Math.sign(room);
                nx = way * vz;
                nz = -way * vx;
                push = Math.abs(room);
              }
            }
          }
        }
        if (pass) {
          // Üst üste binip geçen ikili bir karede yer değiştirmesin: istenen ara, ikilinin o anki
          // açıklığıyla birlikte büyür ve geçişler boyunca aynı kalır.
          const key = 22 * i + k;
          let want = apartness.get(key);
          if (want === undefined) apartness.set(key, (want = d + (width - d) * Math.min(1, d / 5)));
          push = want - d;
        }
        if (push < 0.005) continue;
        const share = a.mobility / (a.mobility + b.mobility);
        a.x = clamp(a.x + nx * push * share, PITCH_LENGTH);
        a.z = clamp(a.z + nz * push * share, PITCH_WIDTH);
        b.x = clamp(b.x - nx * push * (1 - share), PITCH_LENGTH);
        b.z = clamp(b.z - nz * push * (1 - share), PITCH_WIDTH);
        moved = changed = true;
      }
    }
    if (!moved) break;
  }
  if (!changed) return frame;
  const view = { ...frame, home: frame.home.slice(), away: frame.away.slice() };
  for (const { side, j, x, z } of players) {
    view[side][j] = x;
    view[side][j + 1] = z;
  }
  return view;
}

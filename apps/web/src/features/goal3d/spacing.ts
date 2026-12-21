import {
  PITCH_LENGTH,
  PITCH_WIDTH,
  type MatchLineups,
  type MatchEvent,
  type PositionFrame,
  type Side,
} from "@kagz/shared";
import { interpolateFrame } from "../match/replay";

export interface Movement {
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

/** Görüntü karesinde omuz mesafesini koru. Hızları önceki çizimden değil maç
 * saatinin iki yanından ölç ki geri sarma ve ağır çekim aynı yolu izlesin. */
export function spacePlayers(frame: PositionFrame, t: number, mirror: number, motion?: Movement) {
  const players = [];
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
          before ??= interpolateFrame(motion.frames, t - 0.16, motion.interval);
          after ??= interpolateFrame(motion.frames, t + 0.16, motion.interval);
          if (before && after) {
            const velocity = (side: Side, j: number) =>
              mirror * (after![side][j]! - before![side][j]!);
            const vx = velocity(a.side, a.j) - velocity(b.side, b.j);
            const vz = velocity(a.side, a.j + 1) - velocity(b.side, b.j + 1);
            const speed = Math.hypot(vx, vz);
            if (speed <= 5 && d < 4) {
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
            if (speed > 5 && speed < 55) {
              const across = (dx * vz - dz * vx) / speed;
              const along = (dx * vx + dz * vz) / speed;
              // Tam karşılaşmada eşitliği sabit yuva sırasıyla boz.
              const sign = across < -0.15 ? -1 : 1;
              const room = width * Math.max(0, 1 - (along / 18) ** 2) ** 2;
              if (Math.abs(across) < room) {
                nx = (sign * vz) / speed;
                nz = (-sign * vx) / speed;
                push = room - across * sign;
              }
            }
          }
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

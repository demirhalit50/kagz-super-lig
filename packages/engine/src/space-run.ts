import type { TeamInstructions } from "@kagz/shared";
import type { PersonalStyle } from "./play-style";
import { PITCH_L, PITCH_W } from "./positions";

interface Lane {
  x: number;
  y: number;
  dir: number;
  fromX: number;
  fromY: number;
  skill: number;
  range: number;
  through: boolean;
}

// Metre. Adayları vuruşta bir kez karşılaştır, oyuncu iki aralık
// arasında gidip gelmesin. Dönüş koridoru da koşu sonu kadar önemli.
export function openLane(
  r: Lane,
  occupants: readonly (readonly [number, number, boolean])[],
): [number, number] {
  let best = -Infinity;
  let result: [number, number] = [r.x, r.y];
  for (const angle of [0, -0.48, 0.48, -0.83, 0.83]) {
    const x = Math.max(0.8, Math.min(PITCH_L / 10 - 0.8, r.x + r.dir * Math.cos(angle) * r.range));
    const y = Math.max(0.8, Math.min(PITCH_W / 10 - 0.8, r.y + r.dir * Math.sin(angle) * r.range));
    const dx = x - r.fromX,
      dy = y - r.fromY;
    const d2 = dx * dx + dy * dy;
    let room = 6,
      corridor = 3;
    for (const [ox, oy, opponent] of occupants) {
      const a = ox - r.fromX,
        b = oy - r.fromY;
      room = Math.min(room, Math.sqrt((x - ox) ** 2 + (y - oy) ** 2) * (opponent ? 1 : 1.18));
      const t = (dx * a + dy * b) / Math.max(d2, 0.01);
      if (t > 0.06 && t < 1)
        corridor = Math.min(corridor, Math.sqrt((a - dx * t) ** 2 + (b - dy * t) ** 2));
    }
    const separation = Math.min(1, Math.sqrt(d2) / 5);
    const score =
      (0.55 + 0.6 * r.skill) * (room + 1.55 * corridor) +
      2 * separation +
      r.dir * (x - r.x) * (r.through ? 0.8 : 0.33) -
      Math.abs(angle) * 0.34;
    if (score > best) {
      best = score;
      result = [x, y];
    }
  }
  return result;
}

export function supportDistance(
  ins: TeamInstructions,
  order: PersonalStyle | undefined,
  skill: number,
  wall: boolean,
  counter: boolean,
) {
  const hold = counter && ins.transition === "hold";
  const fast = counter && ins.transition === "direct";
  return (
    (7.5 +
      skill * 4.8 +
      (ins.tempo - 3) * 0.72 +
      (wall ? 1.7 : 0) +
      (order?.positioning === "getForward" ? 1.8 : 0)) *
    (hold ? 0.45 : fast ? 1.27 : 1)
  );
}

// Ara pasını koşucunun önüne gönder. Sabırlı hücumda ve topu tutma
// talimatında derinlik yerine yakın destek korunur.
export function throughDistance(
  ins: TeamInstructions,
  forward: number,
  depth: number,
  passer: number,
  runner: number,
  counter: boolean,
) {
  if (forward < 6 || (counter && ins.transition === "hold")) return 0;
  const direct = counter && ins.transition === "direct";
  const through = ins.finalThird === "throughBall" && depth >= 0.48;
  if (!direct && !through) return 0;
  return Math.min(
    forward * 0.45,
    1.2 + passer * runner * 6.2 + 0.3 * (ins.tempo - 3) + (direct ? 0.5 : 0),
  );
}

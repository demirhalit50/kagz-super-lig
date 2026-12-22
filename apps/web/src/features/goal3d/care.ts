import {
  PITCH_LENGTH,
  PITCH_WIDTH,
  matchPeriods,
  type MatchEvent,
  type PositionFrame,
  type Side,
} from "@kagz/shared";
import { interpolateFrame, sidesSwapped } from "../match/replay";
import type { ClipAction } from "./clip";
import type { Signal } from "./intent";
import type { FoulScene, Hold } from "./staging";

/**
 * Sakatlık (Burak, 2026-12-22): motor sakatlıkta oyunu yaklaşık 100 sn durdurur. İki sağlık
 * görevlisi kulübeden koşar, yerdeki oyuncunun başında çalışır, sonra onu kenara götürür. Oyuncu
 * değişecekse kenarda değişir (swaps.ts), değişmeyecekse oyun başlarken yerine döner. Yalnızca
 * görüntüdür. Desimetre ve maç saniyesi.
 */
export const LYING = 46;
const RUN = 62;
/** Oyunun yeniden başlaması bundan kısaysa sahne kurulmaz. */
const SHORTEST = 85;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const smooth = (a: number, b: number, v: number) => {
  const u = clamp((v - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
};

export interface Care {
  /** Düştüğü an ve oyunun yeniden başladığı an (canlıda henüz bilinmiyorsa tahmin). */
  t: number;
  resume: number;
  side: Side;
  slot: number;
  x: number;
  y: number;
  /** Kenarda beklediği yer ve vardığı an. */
  lineX: number;
  lineY: number;
  arrive: number;
  /** Görevlilerin çıktığı yer ve başına vardıkları an. */
  benchX: number;
  benchY: number;
  there: number;
}

export function careScenes(
  frames: PositionFrame[],
  interval: number,
  events: readonly MatchEvent[],
  fouls: readonly FoulScene[],
  holds: Hold[],
): Care[] {
  const cares: Care[] = [];
  const periods = matchPeriods(events as MatchEvent[]);
  const last = (frames.length - 1) * interval;
  events.forEach((e, i) => {
    if (e.type !== "injury" || !e.side) return;
    const foul = fouls.find((f) => Math.abs(f.t - e.t) < 2 && f.victim.side === e.side);
    if (!foul) return;
    const next = events.slice(i + 1).find((v) => v.t > e.t + 2);
    const resume = next?.t ?? e.t + 96;
    if (resume - foul.t < SHORTEST) return;
    const { x, y, t } = foul;
    const { side, slot } = foul.victim;
    const down = sidesSwapped(t, periods) ? 1 : 0;
    const sign = down ? 1 : -1;
    const lineY = down * PITCH_WIDTH + sign * 14;
    const benchY = down * PITCH_WIDTH + sign * 66;
    // Ev sahibinin kulübesi ekranda solda (bench.ts).
    const benchX = PITCH_LENGTH / 2 + (side === "home" ? -1 : 1) * (down ? -1 : 1) * 130;
    const lineX = clamp(x, PITCH_LENGTH / 2 - 150, PITCH_LENGTH / 2 + 150);
    const walk = Math.hypot(lineX - x, lineY - y);
    const arrive = t + LYING + 3 + Math.min(34, Math.max(4, (1.3 * walk) / 26));
    const old = holds.find(
      (h) => h.side === side && h.slot === slot && Math.abs(h.from - t) < 0.01,
    );
    if (old) {
      old.until = t + LYING + 3;
      old.end = arrive;
    }
    const f = interpolateFrame(frames, Math.min(arrive, last), interval)!;
    const changed = events.some(
      (v) =>
        v.type === "substitution" &&
        v.side === side &&
        v.targetPlayerId === e.playerId &&
        Math.abs(v.t - resume) < 2,
    );
    const until = changed ? resume - 0.01 : Math.max(arrive + 0.5, resume - 13);
    holds.push({
      side,
      slot,
      start: t + LYING + 3,
      from: arrive,
      until,
      end: changed ? resume : Math.max(until + 3, resume - 0.5),
      x: lineX,
      y: lineY,
      dx: lineX - f[side][2 * slot]!,
      dy: lineY - f[side][2 * slot + 1]!,
      slideX: 0,
      slideY: 0,
    });
    // Yanındakiler sağlık ekibine yer açar.
    const around = interpolateFrame(frames, Math.min(t + 12, last), interval)!;
    for (const team of ["home", "away"] as const)
      for (let k = 0; k < 11; k++) {
        if (team === side && k === slot) continue;
        const px = around[team][2 * k]!;
        const py = around[team][2 * k + 1]!;
        const d = Math.hypot(px - x, py - y);
        if (d > 32) continue;
        const angle = d > 3 ? Math.atan2(py - y, px - x) : k;
        const hx = x + Math.cos(angle) * 44;
        const hy = y + Math.sin(angle) * 44;
        holds.push({
          side: team,
          slot: k,
          start: t + 7,
          from: t + 11,
          until: t + LYING + 4,
          end: t + LYING + 9,
          x: hx,
          y: hy,
          dx: hx - px,
          dy: hy - py,
          slideX: 0,
          slideY: 0,
        });
      }
    cares.push({
      t,
      resume,
      side,
      slot,
      x,
      y,
      lineX,
      lineY,
      arrive,
      benchX,
      benchY,
      there: t + 4 + Math.max(4, (1.4 * Math.hypot(benchX - x, benchY - y)) / RUN),
    });
  });
  return cares;
}

export interface Medic {
  x: number;
  y: number;
  lookX: number;
  lookY: number;
  gesture?: Signal;
}

/** İki görevlinin o anki yeri; `victim`: oyuncunun çizilen yeri. */
export function medicsAt(
  cares: readonly Care[],
  t: number,
  victim: (c: Care) => [number, number],
): Medic[] | null {
  const c = cares.find((v) => t > v.t + 3.5 && t < v.arrive + 9);
  if (!c) return null;
  const [vx, vy] = victim(c);
  return ([-1, 1] as const).map((s) => {
    const come = smooth(c.t + 4 + (s > 0 ? 0.8 : 0), c.there + (s > 0 ? 0.8 : 0), t);
    const leave = smooth(c.arrive, c.arrive + 8.5, t);
    // Yerdeyken iki yanında diz çöker, yürürken koluna girer.
    const up = smooth(c.t + LYING - 1, c.t + LYING + 3, t);
    const sideX = s * (9 - 2.5 * up);
    const sideY = (1 - up) * 3;
    const x = c.benchX + s * 8 + (vx + sideX - c.benchX - s * 8) * come;
    const y = c.benchY + (vy + sideY - c.benchY) * come;
    const work =
      smooth(c.there + 0.6, c.there + 1.8, t) * (1 - smooth(c.t + LYING - 2, c.t + LYING, t));
    return {
      x: x + (c.benchX + s * 8 - x) * leave,
      y: y + (c.benchY - y) * leave,
      lookX: up < 0.5 ? c.x : c.lineX,
      lookY: up < 0.5 ? c.y : c.lineY * 2 - c.y,
      ...(work > 0.01
        ? {
            gesture: {
              kind: "tend" as const,
              weight: work,
              hand: s,
              beat: (t / 2.6 + (s > 0 ? 0.4 : 0)) % 1,
            },
          }
        : {}),
    };
  });
}

/** Yerde kalma hareketi: olağan faul düşüşünün yerine geçer. */
export function careActions(cares: readonly Care[], start: number, end: number): ClipAction[] {
  return cares
    .filter((c) => c.t < end && c.t + LYING + 3 > start)
    .map((c) => ({ t: c.t, side: c.side, slot: c.slot, kind: "injured" as const }));
}

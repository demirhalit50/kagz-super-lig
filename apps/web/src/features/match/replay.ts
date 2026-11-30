import type { MatchEvent, PositionFrame, Side } from "@kagz/shared";

/**
 * 1x hızda saniyede kaç maç saniyesi oynatılır. 90 dakikalık maç 1x'te 6 dakika sürer.
 * TODO(design): GAME_DESIGN 1x'in ne anlama geldiğini tanımlamıyor; geçici seçim.
 */
export const BASE_PLAYBACK_RATE = 15;
export const SPEEDS = [1, 2, 4] as const;
export type Speed = (typeof SPEEDS)[number];

const lerp = (a: number, b: number, f: number) => a + (b - a) * f;

/** t anındaki konumu iki örnek arasında doğrusal ara değerle hesaplar (akıcı hareket). */
export function interpolateFrame(
  frames: PositionFrame[],
  t: number,
  interval = 0.5,
): PositionFrame | null {
  if (frames.length === 0) return null;
  const maxIndex = frames.length - 1;
  const exact = Math.max(0, Math.min(maxIndex, t / interval));
  const i = Math.floor(exact);
  const f = exact - i;
  const a = frames[i]!;
  const b = frames[Math.min(i + 1, maxIndex)]!;
  if (f === 0 || a === b) return a;
  const mix = (xs: number[], ys: number[]) => xs.map((x, k) => lerp(x, ys[k]!, f));
  return {
    t,
    ball: [lerp(a.ball[0], b.ball[0], f), lerp(a.ball[1], b.ball[1], f)],
    home: mix(a.home, b.home),
    away: mix(a.away, b.away),
  };
}

/** Topa sahip takımı belirten olay türleri (aksiyonu yapan takım topa sahiptir). */
const POSSESSION_EVENTS = new Set([
  "kickoff",
  "pass",
  "longBall",
  "dribble",
  "cross",
  "shot",
  "corner",
  "freeKick",
  "interception",
  "tackle",
]);

export interface LiveStats {
  score: Record<Side, number>;
  possession: Record<Side, number>;
  xg: Record<Side, number>;
  shots: Record<Side, number>;
}

/** Olay listesinden t anına kadarki skor, topa sahip olma, xG ve şut sayısı. */
export function computeLiveStats(events: MatchEvent[], t: number): LiveStats {
  const score = { home: 0, away: 0 };
  const xg = { home: 0, away: 0 };
  const shots = { home: 0, away: 0 };
  const time = { home: 0, away: 0 };
  let lastSide: Side | null = null;
  let lastT = 0;
  for (const e of events) {
    if (e.t > t) break;
    if (lastSide) time[lastSide] += e.t - lastT;
    if (e.side && POSSESSION_EVENTS.has(e.type)) {
      lastSide = e.side;
      lastT = e.t;
    } else if (lastSide) {
      lastT = e.t;
    }
    if (e.type === "goal" && e.side) score[e.side]++;
    if (e.type === "shot" && e.side) {
      shots[e.side]++;
      xg[e.side] += e.xg ?? 0;
    }
  }
  if (lastSide) time[lastSide] += Math.max(0, t - lastT);
  const total = time.home + time.away;
  const home = total > 0 ? Math.round((100 * time.home) / total) : 50;
  return {
    score,
    possession: { home, away: 100 - home },
    xg: { home: Math.round(xg.home * 100) / 100, away: Math.round(xg.away * 100) / 100 },
    shots,
  };
}

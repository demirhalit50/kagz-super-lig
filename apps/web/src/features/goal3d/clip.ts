import {
  PITCH_LENGTH,
  PITCH_WIDTH,
  type MatchEvent,
  type MatchLineups,
  type Side,
} from "@kagz/shared";
import { lineupsAt } from "@/features/match/replay";

/**
 * 3D gol tekrarının zamanlaması (Halit kararı, 2026-12-01): golden 12 sn önce başlar, 2 sn sonra
 * biter; golden önceki son 3 sn yarım hızda (ağır çekim) oynar.
 */
export const CLIP_BEFORE_SECONDS = 12;
export const CLIP_AFTER_SECONDS = 2;
export const SLOW_WINDOW_SECONDS = 3;
export const SLOW_RATE = 0.5;

export interface GoalClip {
  /** Gol olayı. */
  goal: MatchEvent;
  /** Tekrarın başı ve sonu (maç saati, sn). */
  start: number;
  end: number;
  /** Ağır çekimin başladığı maç saati. */
  slowFrom: number;
  /** Golü atan takım (kendi kalesine golde yararlanan takım). */
  side: Side;
  /** Hücum edilen kale: ev sahibi x = PITCH_LENGTH yönüne hücum eder. */
  goalX: number;
}

/** `t` anındaki (ya da ona en yakın) gol olayından tekrar aralığını çıkarır. */
export function goalClip(events: MatchEvent[], t: number): GoalClip | null {
  let goal: MatchEvent | null = null;
  for (const e of events) {
    if (e.type !== "goal" || !e.side) continue;
    if (!goal || Math.abs(e.t - t) < Math.abs(goal.t - t)) goal = e;
  }
  if (!goal?.side) return null;
  // Tekrar, golden önceki son başlama vuruşundan (devre başı ya da önceki gol) önceye gitmez.
  let floor = 0;
  for (const e of events) {
    if (e.t >= goal.t) break;
    if (e.type === "kickoff") floor = e.t;
  }
  const start = Math.max(floor, goal.t - CLIP_BEFORE_SECONDS);
  return {
    goal,
    start,
    end: goal.t + CLIP_AFTER_SECONDS,
    slowFrom: Math.max(start, goal.t - SLOW_WINDOW_SECONDS),
    side: goal.side,
    goalX: goal.side === "home" ? PITCH_LENGTH : 0,
  };
}

/** Tekrarın gerçek süresi (sn, 1x hızda). */
export function clipRealDuration(c: GoalClip): number {
  return c.slowFrom - c.start + (c.end - c.slowFrom) / SLOW_RATE;
}

/** Gerçek süre (sn) → maç saati. Ağır çekim bölümünde saat yarım hızda ilerler. */
export function clipMatchTime(c: GoalClip, real: number): number {
  const normal = c.slowFrom - c.start;
  if (real <= normal) return c.start + Math.max(0, real);
  return Math.min(c.end, c.slowFrom + (real - normal) * SLOW_RATE);
}

/** Golü atanın konum dizisindeki yeri (taraf + yuva). Bulunamazsa null. */
export function scorerSlot(
  lineups: MatchLineups | null,
  events: MatchEvent[],
  goal: MatchEvent,
): { side: Side; slot: number } | null {
  const count = events.findIndex((e) => e.seq === goal.seq);
  const now = lineupsAt(lineups, events, count < 0 ? events.length : count);
  if (!now || !goal.playerId) return null;
  for (const side of ["home", "away"] as const) {
    const entry = now[side].find((p) => p.playerId === goal.playerId);
    if (entry) return { side, slot: entry.slot };
  }
  return null;
}

/** Havada giden toplar ve tepe yükseklikleri (metre). */
const ARC_PEAK: Partial<Record<MatchEvent["type"], number>> = {
  longBall: 7,
  cross: 4,
  corner: 5,
  freeKick: 2.5,
};
/** Kale yüksekliği 2,44 m; top direğin altından girer. */
const MAX_GOAL_HEIGHT = 2.2;

/**
 * Topun yüksekliği (metre). Motor yalnızca sahadaki yeri kaydettiği için olay türünden tahmin
 * edilir (Halit kararı, 2026-12-01): orta, uzun top, korner ve serbest vuruş yay çizer; şut
 * kaleye zorluğuna göre yüksekte girer (zor gol köşeye). Ötekiler yerde. Rastgelelik yoktur.
 */
export function ballHeight(events: MatchEvent[], t: number): number {
  let i = -1;
  for (let k = 0; k < events.length; k++) {
    if (events[k]!.t > t) break;
    i = k;
  }
  const e = events[i];
  const next = events[i + 1];
  if (!e || !next || next.t <= e.t) return 0;
  const s = Math.min(1, Math.max(0, (t - e.t) / (next.t - e.t)));
  const arc = (peak: number) => peak * 4 * s * (1 - s);
  if (e.type === "shot") {
    // Şutun kaleye vardığı yükseklik: golde zorluk yüksekse köşeye; kaçanda olay sırasından.
    const end =
      next.type === "goal"
        ? 0.3 + ((next.difficulty ?? 40) / 100) * (MAX_GOAL_HEIGHT - 0.3)
        : 1 + (e.seq % 3) * 0.4;
    const peak = 0.4 + (e.xg !== null ? (1 - e.xg) * 0.8 : 0.4);
    return Math.min(MAX_GOAL_HEIGHT, arc(peak) + end * s);
  }
  const peak = ARC_PEAK[e.type];
  return peak ? arc(peak) : 0;
}

/** Desimetre (motor) → metre, saha ortası sıfır. Three.js'te x uzunluk, z en, y yukarı. */
export const toWorld = (x: number, y: number): [number, number] => [
  (x - PITCH_LENGTH / 2) / 10,
  (y - PITCH_WIDTH / 2) / 10,
];

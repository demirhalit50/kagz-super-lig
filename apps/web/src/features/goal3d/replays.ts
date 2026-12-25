import type { MatchEvent, PositionFrame, Side } from "@kagz/shared";
import { trackOf } from "./play-track";

/**
 * Maç içindeki ağır çekim tekrarlar (Burak isteği, 2026-12-25). Oyun durmuşken 3D sahne geçmiş bir
 * anı yeniden çizer; maç saati, skor ve sesler akmaya devam eder. Golde iki açı: yandan yakın, sonra
 * kale arkasından. Kaçan fırsattan kazanılan kornerde top dikilirken o fırsat. Yalnızca maç
 * saatinden bulunur: herkes aynı anda aynı tekrarı görür. Süreler maç saniyesidir.
 */
export type ReplayAngle = "side" | "behind";
export interface Replay {
  /** Ekranda kaldığı süre. */
  from: number;
  until: number;
  /** Gösterilen an: `start` ile `end` arası, ağır çekim. */
  start: number;
  end: number;
  angle: ReplayAngle;
  kind: "goal" | "chance";
  side: Side;
}

/** Sevinç önce yaşanır, tekrar takım santraya dönerken gelir (golden santraya en az ~58 sn). */
const GOAL = { from: 31, turn: 45, until: 56 } as const;
const CHANCE_XG = 0.08;
/** Kornere bu kadar kala canlı görüntüye dönülür. */
const BACK = 7;

export function planReplays(
  events: readonly MatchEvent[],
  frames: PositionFrame[],
  interval: number,
): Replay[] {
  const found: Replay[] = [];
  events.forEach((e, i) => {
    if (e.type === "goal" && e.side) {
      const next = events.slice(i + 1).find((x) => x.type === "kickoff" || x.type === "halfTime");
      if (next && next.t < e.t + GOAL.until + 1) return;
      const goal = { kind: "goal" as const, side: e.side };
      found.push(
        {
          ...goal,
          from: e.t + GOAL.from,
          until: e.t + GOAL.turn,
          start: e.t - 2.7,
          end: e.t + 1,
          angle: "side",
        },
        {
          ...goal,
          from: e.t + GOAL.turn,
          until: e.t + GOAL.until,
          start: e.t - 1.3,
          end: e.t + 1.1,
          angle: "behind",
        },
      );
      return;
    }
    if (e.type !== "corner") return;
    const shot = events
      .slice(Math.max(0, i - 3), i)
      .find((x) => x.type === "shot" && x.side === e.side && (x.xg ?? 0) >= CHANCE_XG);
    if (!shot?.side || e.t - shot.t > 6) return;
    const kick = trackOf(frames, interval).corners.find(
      (c) => c.kick > e.t && c.kick < e.t + 40,
    )?.kick;
    if (kick === undefined || kick - BACK - e.t < 9) return;
    found.push({
      kind: "chance",
      side: shot.side,
      from: e.t + 1,
      until: kick - BACK,
      start: shot.t - 1,
      end: Math.min(e.t, shot.t + 1.6),
      angle: "side",
    });
  });
  return found;
}

/** `t` anında gösterilecek tekrar ve onun içindeki maç saati; yoksa boş. */
export function replayAt(replays: readonly Replay[], t: number) {
  const replay = replays.find((r) => t >= r.from && t < r.until);
  if (!replay) return undefined;
  // Vuruşa hızlı gelir, topun gidişi en yavaş; sonunda bir an durur.
  const u = Math.min(1, (t - replay.from) / (replay.until - replay.from) / 0.94);
  return { replay, t: replay.start + (replay.end - replay.start) * u };
}

/** Tekrar kamerası (dünya, m). `side`: atağın yanından, yerden biraz yukarıda; `behind`: filenin ardından. */
export function replayView(
  angle: ReplayAngle,
  ball: { x: number; y: number; z: number },
): { pos: [number, number, number]; look: [number, number, number]; fov: number } {
  const goal = ball.x < 0 ? -1 : 1;
  if (angle === "behind")
    return {
      pos: [goal * 60.5, 3.6, ball.z * 0.25 + 3.5],
      look: [ball.x * 0.72 + goal * 52.5 * 0.28, 0.9 + ball.y * 0.45, ball.z * 0.8],
      fov: 38,
    };
  return {
    pos: [goal * 36.5, 2.7, 17.5],
    look: [ball.x * 0.7 + goal * 52.5 * 0.3, 0.9 + ball.y * 0.4, ball.z * 0.7],
    fov: 33,
  };
}

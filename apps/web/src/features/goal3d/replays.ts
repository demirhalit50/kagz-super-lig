import {
  PITCH_LENGTH,
  PITCH_WIDTH,
  type MatchEvent,
  type PositionFrame,
  type Side,
} from "@kagz/shared";
import { playFrame, trackOf } from "./play-track";

/**
 * Maç içindeki ağır çekim tekrarlar (Burak isteği, 2026-12-25). Oyun durmuşken 3D sahne geçmiş bir
 * anı yeniden çizer; maç saati, skor ve sesler akmaya devam eder. Golde iki açı: vuranın omzundan,
 * sonra kale arkasından. Kaçan fırsattan kazanılan kornerde top dikilirken o fırsat. Yalnızca maç
 * saatinden bulunur: herkes aynı anda aynı tekrarı görür. Süreler maç saniyesidir.
 */
export type ReplayAngle = "shooter" | "behind";
export interface Replay {
  /** Ekranda kaldığı süre. */
  from: number;
  until: number;
  /** Gösterilen an: `start` ile `end` arası, ağır çekim. */
  start: number;
  end: number;
  angle: ReplayAngle;
  kind: "goal" | "chance";
  goalTime?: number;
  /** Vuruşun yapıldığı yer (kayıt, dm). */
  x: number;
  y: number;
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
  const spot = (t: number) => {
    const [x, y] = playFrame(frames, t, interval)?.ball ?? [PITCH_LENGTH / 2, PITCH_WIDTH / 2];
    return { x, y };
  };
  events.forEach((e, i) => {
    if (e.type === "goal" && e.side) {
      const next = events.slice(i + 1).find((x) => x.type === "kickoff" || x.type === "halfTime");
      if (next && next.t < e.t + GOAL.until + 1) return;
      const shot = events
        .slice(Math.max(0, i - 4), i)
        .filter((x) => x.type === "shot" && x.side === e.side && e.t - x.t < 4)
        .at(-1);
      const goal = {
        kind: "goal" as const,
        goalTime: e.t,
        side: e.side,
        ...spot(shot?.t ?? e.t - 1),
      };
      found.push(
        {
          ...goal,
          from: e.t + GOAL.from,
          until: e.t + GOAL.turn,
          start: Math.max(0, e.t - 3.05),
          end: e.t + 1.5,
          angle: "shooter",
        },
        {
          ...goal,
          from: e.t + GOAL.turn,
          until: e.t + GOAL.until,
          start: Math.max(0, e.t - 1.96),
          end: e.t + 1.62,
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
      ...spot(shot.t),
      from: e.t + 1,
      until: kick - BACK,
      start: shot.t - 1,
      end: Math.min(e.t, shot.t + 1.6),
      angle: "shooter",
    });
  });
  return found;
}

/** `t` anında gösterilecek tekrar ve onun içindeki maç saati; yoksa boş. */
export function replayAt(replays: readonly Replay[], t: number) {
  const replay = replays.find((r) => t >= r.from && t < r.until);
  if (!replay) return undefined;
  // Her açı kendi süresini kullanır. Son karede saati dondurma.
  const u = Math.min(1, (t - replay.from) / (replay.until - replay.from));
  return { replay, t: replay.start + (replay.end - replay.start) * u };
}

export interface ReplayCamera {
  angle: ReplayAngle;
  /** Vuruşun dünyadaki yeri (m). */
  x: number;
  z: number;
}

/** Devre değişince saha döner: vuruşun yeri de çizilen sahaya çevrilir. */
export function replayCamera(r: Replay, swapped: boolean): ReplayCamera {
  const sign = swapped ? -1 : 1;
  return {
    angle: r.angle,
    x: (sign * (r.x - PITCH_LENGTH / 2)) / 10,
    z: (sign * (r.y - PITCH_WIDTH / 2)) / 10,
  };
}

/**
 * Tekrar kamerası (dünya, m). `shooter`: vuranın omzunun arkasından, topla kaleye yakınlaşır;
 * `behind`: filenin ardından, top kameraya doğru gelir.
 */
export function replayView(
  { angle, x, z }: ReplayCamera,
  ball: { x: number; y: number; z: number },
): { pos: [number, number, number]; look: [number, number, number]; fov: number } {
  const goal = x < 0 ? -1 : 1;
  if (angle === "behind")
    return {
      pos: [goal * 60.5, 3.6, ball.z * 0.25 + 3.5],
      look: [ball.x * 0.72 + goal * 52.5 * 0.28, 0.9 + ball.y * 0.45, ball.z * 0.8],
      fov: 38,
    };
  const dx = goal * 52.5 - x;
  const reach = Math.max(1, Math.hypot(dx, z));
  const [ux, uz] = [dx / reach, -z / reach];
  // Kamera orta sahaya bakan omuzda: köşeden vurulsa da saha dışına çıkmaz.
  const hand = (z > 0 ? 1 : -1) * goal;
  const flown = Math.max(0, Math.min(1, ((ball.x - x) * ux + (ball.z - z) * uz) / reach));
  // Vuruştan önce top nerede olursa olsun kamera vuranı tutar.
  const near = flown * flown * (3 - 2 * flown);
  const mix = (a: number, b: number) => a + (b - a) * near;
  return {
    pos: [x - ux * 7.5 + uz * hand * 3.2, 2.3, z - uz * 7.5 - ux * hand * 3.2],
    look: [
      mix(x + ux * 3, ball.x * 0.8 + goal * 52.5 * 0.2),
      mix(1.1, 0.8 + ball.y * 0.5),
      mix(z + uz * 3, ball.z * 0.85),
    ],
    fov: mix(44, Math.max(19, Math.min(38, 560 / (reach + 8)))),
  };
}

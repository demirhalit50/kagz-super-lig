import {
  PITCH_LENGTH as L,
  PITCH_WIDTH as W,
  matchPeriods,
  type MatchDetail,
  type MatchReplay,
} from "@kagz/shared";
import { ACTION_LEAD, shotPosition, toWorld } from "../goal3d/clip";
import { motionWindow } from "../goal3d/motion";
import { playFrame } from "../goal3d/play-track";
import { frameTime } from "./replay";

export type ContactInput = Pick<MatchDetail, "events" | "lineups"> &
  Pick<MatchReplay, "frames" | "frameInterval">;
export type ShotContact = { x: number; y: number; t: number };

// Aynı yayın penceresini, temas saatini ve yatay top yolunu kullan.
// Koordinatlar devre değişiminden bağımsız olarak ev sahibi sağa hücum edecek biçimde.
export function shotContacts({ events, lineups, frames, frameInterval }: ContactInput) {
  const points = new Map<number, ShotContact>();
  const dt = frameInterval ?? 0.5;
  if (!lineups || frames.length < 3 || !(dt > 0)) return points;
  const periods = matchPeriods(events);
  for (const e of events) {
    if (e.type !== "shot" || !e.side || e.xg === null || e.t > (frames.length - 1) * dt) continue;
    const { actions, cover } = motionWindow(events, lineups, frames, dt, Math.floor(e.t), false);
    const kick = actions.find(
      (a) =>
        a.variant === e.seq &&
        a.side === e.side &&
        ["strike", "header", "volley", "bicycle", "kickLong", "penaltyKick"].includes(a.kind),
    );
    if (!kick) continue;
    const t = kick.drive?.release ?? kick.air?.release ?? kick.t + ACTION_LEAD[kick.kind];
    if (!Number.isFinite(t) || t < 0 || t > (frames.length - 1) * dt) continue;
    const f = playFrame(frames, frameTime(t, periods, dt), dt);
    if (!f) continue;
    const [bx, bz] = shotPosition(actions, t, ...toWorld(...cover(f, t, false).ball));
    const x = L / 2 + 10 * bx,
      y = W / 2 + 10 * bz;
    if (x >= 0 && x <= L && y >= 0 && y <= W) points.set(e.seq, { x, y, t });
  }
  return points;
}

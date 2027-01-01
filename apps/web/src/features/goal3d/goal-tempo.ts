import { clipMatchTime, clipRealDuration, type ClipWindow } from "./clip";

// Yalnızca oynatma saati. Olaylar, fizikteki adım ve çizgi geçişi değişmez.
// Kübik geçişin en büyük türevi 1,5. En düşük hız 1 - 1,5 * 0,068 / 0,65.
const WINDOW = 0.65;
const EXTRA = 0.068;
const BEFORE = 0.25;
export function replayDuration(clip: ClipWindow, goal: number | null) {
  if (goal === null) return clipRealDuration(clip);
  if (clip.end - clip.start < WINDOW) return clip.end - clip.start;
  return clip.end - clip.start + EXTRA;
}
export function replayClock(clip: ClipWindow, real: number, goal: number | null) {
  if (goal === null) {
    const t = clipMatchTime(clip, real);
    return { t, slow: t >= clip.slowFrom && t < (clip.slowTo ?? clip.end) };
  }
  const at = clip.start + Math.max(0, real);
  if (clip.end - clip.start < WINDOW) return { t: Math.min(at, clip.end), slow: false };
  const start = Math.max(clip.start, Math.min(goal - BEFORE, clip.end - WINDOW));
  const u = Math.max(0, Math.min(1, (at - start) / WINDOW));
  return { t: Math.min(clip.end, at - EXTRA * u * u * (3 - 2 * u)), slow: u > 0 && u < 1 };
}

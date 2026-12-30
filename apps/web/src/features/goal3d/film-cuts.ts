import { TALK_LENGTH } from "./interview";
import type { MatchEvent } from "@kagz/shared";
export type Cut = {
  kind: "entry" | "kickoff" | "goal" | "save" | "shot" | "replay" | "final" | "fans" | "interview";
  start: number;
  duration: number;
  rate: number;
  event?: MatchEvent;
};
export function highlights(
  events: readonly MatchEvent[],
  recorded: number,
  interviewStart?: number,
): Cut[] {
  const end = events.find((e) => e.type === "fullTime")?.t;
  if (!end || recorded + 0.01 < end) return [];
  const cuts: Cut[] = [
    { kind: "entry", start: 0, duration: 6, rate: 1 },
    { kind: "kickoff", start: 0, duration: Math.min(2, end), rate: 1 },
  ];
  const goals = events.filter((e) => e.type === "goal" && e.t <= end);
  const saves = events.filter(
    (e) => e.type === "save" && e.t <= end && goals.every((g) => Math.abs(g.t - e.t) > 6),
  );
  const others = saves.length
    ? saves
    : events.filter(
        (e) => e.type === "shot" && e.t <= end && goals.every((g) => Math.abs(g.t - e.t) > 6),
      );
  const moments = [
    ...goals,
    ...others.sort((a, b) => (b.xg ?? 0) - (a.xg ?? 0) || a.t - b.t).slice(0, 2),
  ].sort((a, b) => a.t - b.t);
  let last = 0;
  for (const e of moments) {
    const goal = e.type === "goal";
    const start = Math.max(last, e.t - (goal ? 4 : 3));
    const stop = Math.min(end, e.t + (goal ? 1.7 : 1));
    if (stop <= start) continue;
    cuts.push({
      kind: goal ? "goal" : e.type === "save" ? "save" : "shot",
      start,
      duration: stop - start,
      rate: 1,
      event: e,
    });
    if (goal && e.t >= 1.4)
      cuts.push({
        kind: "replay",
        start: e.t - 1.4,
        duration: Math.min(4, (end - e.t + 1.4) * 2),
        rate: 0.5,
        event: e,
      });
    last = stop;
  }
  cuts.push({ kind: "final", start: end, duration: 3, rate: 1 });
  // Düdükten sonra iki tribün ve son yakın plan. Skor son olayda sabit.
  cuts.push({ kind: "fans", start: end + 26, duration: 10, rate: 2.8 });
  if (interviewStart !== undefined)
    cuts.push({ kind: "interview", start: interviewStart, duration: TALK_LENGTH / 3, rate: 3 });
  return cuts;
}
export function atTime(cuts: readonly Cut[], elapsed: number) {
  for (const cut of cuts) {
    if (elapsed < cut.duration) return { cut, t: cut.start + Math.max(0, elapsed) * cut.rate };
    elapsed -= cut.duration;
  }
}

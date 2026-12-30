import type { Interview } from "../goal3d/interview";
import { useEffect, useRef, useState } from "react";
import { atTime, type Cut } from "../goal3d/film-cuts";
import { replayStepper } from "../goal3d/replay-step";
import type { MatchEvent, MatchLineups, PositionFrame } from "@kagz/shared";
import { matchPeriods } from "@kagz/shared";
import { motionWindow } from "../goal3d/motion";
import type { ClipAction } from "../goal3d/clip";
import type { GoalScene } from "../goal3d/scene";
import { playFrame } from "../goal3d/play-track";
import { planReplays, replayCamera } from "../goal3d/replays";
import {
  eventCountAt,
  lineupsAt,
  sentOffIds,
  mirrorFrame,
  sidesSwapped,
  ballCarrier,
  frameTime,
} from "./replay";

interface Props {
  interview?: Interview;
  scene: GoalScene;
  cuts: Cut[];
  events: MatchEvent[];
  frames: PositionFrame[];
  interval: number;
  initial: MatchLineups;
  actions: ClipAction[];
  close: () => void;
  names: [string, string];
  onFail: () => void;
}
export function MatchFilm({
  interview,
  scene,
  cuts,
  events,
  frames,
  interval,
  initial,
  actions,
  close,
  names,
  onFail,
}: Props) {
  const duration = cuts.reduce((n, c) => n + c.duration, 0);
  const cursor = useRef(0);
  const paused = useRef(false);
  const [playing, play] = useState(true);
  const [elapsed, show] = useState(0);
  useEffect(() => {
    const periods = matchPeriods(events);
    const replays = planReplays(events, frames, interval);
    const advance = replayStepper();
    const resetClock = () => advance(performance.now(), false);
    document.addEventListener("visibilitychange", resetClock);
    let raf = 0,
      previous: Cut | undefined,
      second = -1,
      last = -1,
      shown = -1;
    let windowPlan: ReturnType<typeof motionWindow> | undefined;
    let count = -1,
      lineups: MatchLineups | null = initial,
      sentOff: ReadonlySet<string> = new Set();
    const draw = (now: number) => {
      const delta = advance(now, !paused.current && !document.hidden);
      const elapsed = (cursor.current = Math.min(duration, cursor.current + delta));
      if (document.hidden || last === elapsed) {
        raf = requestAnimationFrame(draw);
        return;
      }
      const sample = atTime(cuts, Math.min(elapsed, duration - 0.0001));
      if (!sample) return;
      const { cut, t } = sample;
      const swapped = sidesSwapped(t, periods);
      const snap = cut !== previous || elapsed < last || elapsed - last > 0.2;
      try {
        if (snap || second !== Math.floor(t) || !windowPlan) {
          second = Math.floor(t);
          windowPlan = motionWindow(events, initial, frames, interval, second, swapped);
          actions.splice(0, actions.length, ...windowPlan.actions);
        }
        const next = eventCountAt(events, t);
        if (next !== count) {
          count = next;
          lineups = lineupsAt(initial, events, count);
          sentOff = sentOffIds(events, count);
        }
        const f = playFrame(frames, frameTime(t, periods, interval), interval);
        if (!f) throw Error("Eksik kayıt");
        const frame = windowPlan.cover(swapped ? mirrorFrame(f) : f, t, swapped);
        const angle =
          cut.kind === "replay"
            ? replays.find((r) => r.goalTime === cut.event?.t && r.angle === "behind")
            : undefined;
        scene.render({
          interview: cut.kind === "interview" ? interview : undefined,
          t,
          frame,
          swapped,
          snap,
          cameraCut: snap,
          mode: cut.kind === "final" ? "wide" : "broadcast",
          walkout: cut.kind === "entry" ? t : undefined,
          replay: angle && replayCamera(angle, swapped),
          contacts: windowPlan.contacts,
          ballHeight: windowPlan.height(t, frame),
          movement: { frames, interval, lineups, events, sentOff },
          live: {
            lineups,
            sentOff,
            carrier: ballCarrier(events, count, lineups),
            cheerT: cut.kind === "goal" && cut.event && t >= cut.event.t ? cut.event.t : null,
            cheerSide: cut.event?.side ?? null,
          },
        });
      } catch {
        onFail();
        return;
      }
      previous = cut;
      last = elapsed;
      if (snap || elapsed - shown >= 0.1 || elapsed >= duration) {
        shown = elapsed;
        show(elapsed);
      }
      if (elapsed >= duration) {
        paused.current = true;
        play(false);
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      document.removeEventListener("visibilitychange", resetClock);
      cancelAnimationFrame(raf);
    };
  }, [scene, interview, cuts, duration, events, frames, interval, initial, actions, onFail]);
  const sample = atTime(cuts, elapsed);
  const kind = sample?.cut.kind ?? "final";
  const goal = sample?.cut.event;
  const scorer =
    goal?.side && goal.type === "goal" && sample && (sample.t >= goal.t || kind === "replay")
      ? lineupsAt(initial, events, eventCountAt(events, goal.t))?.[goal.side].find(
          (p) => p.playerId === goal.playerId,
        )
      : undefined;
  const score = [0, 0];
  const until = (kind === "replay" ? sample?.cut.event?.t : sample?.t) ?? Infinity;
  for (const e of events)
    if (e.type === "goal" && e.side && e.t <= until) {
      const i = e.side === "home" ? 0 : 1;
      score[i] = (score[i] ?? 0) + 1;
    }
  return (
    <div className="absolute inset-0 flex flex-col justify-between p-2 text-xs">
      <div className="flex justify-between gap-2">
        <div className="rounded bg-slate-950/90 p-2">
          {names[0]} {score.join(" – ")} {names[1]} ·{" "}
          {kind === "entry"
            ? "Sahaya çıkış"
            : kind === "final"
              ? "Maç sonu"
              : kind === "interview"
                ? "Saha içi röportaj"
                : kind === "fans"
                  ? "Tribün selamı"
                  : kind === "replay"
                    ? "Tekrar • 0,5×"
                    : sample?.cut.event
                      ? sample.cut.event.minute + "′"
                      : "Başlama vuruşu"}
        </div>
        {scorer && (
          <div className="rounded bg-teal-950/90 p-2 text-teal-200">GOL · {scorer.name}</div>
        )}
        <button className="rounded bg-black/80 px-3" onClick={close}>
          Kapat
        </button>
      </div>
      {kind === "entry" && (
        <div className="flex min-h-0 justify-between overflow-auto text-[clamp(8px,1.2vw,14px)]">
          {(["home", "away"] as const).map((side) => (
            <div key={side} className="h-fit rounded bg-slate-950/80 p-1 leading-tight">
              {initial[side].map((p) => (
                <div key={p.playerId}>
                  {p.shirtNumber} {p.name}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
      <div className="flex items-center gap-2 rounded bg-slate-950/80 p-2">
        <button
          onClick={() => {
            if (cursor.current >= duration) cursor.current = 0;
            paused.current = !paused.current;
            play(!paused.current);
          }}
        >
          {playing ? "Durdur" : elapsed >= duration ? "Baştan" : "Oynat"}
        </button>
        <input
          className="min-w-0 flex-1"
          type="range"
          aria-label="Özet süresi"
          min={0}
          max={duration}
          step={0.01}
          value={elapsed}
          onChange={(e) => {
            cursor.current = Number(e.target.value);
            show(cursor.current);
          }}
        />
        {Math.floor(elapsed)} / {Math.ceil(duration)} sn
      </div>
    </div>
  );
}

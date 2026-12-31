import { OPENING, LINEUP_AT, openingFrame } from "./opening-trial";
import {
  FRAME_INTERVAL_SECONDS as interval,
  PITCH_LENGTH,
  PITCH_WIDTH,
  type MatchEvent,
  matchPeriods,
  matchClock,
  type MatchLineups,
} from "@kagz/shared";
import { trialBoard } from "./trial-board";
import type { TrialPlan, TrialVersion } from "@/mocks/trial";
import { trialData } from "./trial-data";
import { trialMotion, trialApproach } from "./trial-motion";
import { loadGoalAssets } from "./assets";
import { createGoalScene, type RenderState } from "./scene";
import { describePlay, playFrame } from "./play-track";
import { motionWindow } from "./motion";
import type { ClipAction } from "./clip";
import {
  eventCountAt,
  lineupsAt,
  sentOffIds,
  mirrorFrame,
  sidesSwapped,
  ballCarrier,
  frameTime,
} from "../match/replay";

export type TrialMode = "broadcast" | "stand" | "homeBench" | "wide" | "boots";
// Kadro değişikliğinde yeni oyuncuyu çıkanın yuvasından ölç.
export function trialShots(events: MatchEvent[], initial?: MatchLineups) {
  return events.flatMap((e, index) => {
    if (e.type !== "shot" || !e.side || !e.snapshot) return [];
    if (!initial && e.shotKind !== "foot") return [];
    const f = e.snapshot;
    const lineup = initial ? lineupsAt(initial, events, index) : null;
    const slot = lineup?.[e.side].find((p) => p.playerId === e.playerId)?.slot;
    const coords = f[e.side];
    const home = e.side === "home";
    const gx = home ? PITCH_LENGTH : 0;
    const [x, y] = f.ball;
    const keeper = (home ? f.away : f.home)[0];
    const distance = Math.hypot(gx - x, PITCH_WIDTH / 2 - y) / 10;
    return [
      {
        t: e.t,
        side: e.side,
        minute: e.minute,
        added: e.added,
        distance,
        kind: e.shotKind,
        height: (f.ballHeight ?? 0) / 10,
        gap:
          slot === undefined
            ? undefined
            : Math.hypot(x - coords[2 * slot]!, y - coords[2 * slot + 1]!) / 10,
        depth:
          keeper === undefined || keeper < 0 || keeper > PITCH_LENGTH
            ? undefined
            : Math.abs(keeper - gx) / 10,
        xg: e.xg,
      },
    ];
  });
}

export function frameStats(gaps: number[]) {
  const sorted = [...gaps].sort((a, b) => a - b);
  const total = gaps.reduce((a, b) => a + b, 0);
  return {
    fps: total ? (1000 * gaps.length) / total : 0,
    p95: sorted[Math.ceil(sorted.length * 0.95) - 1] ?? 0,
  };
}

export async function prepareTrial(
  canvas: HTMLCanvasElement,
  closed: () => boolean,
  board = false,
  version: TrialVersion = "v54",
  scenario: TrialPlan = "balanced",
  signal?: AbortSignal,
) {
  const tactical = version !== "classic";
  const preciseFeet = version === "v59" || version === "v60";
  const dynamics = version === "v58" || preciseFeet;
  // Bir saniye sekme ve en fazla 1,5 saniye fiziksel temas bekleme süresi.
  const reboundWindow = dynamics ? 2.5 : 2;
  const showContact = dynamics || version === "v55" || version === "v56" || version === "v57";
  const kinds = ["dribble", "cross", "shot", "pass", "tackle", "goal", "save", "freeKick"];
  const gl = board
    ? null
    : (canvas.getContext("webgl2", { antialias: true }) ??
      canvas.getContext("webgl2", { antialias: false }));
  if (!board && !gl) throw Error("Tarayıcı WebGL 2 oturumu açamadı.");
  const [assets, data] = await Promise.all([
    board ? null : loadGoalAssets(),
    trialData(version, scenario, signal),
  ]);
  if (!data) return;
  if (closed()) return;
  if (!board && !assets?.player) throw Error("3D oyuncu modeli yüklenemedi.");
  const { frames, events, lineups: initial, adjustments } = data;
  describePlay(frames, events, initial, true);
  const move = tactical ? trialMotion(frames, interval, events, dynamics) : null;
  const periods = matchPeriods(events);
  const goals = events.filter((e) => e.type === "goal");
  const end = (frames.length - 1) * interval;
  const actions: ClipAction[] = [];
  const lowPower =
    (navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency <= 6) ||
    (window.matchMedia("(pointer: coarse)").matches && Math.min(innerWidth, innerHeight) <= 768);
  const scene = !assets
    ? trialBoard(canvas, actions)
    : createGoalScene(
        canvas,
        {
          home: { primary: "#0957bf", secondary: "#ffffff" },
          away: { primary: "#f15217", secondary: "#131925" },
          teamNames: { home: "BOĞAZ", away: "ANADOLU" },
          continuous: true,
          preciseFeet,
          lowPower,
          goalX: 1050,
          scorer: null,
          lineup: initial,
          actions,
        },
        assets,
      );
  let last = -Infinity,
    count = -1,
    previousMode: TrialMode | undefined;
  let plan: ReturnType<typeof motionWindow> | undefined;
  let lineups: MatchLineups | null = initial,
    sentOff: ReadonlySet<string> = new Set();
  return {
    end,
    goals,
    review: {
      contactAt(t: number) {
        const e = events.find((item) => item.t === t && ["shot", "pass"].includes(item.type));
        if (!e) return t;
        const swapped = sidesSwapped(t, periods);
        const window = motionWindow(
          events,
          initial,
          frames,
          interval,
          Math.floor(t),
          swapped,
          reboundWindow,
        );
        const a = window.actions.find((action) => action.variant === e.seq && action.slot > 0);
        return a?.drive?.release ?? a?.preparation?.release ?? a?.passLane?.start ?? t;
      },
      adjustments,
      shots: trialShots(events, showContact ? initial : undefined),
      half: events.find((e) => e.type === "halfTime")?.t ?? Infinity,
      xg: events.reduce((sum, e) => (e.type === "shot" ? sum + (e.xg ?? 0) : sum), 0),
      marks: events.flatMap((e, i) => {
        if (!kinds.includes(e.type)) return [];
        const mark = { t: e.t, kind: e.type, side: e.side };
        const prev = events[i - 1];
        if (e.type === "shot" && prev?.type === "save" && e.t - prev.t <= reboundWindow)
          return [mark, { ...mark, kind: "rebound" }];
        return [mark];
      }),
    },
    scene,
    draw(t: number, mode: TrialMode, jump: boolean) {
      if (t < 0) {
        const time = t + OPENING;
        const lineup = time >= LINEUP_AT;
        const cut =
          jump || last > t || !Number.isFinite(last) || (lineup && last + OPENING < LINEUP_AT);
        scene.render({
          t: time,
          mode: "broadcast",
          snap: cut,
          walkout: time,
          ceremony: lineup,
          frame: openingFrame(time),
          ballHeight: 0,
          live: {
            lineups: initial,
            sentOff: new Set(),
            carrier: null,
            cheerT: null,
            cheerSide: null,
          },
        });
        last = t;
        previousMode = undefined;
        return { home: 0, away: 0, clock: lineup ? "Seremoni" : "Sahaya çıkış" };
      }
      const swapped = sidesSwapped(t, periods);
      const snap =
        jump || last < 0 || t < last || t - last > 0.5 || swapped !== sidesSwapped(last, periods);
      if (!plan || snap || Math.floor(last) !== Math.floor(t)) {
        plan = motionWindow(
          events,
          initial,
          frames,
          interval,
          Math.floor(t),
          swapped,
          reboundWindow,
        );
        if (tactical) trialApproach(plan.actions, frames, interval, swapped, dynamics);
        actions.splice(0, actions.length, ...plan.actions);
      }
      const next = eventCountAt(events, t);
      if (next !== count) {
        count = next;
        lineups = lineupsAt(initial, events, count);
        sentOff = sentOffIds(events, count);
      }
      const f = playFrame(frames, frameTime(t, periods, interval), interval);
      if (!f) throw Error("Maç karesi bulunamadı.");
      move?.(f, frameTime(t, periods, interval));
      const frame = plan.cover(swapped ? mirrorFrame(f) : f, t, swapped);
      const scored = goals.filter((e) => e.t <= t);
      const goal = scored.at(-1);
      const state: RenderState = {
        frame,
        t,
        mode: mode === "boots" ? "close" : mode,
        boots: mode === "boots",
        snap,
        cameraCut: previousMode !== mode,
        swapped,
        contacts: plan.contacts,
        ballHeight: plan.height(t, frame),
        movement: { frames, interval, lineups, events, sentOff },
        live: {
          lineups,
          sentOff,
          carrier: ballCarrier(events, count, lineups),
          cheerT: goal?.t ?? null,
          cheerSide: goal?.side ?? null,
        },
      };
      scene.render(state);
      previousMode = mode;
      last = t;
      const home = scored.filter((e) => e.side === "home").length;
      const clock = matchClock(t, periods);
      return {
        home,
        away: scored.length - home,
        clock: clock.added
          ? clock.minute + "+" + clock.added + "′"
          : Math.floor(clock.seconds / 60) +
            ":" +
            String(Math.floor(clock.seconds % 60)).padStart(2, "0"),
      };
    },
  };
}

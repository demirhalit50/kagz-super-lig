import { watchMatchSize } from "../goal3d/display";
import { startPitchRenderer, type PitchRenderer } from "./pitch-renderer";
import { Link, useParams } from "react-router";
import { highlights3dLink, highlightMoments } from "../goal3d/highlights";
import { useSponsors } from "@/hooks/queries";
import { interviewFor, TALK_LENGTH } from "../goal3d/interview";
import { MatchFilm } from "./MatchFilm";
import { highlights } from "../goal3d/film-cuts";
import { GoalMap } from "./AttackBoard";
import {
  matchPeriods,
  PITCH_LENGTH,
  PITCH_WIDTH,
  type MatchEvent,
  type ConditionSample,
  type MatchDecor,
  type MatchLineups,
  type PositionFrame,
  type Side,
} from "@kagz/shared";
import { Video } from "lucide-react";
import {
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { motionWindow } from "../goal3d/motion";
import type { ClipAction } from "../goal3d/clip";
import { fromDesign } from "../goal3d/kit";
import { MatchAtmosphereContext } from "../goal3d/match-weather";
import { MatchMascotsContext } from "../goal3d/mascot-context";
import type { GoalScene, RenderState } from "../goal3d/scene";

import { FINALE_SECONDS } from "../goal3d/finale";
import { planReplays, replayAt, replayCamera } from "../goal3d/replays";
import { useFinaleClock } from "./finale";
import { eventCountAt } from "./replay";
import { KitColorsContext, KitCrestsContext, WornKitsContext, type PitchSlot } from "./Pitch";

const angles = {
  broadcast: "Yayın",
  wide: "Geniş",
  close: "Yakın",
  stand: "Tribün",
  homeBench: "Kulübe • Ev",
  awayBench: "Kulübe • Dep",
};
type Angle = keyof typeof angles;

interface Props {
  homeClubId?: string;
  awayClubId?: string;
  homeName?: string;
  awayName?: string;
  frame: PositionFrame;
  frames: PositionFrame[];
  interval: number;
  t: number;
  swapped: boolean;
  events: MatchEvent[];
  initial: MatchLineups | null;
  lineups: MatchLineups | null;
  condition?: ConditionSample | null;
  carrier: PitchSlot | null;
  sentOff: ReadonlySet<string>;
  onPick: (slot: PitchSlot, portrait?: string) => void;
  onFail: () => void;
  loadingField?: ReactNode;
  /**
   * Maçın donmuş stadyum süsleri (GAME_DESIGN › Kara market: stadyum süsleri). 3D çizimi
   * Burak'ın `goal3d`'sindedir; sahne `decor` seçeneğini alınca buradan iletilir (ROADMAP @3D).
   */
  decor?: MatchDecor | null;
}

export function MatchPitch3D(props: Props) {
  return props.homeClubId || props.awayClubId ? (
    <SponsoredPitch {...props} />
  ) : (
    <PitchView {...props} />
  );
}

function SponsoredPitch(props: Props) {
  const sponsors = useSponsors();
  const { homeClubId, awayClubId } = props;
  return (
    <PitchView
      {...props}
      homeBrand={homeClubId ? sponsors.get(homeClubId)?.brand : undefined}
      awayBrand={awayClubId ? sponsors.get(awayClubId)?.brand : undefined}
    />
  );
}

function PitchView({
  homeBrand,
  awayBrand,
  frame: recorded,
  homeName,
  awayName,
  frames,
  interval,
  t: matchClock,
  swapped,
  events,
  initial,
  lineups,
  condition,
  carrier,
  sentOff,
  onPick,
  onFail,
  loadingField,
}: Props & { homeBrand?: string; awayBrand?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<GoalScene | null>(null);
  const mounted = useRef<HTMLCanvasElement | null>(null);
  const [backend, setBackend] = useState<PitchRenderer>("webgl");
  const attemptRef = useRef<ReturnType<typeof startPitchRenderer> | null>(null);
  const cpu = backend === "cpu";
  const recovery = backend === "recovery";
  const { fixtureId } = useParams();
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState<Angle>("broadcast");
  const worn = useContext(WornKitsContext);
  const { home: homeColor, away: awayColor } = useContext(KitColorsContext);
  const crests = useContext(KitCrestsContext);
  const atmosphere = useContext(MatchAtmosphereContext);
  const mascots = useContext(MatchMascotsContext);
  const home = worn?.home,
    away = worn?.away;
  const kits = useMemo(() => {
    const colors = { home: homeColor, away: awayColor };
    const kit = (side: Side) => {
      const design = side === "home" ? home : away;
      const crest = crests[side];
      if (design && !colors[side]) return { ...fromDesign(design), ...(crest ? { crest } : {}) };
      return {
        primary: colors[side] ?? (side === "home" ? "#3b82f6" : "#f97316"),
        secondary: "#ffffff",
        numberColor: "#ffffff",
        ...(crest ? { crest } : {}),
      };
    };
    return {
      home: { ...kit("home"), sponsor: homeBrand },
      away: { ...kit("away"), sponsor: awayBrand },
    };
  }, [home, away, homeColor, awayColor, crests, homeBrand, awayBrand]);
  const currentLineup = useRef(lineups);
  useLayoutEffect(() => {
    currentLineup.current = lineups;
  }, [lineups]);
  const actions = useRef<ClipAction[]>([]);
  const last = useRef<{ mode: Angle; t: number; swapped: boolean } | null>(null);
  // Son düdükten sonra 3D sahne sürer: kutlama ve tokalaşma (goal3d/finale.ts).
  const end = useMemo(() => {
    const over = events.filter((e) => e.type === "fullTime").at(-1)?.t;
    return over !== undefined && (frames.length - 1) * interval >= over - interval ? over : null;
  }, [events, frames, interval]);
  const [hasModel, setHasModel] = useState(false);
  const [film, setFilm] = useState(false);
  const finished = end !== null && matchClock >= end;
  const interview = useMemo(
    () => (finished && hasModel ? interviewFor(events, initial) : undefined),
    [finished, hasModel, events, initial],
  );
  const cuts = useMemo(
    () =>
      finished && initial
        ? highlights(events, (frames.length - 1) * interval, interview?.start)
        : [],
    [finished, initial, events, frames, interval, interview],
  );
  const hasSummary = useMemo(
    () => finished && highlightMoments(events).length > 0,
    [finished, events],
  );
  const screening = film && ready && cuts.length > 0;
  useEffect(() => {
    if (!cuts.length) setFilm(false);
  }, [cuts]);
  const live =
    matchClock +
    useFinaleClock(
      matchClock,
      ready && !screening ? end : null,
      FINALE_SECONDS + (interview && mode === "broadcast" ? TALK_LENGTH : 0),
    );
  // Oyun durmuşken ağır çekim tekrar: sahne geçmiş anı çizer, maç saati akar (goal3d/replays.ts).
  const replays = useMemo(
    () => (frames.length > 2 ? planReplays(events, frames, interval) : []),
    [events, frames, interval],
  );
  const again = mode === "broadcast" && ready ? replayAt(replays, live) : undefined;
  const t = again?.t ?? live;
  const replaying = again?.replay;
  const second = Math.floor(t);
  const motion = useMemo(
    () => motionWindow(events, initial, frames, interval, second, swapped),
    [events, initial, frames, interval, second, swapped],
  );
  // Top temastan temasa düz gider (goal3d/play-track.ts); 2D'nin yumuşatılmış karesi yalnızca yedek.
  const periods = useMemo(() => matchPeriods(events), [events]);
  const frame = useMemo(
    () => motion.frameAt(t, periods) ?? motion.cover(recorded, t, swapped),
    [motion, t, periods, recorded, swapped],
  );
  useLayoutEffect(() => {
    if (screening) return;
    actions.current.splice(0, actions.current.length, ...motion.actions);
  }, [motion, screening]);
  const goals = useMemo(() => events.filter((e) => e.type === "goal"), [events]);
  const lastGoal = goals[eventCountAt(goals, t) - 1];
  const cheerT = lastGoal?.t ?? null;
  const cheerSide = lastGoal?.side ?? null;
  useEffect(() => {
    const el = canvas.current!;
    let unwatch: (() => void) | undefined;
    setReady(false);
    const attempt = startPitchRenderer(el, backend, open, (next) => {
      if (!next) return onFail();
      setReady(false);
      setBackend(next);
    });
    attemptRef.current = attempt;
    function attach(view: GoalScene, model: boolean) {
      mounted.current = el;
      scene.current = view;
      const resize = () => {
        if (!attempt.active() || !el.clientWidth || !el.clientHeight) return;
        try {
          view.resize(el.clientWidth, el.clientHeight);
        } catch {
          attempt.fail();
          return;
        }
        last.current = null;
        redraw((n) => n + 1);
      };
      unwatch = watchMatchSize(el, resize);
      resize();
      attempt.ready();
      if (!attempt.active()) return;
      setHasModel(model && !cpu);
      setReady(true);
    }
    async function open() {
      // Grafik hızlandırması sınırlı masaüstlerinde de telefonun hafif sahnesiyle başla.
      // İkinci bir WebGL bağlamı açmadan aynı tuvalde devam et.
      const smallScreen =
        window.matchMedia?.("(pointer: coarse)")?.matches &&
        Math.min(window.innerWidth, window.innerHeight) <= 768;
      const limited = navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency <= 6;
      const lowPower = cpu || recovery || limited || !!smallScreen;
      const [{ createGoalScene }, { loadGoalAssets }, { prepareKits }, software] =
        await Promise.all([
          import("../goal3d/scene"),
          import("../goal3d/assets"),
          import("../goal3d/kit-ready"),
          cpu ? import("../goal3d/software-look") : undefined,
        ]);
      if (!attempt.active()) return;
      const [assets] = await Promise.all([
        loadGoalAssets(),
        prepareKits([kits.home, kits.away], lowPower),
      ]);
      if (!attempt.active()) return;
      if (cpu && !assets.player) return attempt.fail();
      const view = createGoalScene(
        el,
        {
          ...kits,
          teamNames: { home: homeName, away: awayName },
          lineup: currentLineup.current ?? undefined,
          lowPower,
          compatibility: recovery,
          onShaderFailure: attempt.fail,
          continuous: true,
          atmosphere,
          mascots,
          scorer: null,
          goalX: PITCH_LENGTH,
          actions: actions.current,
        },
        assets,
        ...(software ? ([software.softwareLook] as const) : []),
      );
      if (!attempt.active()) return view.dispose();
      attach(view, !!assets.player);
    }
    return () => {
      attemptRef.current = null;
      attempt.stop();
      unwatch?.();
      scene.current?.dispose();
      mounted.current = null;
      scene.current = null;
      last.current = null;
    };
  }, [kits, onFail, homeName, awayName, atmosphere, mascots, backend, cpu, recovery]);
  const [sizeVersion, redraw] = useState(0);
  useLayoutEffect(() => {
    if (!scene.current || !ready || screening || canvas.current !== mounted.current) return;
    const prev = last.current;
    const snap = !prev || prev.swapped !== swapped || Math.abs(t - prev.t) > 1;
    const state: RenderState = {
      interview,
      frame,
      t,
      mode,
      snap,
      cameraCut: prev?.mode !== mode,
      replay: replaying && replayCamera(replaying, swapped),
      ballHeight: motion.height(t, frame),
      contacts: motion.contacts,
      swapped,
      movement: { frames, interval, lineups, sentOff, events },
      live: { carrier: replaying ? null : carrier, lineups, sentOff, cheerT, cheerSide, condition },
    };
    try {
      scene.current.render(state);
      last.current = { mode, t, swapped };
    } catch {
      attemptRef.current?.fail();
    }
  }, [
    ready,
    screening,
    sizeVersion,
    backend,
    interview,
    events,
    frames,
    interval,
    condition,
    frame,
    t,
    mode,
    swapped,
    carrier,
    lineups,
    sentOff,
    cheerT,
    cheerSide,
    motion,
    replaying,
  ]);
  const selectPlayer = (slot: PitchSlot) => {
    const portrait = scene.current?.portrait?.(slot.side, slot.slot);
    if (portrait) onPick(slot, portrait);
    else onPick(slot);
  };
  const player = carrier && lineups?.[carrier.side][carrier.slot];
  return (
    <div className="@container/pitch relative aspect-video w-full overflow-hidden rounded-lg bg-[#07131e] text-white match-wide:absolute match-wide:inset-0 match-wide:h-full">
      <canvas
        key={backend}
        ref={canvas}
        aria-label={cpu ? "3D maç sahası · İşlemci" : "3D maç sahası"}
        className="block size-full"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const slot = scene.current?.pick(e.clientX - rect.left, e.clientY - rect.top);
          if (slot) selectPlayer(slot);
        }}
      />
      {recovery && ready && !screening && (
        <span className="pointer-events-none absolute bottom-12 left-2 z-10 rounded-lg bg-slate-950/85 px-2 py-1 text-xs text-white">
          WebGL 2 · Hafif
        </span>
      )}
      {cpu && ready && !screening && (
        <button
          type="button"
          className="absolute bottom-12 left-2 z-10 rounded-lg bg-slate-950/85 px-2 py-2 text-xs font-semibold text-white"
          onClick={() => setBackend("recovery")}
        >
          3D · İşlemci · Hafif WebGL dene
        </button>
      )}
      {!ready && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-950">
          {loadingField}
          <span
            role="status"
            className="pointer-events-none absolute top-2 rounded-md bg-slate-950/90 px-3 py-1 text-xs text-cyan-200"
          >
            {cpu
              ? "3D saha işlemcide hazırlanıyor…"
              : recovery
                ? "Hafif WebGL açılıyor…"
                : "3D saha hazırlanıyor…"}
          </span>
        </div>
      )}
      {screening && scene.current && initial && (
        <MatchFilm
          scene={scene.current}
          interview={interview}
          cuts={cuts}
          events={events}
          frames={frames}
          interval={interval}
          initial={initial}
          actions={actions.current}
          names={[homeName ?? "Ev", awayName ?? "Dep"]}
          close={() => {
            last.current = null;
            setFilm(false);
          }}
          onFail={onFail}
        />
      )}
      {!screening && (
        <>
          {ready && cuts.length > 0 && (
            <div className="absolute left-1/2 bottom-3 z-10 flex -translate-x-1/2 gap-2 whitespace-nowrap">
              {fixtureId && hasSummary && (
                <Link
                  className="rounded-lg bg-teal-400 px-4 py-2 font-bold text-slate-950"
                  to={highlights3dLink(fixtureId)}
                >
                  Maç özeti
                </Link>
              )}
              <button
                className="rounded-lg bg-slate-950/90 px-4 py-2 font-bold text-white"
                onClick={() => setFilm(true)}
              >
                Maç filmi
              </button>
            </div>
          )}
          {ready && (
            <div className="pointer-events-none absolute inset-x-0 top-0 flex justify-end bg-gradient-to-b from-black/60 to-transparent px-2 pt-2 pb-5">
              <div
                className="pointer-events-auto flex items-center rounded-xl border border-white/15 bg-slate-950/80 p-0.5 shadow-sm"
                role="group"
                aria-label="Kamera açısı"
              >
                <Video aria-hidden="true" className="mx-2 size-3.5 text-teal-200" />
                <select
                  aria-label="Kamera seç"
                  value={mode}
                  onChange={(e) => setMode(e.currentTarget.value as Angle)}
                  className="min-h-9 max-w-36 rounded-lg bg-slate-950 px-1 text-xs font-semibold text-white @[58rem]/pitch:hidden"
                >
                  {(Object.keys(angles) as Angle[]).map((a) => (
                    <option key={a} value={a}>
                      {angles[a]} kamerası
                    </option>
                  ))}
                </select>
                {(Object.keys(angles) as Angle[]).map((a) => (
                  <button
                    key={a}
                    type="button"
                    aria-pressed={mode === a}
                    onClick={() => setMode(a)}
                    className="hidden @[58rem]/pitch:block rounded-[9px] px-2.5 py-2 text-xs font-semibold text-slate-300 aria-pressed:bg-teal-200 aria-pressed:text-slate-950"
                  >
                    {angles[a]}
                  </button>
                ))}
              </div>
            </div>
          )}
          {replaying?.kind === "goal" &&
            replaying.angle === "behind" &&
            replaying.goalTime !== undefined && (
              <GoalMap events={events} goalTime={replaying.goalTime} />
            )}
          {again && (
            <div
              role="status"
              className="absolute top-3 left-3 flex items-center gap-2 rounded-lg bg-red-600 px-3 py-1.5 text-sm font-bold shadow-md"
            >
              <span aria-hidden>●</span> TEKRAR
            </div>
          )}
          {ready && !again && player && carrier && !sentOff.has(player.playerId) && (
            <button
              type="button"
              className="absolute bottom-2 left-2 max-w-[55%] @[44rem]/pitch:max-w-[36%] truncate inline-flex items-center gap-2 rounded-lg border-l-4 bg-slate-950/85 px-2.5 py-1.5 text-xs font-bold shadow-md"
              style={{ borderColor: kits[carrier.side].primary }}
              onClick={() => selectPlayer(carrier)}
            >
              <span className="font-display text-sm tabular-nums text-teal-200">
                {player.shirtNumber}
              </span>
              <span className="min-w-0 text-left">
                <span className="hidden truncate text-[10px] font-medium text-teal-200 @[44rem]/pitch:block">
                  {carrier.side === "home" ? homeName : awayName}
                </span>
                <span className="block truncate">{player.name}</span>
              </span>
            </button>
          )}
          {ready && !again && mode !== "wide" && (
            <svg
              aria-label="Taktik radar"
              viewBox={`0 0 ${PITCH_LENGTH} ${PITCH_WIDTH}`}
              style={
                mode === "homeBench" || mode === "awayBench"
                  ? { transform: "rotate(180deg)" }
                  : undefined
              }
              className="pointer-events-none absolute right-2 @[44rem]/pitch:right-auto @[44rem]/pitch:left-1/2 @[44rem]/pitch:-translate-x-1/2 bottom-2 w-[21%] max-w-36 rounded-md border border-white/50 bg-slate-950/55"
            >
              <path
                d="M525 0V680M0 140H165V540H0M1050 140H885V540H1050"
                stroke="white"
                strokeOpacity=".5"
                fill="none"
                strokeWidth="8"
              />
              <circle
                cx="525"
                cy="340"
                r="91"
                stroke="white"
                strokeOpacity=".5"
                fill="none"
                strokeWidth="8"
              />
              {(["home", "away"] as const).map((side) =>
                Array.from({ length: 11 }, (_, i) => {
                  const id = lineups?.[side][i]?.playerId;
                  return id && sentOff.has(id) ? null : (
                    <circle
                      key={side + i}
                      cx={frame[side][2 * i]}
                      cy={frame[side][2 * i + 1]}
                      r="21"
                      stroke="white"
                      strokeWidth="6"
                      fill={kits[side].primary}
                    />
                  );
                }),
              )}
              <circle
                cx={frame.ball[0]}
                cy={frame.ball[1]}
                r="28"
                fill="white"
                stroke="black"
                strokeWidth="7"
              />
            </svg>
          )}
        </>
      )}
    </div>
  );
}

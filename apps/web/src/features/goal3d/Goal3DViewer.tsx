import { replayContext, watchMatchSize, type ReplayFailure } from "./display";
import { motionWindow } from "./motion";
import { matchPeriods, PITCH_LENGTH } from "@kagz/shared";
import { useSponsors } from "@/hooks/queries";
import { LINEUP_AT, OPENING } from "./opening-trial";
import { replayStepper } from "./replay-step";
import type { MatchEvent, MatchLineups, PositionFrame, Side } from "@kagz/shared";
import { Pause, Play, RotateCcw } from "lucide-react";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useCrowdTension, useMatchSongs, useMatchSoundscape } from "@/features/audio/hooks";
import { MatchSoundButton } from "@/features/audio/MatchSoundButton";
import { lineupNames } from "@/features/match/report";
import { songCueInWindow, songUrl } from "@/lib/audio/club-songs";
import { cuesInWindow } from "@/lib/audio/cues";
import { soundEngine } from "@/lib/audio/engine";
import { planFootwork } from "./duels";
import { crowdTension } from "@/features/match/crowd-tension";
import {
  eventCountAt,
  lineupsAt,
  sentOffIds,
  sidesSwapped,
  ballCarrier,
} from "@/features/match/replay";
import { playFrame } from "./play-track";
import { cn } from "@/lib/utils";
import { brawlActions, brawlCaptions, brawlClip, type ReplayCaption } from "./brawl";
import {
  ballHeight,
  clipMatchTime,
  clipRealDuration,
  chanceClip,
  goalClip,
  scorerSlot,
  shotFlights,
  type ClipAction,
  type ClipWindow,
} from "./clip";
import type { Kit } from "./players";
import type { CameraMode, GoalScene } from "./scene";
import { MatchAtmosphereContext } from "./match-weather";
import { MatchMascotsContext } from "./mascot-context";

/** Kameranın adları (`scene.ts` yalnızca tekrar açılınca yüklendiği için burada da var). */
const GOAL_CAMERAS: { mode: CameraMode; label: string }[] = [
  { mode: "broadcast", label: "Yayın" },
  { mode: "behindGoal", label: "Kale arkası" },
  { mode: "shooter", label: "Şutçu" },
  { mode: "player", label: "Oyuncu" },
];
const BRAWL_CAMERAS: { mode: CameraMode; label: string }[] = [
  { mode: "close", label: "Yakın" },
  { mode: "broadcast", label: "Yayın" },
];
type Speed = 1 | 0.5;

interface ReplayData {
  intro?: boolean;
  events: MatchEvent[];
  frames: PositionFrame[];
  frameInterval: number;
  lineups: MatchLineups | null;
  home: Kit;
  away: Kit;
  /** İki kulüp: golde golü atanın gol müziği çalar (GAME_DESIGN › Ses ve müzik). */
  homeClubId?: string;
  awayClubId?: string;
  /** Tekrar sonuna gelince bir kez çağrılır (3D maç özeti sıradakine geçer). */
  onEnd?: () => void;
  onReplayPause?: () => void;
  onReplayFrame?: (canvas: HTMLCanvasElement) => void;
  onUnavailable?: () => void;
}

export interface Goal3DViewerProps extends ReplayData {
  /** Golün maç saati (sn). */
  goalT: number;
}

/**
 * 3D gol tekrarı (GAME_DESIGN › 3D gol tekrarı): golden 12 sn önce başlar, son 3 sn ağır çekim.
 * Three.js yalnızca bu bileşen açılınca yüklenir.
 */
export function Goal3DViewer(props: Goal3DViewerProps) {
  const { events, lineups, goalT } = props;
  const clip = useMemo(() => goalClip(events, goalT), [events, goalT]);
  const scorer = useMemo(
    () => (clip ? scorerSlot(lineups, events, clip.goal) : null),
    [clip, lineups, events],
  );
  if (!clip) return <p className="text-sm text-muted">Bu anda gol bulunamadı.</p>;
  return (
    <Replay3DViewer
      {...props}
      clip={clip}
      goalX={clip.goalX}
      highlight={scorer}
      cheerT={clip.goal.t}
      cameras={GOAL_CAMERAS}
      label="3D gol tekrarı"
      fallback="Golü 2D tekrardan izleyebilirsin."
    />
  );
}

export interface Chance3DViewerProps extends ReplayData {
  /** Şutun maç saati (sn). */
  shotT: number;
}

/**
 * 3D büyük fırsat tekrarı (3D maç özeti): golle aynı zamanlama; an, şutun sonucudur. Şutu çekenin
 * altında sarı halka; kurtarışta kaleci uçar ya da tutar, sevinç yoktur.
 */
export function Chance3DViewer(props: Chance3DViewerProps) {
  const { events, lineups, shotT } = props;
  const clip = useMemo(() => chanceClip(events, shotT), [events, shotT]);
  const shooter = useMemo(
    () => (clip ? scorerSlot(lineups, events, clip.goal) : null),
    [clip, lineups, events],
  );
  if (!clip) return <p className="text-sm text-muted">Bu anda şut bulunamadı.</p>;
  return (
    <Replay3DViewer
      {...props}
      clip={clip}
      goalX={clip.goalX}
      highlight={shooter}
      cameras={GOAL_CAMERAS}
      label="3D fırsat tekrarı"
      fallback="Fırsatı 2D tekrardan izleyebilirsin."
    />
  );
}

export interface Brawl3DViewerProps extends ReplayData {
  /** Kavganın maç saati (sn). */
  brawlT: number;
}

/**
 * 3D kavga tekrarı (GAME_DESIGN › Derbiler › Kavga): faulden 3 sn önce başlar, kartlardan 2 sn
 * sonra biter. Kavgayı başlatanın altında sarı halka; kartlar ekranda yazar.
 */
export function Brawl3DViewer(props: Brawl3DViewerProps) {
  const { events, lineups, brawlT } = props;
  const clip = useMemo(() => brawlClip(events, brawlT), [events, brawlT]);
  const instigator = useMemo(
    () => (clip ? scorerSlot(lineups, events, clip.brawl) : null),
    [clip, lineups, events],
  );
  const actions = useMemo(
    () => (clip ? brawlActions(events, lineups, clip) : []),
    [clip, lineups, events],
  );
  const captions = useMemo(() => {
    if (!clip) return [];
    const names = lineupNames(lineups);
    return brawlCaptions(clip, (id) => (id ? (names.get(id) ?? "?") : "?"));
  }, [clip, lineups]);
  if (!clip) return <p className="text-sm text-muted">Bu anda kavga bulunamadı.</p>;
  return (
    <Replay3DViewer
      {...props}
      clip={clip}
      goalX={clip.goalX}
      highlight={instigator}
      actions={actions}
      captions={captions}
      cameras={BRAWL_CAMERAS}
      label="3D kavga tekrarı"
      fallback="Kavgayı 2D tekrardan izleyebilirsin."
    />
  );
}

const NO_CAPTIONS: ReplayCaption[] = [];

const CAPTION_CLASS: Record<ReplayCaption["tone"], string> = {
  brawl: "bg-black/70 text-foreground",
  yellow: "bg-black/70 text-foreground before:bg-warning",
  red: "bg-black/70 text-foreground before:bg-danger",
};

interface Replay3DViewerProps extends ReplayData {
  clip: ClipWindow & { goal: MatchEvent };
  /** Hücum edilen kalenin x'i (motor birimi). */
  goalX: number;
  /** Altında sarı halka olan oyuncu (golü atan, kavgayı başlatan). */
  highlight: { side: Side; slot: number } | null;
  actions?: ClipAction[];
  /** Seyircinin zıpladığı an (gol); kavgada yok. */
  cheerT?: number | null;
  cameras: { mode: CameraMode; label: string }[];
  /** Maç saati gelince beliren yazılar (kavgada kartlar). */
  captions?: ReplayCaption[];
  /** Tuvalin erişilebilir adı. */
  label: string;
  /** 3D çizilemezse gösterilen öneri. */
  fallback: string;
}

/** 3D tekrar oynatıcısı (gol ve kavga): sahne, oynat / durdur, hız ve kamera. */
function Replay3DViewer(props: Replay3DViewerProps) {
  const { events, frames, frameInterval, clip, goalX, highlight, actions } = props;
  const sponsors = useSponsors();
  const homeBrand = props.homeClubId ? sponsors.get(props.homeClubId)?.brand : undefined;
  const awayBrand = props.awayClubId ? sponsors.get(props.awayClubId)?.brand : undefined;
  const home = useMemo(
    () => ({ ...props.home, sponsor: homeBrand ?? props.home.sponsor }),
    [props.home, homeBrand],
  );
  const away = useMemo(
    () => ({ ...props.away, sponsor: awayBrand ?? props.away.sponsor }),
    [props.away, awayBrand],
  );
  const {
    cameras,
    captions = NO_CAPTIONS,
    label,
    fallback,
    lineups,
    cheerT = null,
    onEnd,
    onUnavailable,
  } = props;
  const atmosphere = useContext(MatchAtmosphereContext);
  const mascots = useContext(MatchMascotsContext);
  // Yalnızca kavga tekrarı özel hareketler taşır. Gol ve şutlar tam maçın
  // zaman çizelgesinden okunur, ayrı bir şut ya da sevinç planı kurulmaz.
  const fight = useMemo(() => {
    if (!actions) return;
    const plan = planFootwork(
      events,
      lineups,
      frames,
      frameInterval,
      clip.start,
      clip.end,
      actions,
    );
    return { ...plan, flights: shotFlights(events, plan.actions) };
  }, [actions, events, lineups, frames, frameInterval, clip]);
  const periods = useMemo(() => matchPeriods(events), [events]);
  const onEndRef = useRef(onEnd);
  onEndRef.current = onEnd;
  const output = useRef(props.onReplayFrame);
  output.current = props.onReplayFrame;
  const hasRecording =
    frameInterval > 0 &&
    frames.length >= 2 &&
    frames[0]!.t <= clip.start &&
    frames[frames.length - 1]!.t + frameInterval >= clip.goal.t;
  const ended = useRef(false);
  // Sırt numaraları: tekrarın başındaki kadro (oyuna giren yedek kendi numarasıyla).
  const lineup = useMemo(() => {
    const count = events.findIndex((e) => e.t > clip.start);
    const now = lineupsAt(lineups, events, count < 0 ? events.length : count);
    if (!now) return undefined;
    return now;
  }, [lineups, events, clip]);
  const [loading, setLoading] = useState(true);
  const [backend, setBackend] = useState<"webgl" | "recovery" | "cpu">("webgl");
  const [reason, setReason] = useState<ReplayFailure>("unavailable");
  const [help, setHelp] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (failed || !hasRecording) onUnavailable?.();
  }, [failed, hasRecording, onUnavailable]);
  const [playing, setPlaying] = useState(true);
  const pauseOutput = props.onReplayPause;
  useEffect(() => {
    if (!pauseOutput) return;
    const pauseWhenHidden = () => {
      if (!playing || document.hidden) pauseOutput();
    };
    pauseWhenHidden();
    document.addEventListener("visibilitychange", pauseWhenHidden);
    return () => document.removeEventListener("visibilitychange", pauseWhenHidden);
  }, [playing, pauseOutput]);
  const [speed, setSpeed] = useState<Speed>(1);
  const [mode, setMode] = useState<CameraMode>(cameras[0]!.mode);
  const [slow, setSlow] = useState(false);
  const [shown, setShown] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<GoalScene | null>(null);
  const real = useRef(props.intro && lineups ? -OPENING : 0);
  const [opening, setOpening] = useState(real.current < 0 ? "Sahaya çıkış" : "");
  const skipOpening = () => {
    real.current = 0;
    live.current.snap = true;
    setOpening("");
  };
  const live = useRef({ playing, speed, mode, snap: true });
  live.current = { ...live.current, playing, speed, mode };
  // Ses (GAME_DESIGN › Ses ve müzik): tekrar açıkken müzik susar, oynarken tribün; gol ve düdük
  // maç saati olayın anından geçerken çalar.
  useMatchSoundscape(playing && !loading);
  const soundT = useRef<number | null>(null);
  useCrowdTension(
    () => {
      const t = soundT.current ?? clip.start;
      return crowdTension(frames, frameInterval, events, eventCountAt(events, t), t);
    },
    playing && !loading && !opening,
  );
  // Golde golü atanın gol müziği (marşlar yalnızca 2D maçta: tekrarda başlama ve bitiş yok).
  const songs = useMatchSongs(props.homeClubId, props.awayClubId);
  const songsRef = useRef(songs);
  songsRef.current = songs;

  useEffect(() => {
    if (failed || !canvasRef.current || !boxRef.current || !hasRecording) return;
    let raf = 0;
    let cancelled = false;
    const advance = replayStepper();
    let dirty = true;
    let previousMode = live.current.mode;
    let wasPlaying = false;
    let previousShown = -1;
    let previousSlow: boolean | undefined;
    const initialOff = new Set<string>();
    let phase = "";
    const visibility = () => {
      advance(performance.now(), false);
      dirty = true;
    };
    document.addEventListener("visibilitychange", visibility);
    const total = clipRealDuration(clip);
    const box = boxRef.current;
    const canvas = canvasRef.current;
    let stopped = false;
    let first = true;
    const fail = (why: ReplayFailure = "scene") => {
      if (cancelled || stopped) return;
      stopped = true;
      cancelAnimationFrame(raf);
      setDrawn(false);
      if (backend === "cpu") return setFailed(true);
      setReason(why);
      setBackend(backend === "webgl" && why !== "disabled" ? "recovery" : "cpu");
    };
    const lost = () => fail("lost");
    const timer = window.setTimeout(fail, 20000);
    canvas.addEventListener("webglcontextlost", lost);
    const resize = () => {
      if (cancelled || stopped || !box.clientWidth || !box.clientHeight) return;
      dirty = true;
      try {
        sceneRef.current?.resize(box.clientWidth, box.clientHeight);
      } catch {
        fail();
      }
    };
    let unwatch: (() => void) | undefined;

    const aligned: ClipAction[] = fight?.actions ?? [];
    let motion: ReturnType<typeof motionWindow> | undefined;
    let second = -1,
      flipped = false,
      countAt = -1;
    let active = lineups,
      sentOff: ReadonlySet<string> = new Set();
    const draw = (now: number) => {
      if (cancelled || stopped) return;
      const s = sceneRef.current;
      const L = live.current;
      const cut = previousMode !== L.mode;
      const step = advance(now, L.playing && !document.hidden, L.snap || !wasPlaying);
      wasPlaying = L.playing;
      if (document.hidden || (!dirty && !L.playing && !L.snap && !cut)) {
        raf = requestAnimationFrame(draw);
        return;
      }
      dirty = false;
      previousMode = L.mode;
      if (L.playing) {
        real.current = Math.min(total, real.current + step * L.speed);
        if (real.current >= total) {
          setPlaying(false);
          if (!ended.current) {
            ended.current = true;
            onEndRef.current?.();
          }
        }
      }

      // Giriş ayrı bir yayın planıdır. Kayıt ve ses saati ilk pozisyonda başlar.
      const openingT = OPENING + real.current;
      const ceremony = openingT >= LINEUP_AT;
      const nextPhase = real.current < 0 ? (ceremony ? "Seremoni" : "Sahaya çıkış") : "";
      if (phase !== nextPhase) {
        phase = nextPhase;
        setOpening(phase);
        L.snap = true;
      }
      const t = clipMatchTime(clip, real.current);
      if (L.playing && soundT.current !== null) {
        for (const cue of cuesInWindow(events, soundT.current, t)) soundEngine().cue(cue);
        const song = songCueInWindow(events, soundT.current, t);
        const url = song?.kind === "goal" ? songUrl(songsRef.current, song) : null;
        if (url) soundEngine().playClubSong(url);
      }
      soundT.current = phase ? null : t;
      const slowNow = !phase && t >= clip.slowFrom && t < (clip.slowTo ?? clip.end);
      if (previousSlow !== slowNow) setSlow((previousSlow = slowNow));
      let count = 0;
      for (const cue of captions) if (!phase && cue.t <= t) count++;
      if (count !== previousShown) setShown((previousShown = count));
      if (s) {
        try {
          if (phase) {
            s.render({
              frame: frames[0]!,
              t: openingT,
              walkout: openingT,
              ceremony,
              mode: "broadcast",
              snap: L.snap,
              ballHeight: 0,
              movement: { frames, interval: frameInterval, events, lineups, sentOff: initialOff },
              live: { lineups, carrier: null, sentOff: initialOff, cheerT: null, cheerSide: null },
            });
          } else {
            const swapped = !fight && sidesSwapped(t, periods);
            if (!fight && (!motion || second !== Math.floor(t) || flipped !== swapped)) {
              second = Math.floor(t);
              flipped = swapped;
              motion = motionWindow(events, lineups, frames, frameInterval, second, swapped);
              aligned.splice(0, aligned.length, ...motion.actions);
            }
            const frame = motion ? motion.frameAt(t, periods) : playFrame(frames, t, frameInterval);
            if (!frame) throw Error("Eksik kayıt");
            const at = eventCountAt(events, t);
            if (at !== countAt) {
              countAt = at;
              active = lineupsAt(lineups, events, at);
              sentOff = sentOffIds(events, at);
            }
            const goal = cheerT !== null && t >= cheerT ? cheerT : null;
            s.render({
              frame,
              swapped,
              contacts: motion?.contacts ?? fight?.contacts,
              movement: { frames, interval: frameInterval, events, lineups: active, sentOff },
              live: motion
                ? {
                    lineups: active,
                    sentOff,
                    carrier: ballCarrier(events, at, active),
                    cheerT: goal,
                    cheerSide: goal === null ? null : goalX === PITCH_LENGTH ? "home" : "away",
                  }
                : undefined,
              t,
              ballHeight: motion
                ? motion.height(t, frame)
                : ballHeight(events, t, (frame.ballHeight ?? 0) / 10, fight?.flights),
              mode: L.mode,
              snap: L.snap,
              cameraCut: cut,
            });
          }
        } catch {
          fail();
          return;
        }
        if (first && !stopped) {
          first = false;
          setDrawn(true);
          if (backend !== "cpu") setHelp(false);
        }
        if (!ended.current && L.playing) output.current?.(canvas);
        L.snap = false;
      }
      if (progressRef.current) {
        progressRef.current.style.width = `${(phase ? openingT / OPENING : real.current / total) * 100}%`;
      }
      raf = requestAnimationFrame(draw);
    };

    async function open(canvas: HTMLCanvasElement) {
      const options = {
        home,
        away,
        goalX: !fight && sidesSwapped(clip.start, periods) ? PITCH_LENGTH - goalX : goalX,
        continuous: !fight,
        highlightReplay: !fight,
        lowPower: backend === "recovery",
        scorer: highlight,
        actions: aligned,
        lineup,
        atmosphere,
        mascots,
      };
      const cpu = backend === "cpu";
      if (cpu) {
        if (!canvas.getContext("2d")) return fail();
      } else {
        const issue = replayContext(canvas, options.continuous, backend === "recovery");
        if (issue) return fail(issue);
      }
      const [{ createGoalScene }, assets, software] = await Promise.all([
        import("./scene"),
        import("./assets").then((m) => m.loadGoalAssets()),
        cpu ? import("./software-look") : undefined,
        import("./kit-ready").then((m) =>
          m.prepareKits([home, away], cpu || backend === "recovery"),
        ),
      ]);
      if (cancelled || stopped) return;
      if (!assets.player) return fail();
      sceneRef.current = createGoalScene(canvas, options, assets, software?.softwareLook);
      window.clearTimeout(timer);
      live.current.snap = true;
      resize();
      if (stopped) return;
      unwatch = watchMatchSize(box, resize);
      setLoading(false);
      raf = requestAnimationFrame(draw);
    }
    setLoading(true);
    setDrawn(false);
    // Bağlam kaybından sonra önceki tuvalin temizlenmesi için kısa süre tanı.
    const run = () => void open(canvas).catch(() => fail());
    const recovery = backend === "recovery" ? window.setTimeout(run, 240) : undefined;
    if (backend !== "recovery") run();

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.clearTimeout(recovery);
      canvas.removeEventListener("webglcontextlost", lost);
      document.removeEventListener("visibilitychange", visibility);
      cancelAnimationFrame(raf);
      unwatch?.();
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, [
    atmosphere,
    mascots,
    clip,
    backend,
    failed,
    hasRecording,
    frames,
    frameInterval,
    events,
    home,
    away,
    goalX,
    highlight,
    fight,
    periods,
    lineups,
    lineup,
    captions,
    cheerT,
  ]);

  const retry = () => {
    setFailed(false);
    setBackend("webgl");
    setHelp(true);
  };
  if (!hasRecording)
    return <p role="alert">Bu pozisyonun maç kaydı eksik. Başka bir görüntü gösterilmiyor.</p>;
  if (failed) {
    return (
      <p role="alert" className="rounded-lg border border-border p-3 text-sm text-muted">
        Tarayıcı 3D çizemiyor veya oyuncu modeli yüklenemedi. {fallback}{" "}
        <Button size="sm" onClick={retry}>
          Yeniden dene
        </Button>
      </p>
    );
  }

  const restart = () => {
    setOpening("");
    soundT.current = null;
    real.current = 0;
    ended.current = false;
    live.current.snap = true;
    setPlaying(true);
  };
  const visible = captions.slice(0, shown);

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div
        ref={boxRef}
        className="relative min-h-0 flex-1 overflow-hidden rounded-lg border border-border bg-[#0b1220]"
      >
        <canvas
          key={backend}
          ref={canvasRef}
          className="block size-full"
          aria-label={backend === "cpu" ? label + " · İşlemci" : label}
        />
        {drawn && !loading && backend !== "cpu" && (
          <span className="pointer-events-none absolute right-2 top-2 rounded-md bg-slate-950/80 px-2 py-1 text-xs font-semibold text-emerald-300">
            WebGL 2{backend === "recovery" ? " · Hafif" : ""}
          </span>
        )}
        {backend === "cpu" && !loading && (
          <div className="absolute right-2 top-2 z-10 flex max-h-[90%] max-w-[90%] flex-col items-end overflow-auto rounded-lg bg-slate-950/90 text-xs text-white">
            <div className="flex items-center">
              <button type="button" onClick={retry} className="px-3 py-2 font-semibold">
                3D · İşlemci · WebGL dene
              </button>
              <button
                type="button"
                aria-expanded={help}
                onClick={() => setHelp(!help)}
                className="px-3 py-2 font-semibold text-sky-200"
              >
                {help ? "Kapat" : "Neden?"}
              </button>
            </div>
            {help && (
              <div className="max-w-72 space-y-2 px-3 pb-3 leading-relaxed">
                <p role="status">{replayReasons[reason]}</p>
                <p>
                  Maç bağlantısını doğrudan Chrome veya Edge’de aç. Ayarlarda grafik hızlandırmayı
                  etkinleştirip tarayıcıyı yeniden başlat.
                </p>
                <ReplayLink />
              </div>
            )}
          </div>
        )}
        {loading && (
          <span className="absolute inset-0 grid place-items-center text-sm text-muted">
            Stadyum hazırlanıyor…
          </span>
        )}
        {opening && !loading && (
          <div className="absolute bottom-3 left-3 flex items-center gap-3 rounded-lg bg-slate-950/90 px-3 py-1 text-xs font-semibold text-white">
            <span aria-live="polite">{opening}</span>
            <button type="button" className="py-2 text-emerald-300" onClick={skipOpening}>
              Girişi geç
            </button>
          </div>
        )}
        {slow && (
          <span className="absolute top-2 left-2 rounded bg-black/60 px-2 py-1 text-xs font-semibold text-warning">
            Ağır çekim
          </span>
        )}
        {visible.length > 0 && (
          <ul
            aria-live="polite"
            aria-label="Tekrardaki olaylar"
            className="absolute top-2 left-2 flex max-w-[70%] flex-col items-start gap-1"
          >
            {visible.map((c, i) => (
              <li
                key={i}
                className={cn(
                  "truncate rounded px-2 py-1 text-xs font-semibold",
                  c.tone !== "brawl" &&
                    "flex items-center gap-1.5 before:block before:h-3.5 before:w-2.5 before:shrink-0 before:rounded-[2px] before:content-['']",
                  CAPTION_CLASS[c.tone],
                )}
              >
                {c.tone !== "brawl" && (
                  <span className="sr-only">
                    {c.tone === "red" ? "Kırmızı kart:" : "Sarı kart:"}
                  </span>
                )}
                {c.text}
              </li>
            ))}
          </ul>
        )}
        {!loading && <MatchSoundButton className="absolute right-2 bottom-3 z-10" />}
        <div className="absolute inset-x-0 bottom-0 h-1 bg-black/40">
          <div ref={progressRef} className="h-full w-0 bg-home" />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <Button
          variant="secondary"
          size="icon"
          aria-label={playing ? "Durdur" : "Oynat"}
          onClick={() =>
            real.current >= clipRealDuration(clip) ? restart() : setPlaying(!playing)
          }
        >
          {playing ? <Pause /> : <Play />}
        </Button>
        <Button variant="secondary" size="icon" aria-label="Baştan oynat" onClick={restart}>
          <RotateCcw />
        </Button>
        <Button
          variant="secondary"
          size="sm"
          className="min-w-11"
          aria-label={`Hız: ${speed === 1 ? "normal" : "yarım"}`}
          onClick={() => setSpeed(speed === 1 ? 0.5 : 1)}
        >
          {speed === 1 ? "1x" : "0,5x"}
        </Button>
        <span className="flex-1" />
        <div role="group" aria-label="Kamera" className="flex gap-1">
          {cameras.map((c) => (
            <Button
              key={c.mode}
              size="sm"
              variant={mode === c.mode ? "default" : "secondary"}
              aria-pressed={mode === c.mode}
              className={cn("px-2")}
              onClick={() => {
                if (opening) skipOpening();
                setMode(c.mode);
              }}
            >
              {c.label}
            </Button>
          ))}
        </div>
      </div>
    </div>
  );
}

const replayReasons: Record<ReplayFailure, string> = {
  disabled: "Tarayıcı WebGL’i devre dışı bırakmış.",
  unavailable: "Tarayıcı WebGL 2 başlatamadı.",
  lost: "WebGL bağlantısı kesildi.",
  scene: "WebGL sahnesi yüklenemedi veya çizilemedi.",
};

function ReplayLink() {
  const [status, setStatus] = useState<"idle" | "copied" | "manual">("idle");
  const page = new URL(window.location.href);
  if (!/^\/matches\/[a-z0-9-]+\/3d$/i.test(page.pathname) || page.protocol !== "https:")
    return null;
  const link = new URL(page.pathname, page.origin);
  const kind = page.searchParams.get("kind");
  if (kind === "highlights" || kind === "brawl") link.searchParams.set("kind", kind);
  const t = page.searchParams.get("t");
  if (t && Number.isFinite(Number(t)) && kind !== "highlights")
    link.searchParams.set("t", String(Number(t)));
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link.href);
      setStatus("copied");
    } catch {
      setStatus("manual");
    }
  };
  return (
    <>
      <div className="flex flex-wrap gap-2 font-semibold text-sky-200">
        <button type="button" onClick={copy}>
          {status === "copied" ? "Kopyalandı" : "Bağlantıyı kopyala"}
        </button>
        {/Windows/i.test(navigator.userAgent) && !/Edg\//.test(navigator.userAgent) && (
          <a href={"microsoft-edge:" + link.href} rel="noreferrer">
            Edge’de aç
          </a>
        )}
      </div>
      {status === "manual" && (
        <input
          className="w-full bg-slate-800 p-2"
          aria-label="Maç bağlantısı"
          readOnly
          value={link.href}
          onFocus={(e) => e.currentTarget.select()}
        />
      )}
    </>
  );
}

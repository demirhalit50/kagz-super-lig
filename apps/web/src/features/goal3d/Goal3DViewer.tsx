import type { MatchEvent, MatchLineups, PositionFrame } from "@kagz/shared";
import { Pause, Play, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { interpolateFrame } from "@/features/match/replay";
import { cn } from "@/lib/utils";
import {
  ballHeight,
  clipActions,
  clipMatchTime,
  clipRealDuration,
  goalClip,
  scorerSlot,
} from "./clip";
import type { Kit } from "./players";
import type { CameraMode, GoalScene } from "./scene";

/** Kameranın adları (`scene.ts` yalnızca tekrar açılınca yüklendiği için burada da var). */
const CAMERAS: { mode: CameraMode; label: string }[] = [
  { mode: "broadcast", label: "Yayın" },
  { mode: "behindGoal", label: "Kale arkası" },
  { mode: "shooter", label: "Şutçu" },
];
type Speed = 1 | 0.5;

/** Tarayıcı WebGL çizebiliyor mu (eski telefon, kapalı donanım hızlandırma, test ortamı). */
export function hasWebGL(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") ?? c.getContext("webgl"));
  } catch {
    return false;
  }
}

export interface Goal3DViewerProps {
  events: MatchEvent[];
  frames: PositionFrame[];
  frameInterval: number;
  lineups: MatchLineups | null;
  /** Golün maç saati (sn). */
  goalT: number;
  home: Kit;
  away: Kit;
}

/**
 * 3D gol tekrarı (GAME_DESIGN › 3D gol tekrarı): golden 12 sn önce başlar, son 3 sn ağır çekim.
 * Three.js yalnızca bu bileşen açılınca yüklenir.
 */
export function Goal3DViewer(props: Goal3DViewerProps) {
  const { events, frames, frameInterval, lineups, goalT, home, away } = props;
  const clip = useMemo(() => goalClip(events, goalT), [events, goalT]);
  const scorer = useMemo(
    () => (clip ? scorerSlot(lineups, events, clip.goal) : null),
    [clip, lineups, events],
  );
  const actions = useMemo(
    () => (clip ? clipActions(events, lineups, clip) : []),
    [clip, lineups, events],
  );
  const [loading, setLoading] = useState(true);
  const [supported] = useState(hasWebGL);
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<Speed>(1);
  const [mode, setMode] = useState<CameraMode>("broadcast");
  const [slow, setSlow] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<GoalScene | null>(null);
  const real = useRef(0);
  const live = useRef({ playing, speed, mode, snap: true });
  live.current = { ...live.current, playing, speed, mode };

  useEffect(() => {
    if (!clip || !supported || !canvasRef.current || !boxRef.current) return;
    let raf = 0;
    let cancelled = false;
    let last = performance.now();
    const total = clipRealDuration(clip);
    const box = boxRef.current;
    const canvas = canvasRef.current;
    const ro = new ResizeObserver(() =>
      sceneRef.current?.resize(box.clientWidth, box.clientHeight),
    );

    const draw = (now: number) => {
      const s = sceneRef.current;
      const L = live.current;
      if (L.playing) {
        // Sekme arkadayken kare gelmez; dönünce tekrar sona atlamasın.
        const step = Math.min(0.5, (now - last) / 1000);
        real.current = Math.min(total, real.current + step * L.speed);
        if (real.current >= total) setPlaying(false);
      }
      last = now;
      const t = clipMatchTime(clip, real.current);
      setSlow(t >= clip.slowFrom && t < clip.end);
      const frame = interpolateFrame(frames, t, frameInterval);
      if (s && frame) {
        s.render({ frame, t, ballHeight: ballHeight(events, t), mode: L.mode, snap: L.snap });
        L.snap = false;
      }
      if (progressRef.current) {
        progressRef.current.style.width = `${(real.current / total) * 100}%`;
      }
      raf = requestAnimationFrame(draw);
    };

    // Sahne kodu ve dosyalar (model, stadyum, çim) yalnızca burada yüklenir.
    Promise.all([import("./scene"), import("./assets").then((m) => m.loadGoalAssets())])
      .then(([{ createGoalScene }, assets]) => {
        if (cancelled) return;
        setLoading(false);
        sceneRef.current = createGoalScene(
          canvas,
          { home, away, goalX: clip.goalX, scorer, actions },
          assets,
        );
        sceneRef.current.resize(box.clientWidth, box.clientHeight);
        ro.observe(box);
        raf = requestAnimationFrame(draw);
      })
      .catch(() => setFailed(true));

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, [clip, supported, frames, frameInterval, events, home, away, scorer, actions]);

  if (!clip) return <p className="text-sm text-muted">Bu anda gol bulunamadı.</p>;
  if (!supported || failed) {
    return (
      <p role="alert" className="rounded-lg border border-border p-3 text-sm text-muted">
        Bu cihaz ya da tarayıcı 3D çizemiyor. Golü 2D tekrardan izleyebilirsin.
      </p>
    );
  }

  const restart = () => {
    real.current = 0;
    live.current.snap = true;
    setPlaying(true);
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div
        ref={boxRef}
        className="relative min-h-0 flex-1 overflow-hidden rounded-lg border border-border bg-[#0b1220]"
      >
        <canvas ref={canvasRef} className="block size-full" aria-label="3D gol tekrarı" />
        {loading && (
          <span className="absolute inset-0 grid place-items-center text-sm text-muted">
            Stadyum hazırlanıyor…
          </span>
        )}
        {slow && (
          <span className="absolute top-2 left-2 rounded bg-black/60 px-2 py-1 text-xs font-semibold text-warning">
            Ağır çekim
          </span>
        )}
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
          {CAMERAS.map((c) => (
            <Button
              key={c.mode}
              size="sm"
              variant={mode === c.mode ? "default" : "secondary"}
              aria-pressed={mode === c.mode}
              className={cn("px-2")}
              onClick={() => setMode(c.mode)}
            >
              {c.label}
            </Button>
          ))}
        </div>
      </div>
    </div>
  );
}

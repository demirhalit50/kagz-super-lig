import { OPENING } from "./opening-trial";
import { useEffect, useRef, useState } from "react";
import { frameStats, prepareTrial, type TrialMode } from "./trial-run";

type Result = ReturnType<typeof frameStats> & { size: string };
const zero = { home: 0, away: 0, clock: "0:00", t: 0, fps: 0, p95: 0, size: "", remaining: 0 };
const button =
  "min-h-10 rounded-lg border border-slate-600 bg-slate-800 px-3 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50";
export default function TrialMatch() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const controls = useRef({
    time: -OPENING,
    mode: "broadcast" as TrialMode,
    speed: 1,
    pause: false,
    jump: true,
    test: false,
  });
  const [view, setView] = useState(zero);
  const [info, setInfo] = useState<{ end: number; goals: number[] }>();
  const [error, fail] = useState("");
  const [playing, play] = useState(true);
  const [testing, test] = useState(false);
  const [history, save] = useState<Result[]>([]);
  const [mode, setMode] = useState<TrialMode>("broadcast");
  const [speed, setSpeed] = useState(1);
  const [note, notify] = useState("");
  const [fallback, setFallback] = useState("");
  const [retry, reload] = useState(0);
  useEffect(() => {
    const el = canvas.current!;
    const c = controls.current;
    let closed = false,
      raf = 0,
      observer: ResizeObserver | undefined,
      game: Awaited<ReturnType<typeof prepareTrial>>;
    let last = 0,
      shown = 0,
      start = 0,
      warm = 0,
      prev = 0,
      buffer = "";
    let windowMs: number[] = [],
      samples: number[] = [];
    const stop = (message: string) => {
      c.test = false;
      test(false);
      notify(message);
      start = warm = prev = 0;
      samples = [];
    };
    const reset = () => {
      last = 0;
      windowMs = [];
      if (c.test) stop("Ölçüm kesildi. Aynı koşullarda yeniden başlatın.");
    };
    const recover = (why: string) => {
      if (closed) return;
      if (fallback) {
        fail(why);
        return;
      }
      setInfo(undefined);
      save([]);
      setView(zero);
      setFallback(why);
      reload((n) => n + 1);
    };
    const lost = () => {
      cancelAnimationFrame(raf);
      reset();
      recover(fallback ? "İşlemci çizimi kesildi." : "3D görüntü kesildi.");
      closed = true;
    };
    const loop = (now: number) => {
      if (!game || closed) return;
      if (document.hidden || (c.pause && !c.jump)) {
        last = 0;
        return;
      }
      try {
        const dt = last ? now - last : 0;
        if (c.jump) {
          windowMs = [];
          start = warm = prev = 0;
          samples = [];
        } else if (dt > 0) windowMs.push(dt);
        if (c.test) {
          if (!warm) warm = now;
          if (!start && now - warm >= 3000) {
            start = prev = now;
            buffer = el.width + "×" + el.height;
          }
          if (start && now > prev) {
            samples.push(now - prev);
            prev = now;
          }
          c.time =
            Math.max(3, (game.goals[0]?.t ?? 25) - 20) +
            Math.min(30, (now - (start || warm)) / 1000 - (start ? 0 : 3));
        } else if (!c.pause && !c.jump)
          c.time = Math.min(game.end, c.time + (Math.min(dt, 500) * c.speed) / 1000);
        const score = game.draw(c.time, c.mode, c.jump);
        const size = el.width + "×" + el.height;
        let completed: Result | undefined;
        if (c.test && start && buffer !== size)
          stop("Çizim çözünürlüğü değişti. Sabitlenince testi yenileyin.");
        if (c.test && start && now - start >= 30000) {
          const result = { ...frameStats(samples), size };
          completed = result;
          save((h) => [result, ...h].slice(0, 3));
          stop("Ölçüm tamamlandı.");
          c.pause = true;
          play(false);
        }
        if (c.time >= game.end) {
          c.pause = true;
          play(false);
        }
        if (c.jump || c.pause || now - shown >= 500) {
          const stats = completed ?? frameStats(windowMs);
          setView({
            ...score,
            ...stats,
            size,
            t: c.time,
            remaining: c.test ? (start ? Math.ceil(30 - (now - start) / 1000) : 33) : 0,
          });
          windowMs = [];
          shown = now;
        }
        c.jump = false;
        last = now;
      } catch {
        lost();
        return;
      }
      if (!c.pause) raf = requestAnimationFrame(loop);
    };
    function wake() {
      cancelAnimationFrame(raf);
      last = 0;
      raf = requestAnimationFrame(loop);
    }
    const visible = () => {
      reset();
      if (!document.hidden) wake();
    };
    el.addEventListener("trialchange", wake);
    el.addEventListener("webglcontextlost", lost);
    document.addEventListener("visibilitychange", visible);
    void prepareTrial(el, () => closed, !!fallback)
      .then((g) => {
        if (!g || closed) return;
        game = g;
        setInfo({ end: g.end, goals: g.goals.map((e) => e.t) });
        let width = 0,
          height = 0;
        const resize = () => {
          if (
            !el.clientWidth ||
            !el.clientHeight ||
            (width === el.clientWidth && height === el.clientHeight)
          )
            return;
          width = el.clientWidth;
          height = el.clientHeight;
          reset();
          g.scene.resize(width, height);
          c.jump = true;
          wake();
        };
        observer = new ResizeObserver(resize);
        observer.observe(el);
        resize();
      })
      .catch((cause: unknown) => {
        recover(cause instanceof Error ? cause.message : "Maç başlatılamadı.");
      });
    return () => {
      closed = true;
      cancelAnimationFrame(raf);
      observer?.disconnect();
      el.removeEventListener("trialchange", wake);
      el.removeEventListener("webglcontextlost", lost);
      document.removeEventListener("visibilitychange", visible);
      game?.scene.dispose();
    };
  }, [retry, fallback]);
  function update(next: Partial<typeof controls.current>) {
    const c = Object.assign(controls.current, next);
    play(!c.pause);
    test(c.test);
    setMode(c.mode);
    setSpeed(c.speed);
    canvas.current?.dispatchEvent(new Event("trialchange"));
  }
  return (
    <section className="mx-auto max-w-6xl overflow-hidden rounded-2xl border border-slate-700 bg-slate-950 text-slate-100">
      <header className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <p className="text-xs font-bold tracking-widest text-teal-300">KAGZ TV · TASLAK MAÇ</p>
          <h2 className="mt-1 text-lg font-bold">
            Boğaz FK{" "}
            <span className="mx-2 text-teal-300">
              {view.home} – {view.away}
            </span>{" "}
            Anadolu SK
          </h2>
        </div>
        <div className="text-right tabular-nums">
          <strong className="text-xl">{view.clock}</strong>
          <p className="text-xs text-slate-400">Lig dışı · Simülasyon</p>
        </div>
      </header>
      {fallback && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 bg-amber-950 p-3 text-sm text-amber-100"
        >
          <span>
            <strong>3D · İşlemci modu</strong> · {fallback} Sade modeller kullanılıyor.
          </span>
          <button
            className={button}
            onClick={() => {
              fail("");
              notify("");
              setInfo(undefined);
              setFallback("");
              setView(zero);
              reload((n) => n + 1);
            }}
          >
            WebGL’yi yeniden dene
          </button>
        </div>
      )}
      <div className="relative aspect-video bg-slate-900">
        <canvas
          key={retry}
          ref={canvas}
          className="block size-full"
          aria-label={fallback ? "Taslak maç işlemci 3D" : "Taslak maç 3D"}
        />
        {(!info || error) && (
          <div className="absolute inset-0 grid place-content-center p-3 text-center text-sm">
            {error || "Kadrolar ve stadyum hazırlanıyor…"}
            {error && (
              <button
                className={button}
                onClick={() => {
                  fail("");
                  setInfo(undefined);
                  reload((n) => n + 1);
                }}
              >
                Yeniden dene
              </button>
            )}
          </div>
        )}
      </div>
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap justify-between gap-2 text-sm tabular-nums">
          <strong className="text-teal-300">{view.fps ? view.fps.toFixed(1) : "–"} FPS</strong>
          <span>P95 {view.p95 ? view.p95.toFixed(1) : "–"} ms</span>
          <span>{view.size}</span>
          <span>
            {fallback
              ? "CPU 3D"
              : testing
                ? view.remaining > 30
                  ? "Isınıyor…"
                  : view.remaining + " sn kaldı"
                : "Hedef 50–60 FPS"}
          </span>
        </div>
        <fieldset disabled={!info || !!error || testing} className="min-w-0 space-y-3">
          <input
            type="range"
            min="0"
            max={info?.end ?? 1}
            step="0.1"
            value={Math.max(0, view.t)}
            aria-label="Maç zamanı"
            className="w-full accent-teal-400"
            onChange={(e) => update({ time: +e.target.value, jump: true })}
          />
          <div className="flex flex-wrap gap-2">
            {view.t < 0 && (
              <button
                className={button}
                onClick={() => update({ time: 0, jump: true, pause: false })}
              >
                Seremoniyi geç
              </button>
            )}
            <button
              className={button}
              onClick={() =>
                update({
                  pause: playing,
                  ...(info && view.t >= info.end ? { time: -OPENING, jump: true } : {}),
                })
              }
            >
              {playing ? "Duraklat" : "Oynat"}
            </button>
            <button
              className={button}
              onClick={() => update({ time: -OPENING, jump: true, pause: false })}
            >
              Baştan
            </button>
            <select
              className={button}
              aria-label="Kamera"

              value={mode}
              onChange={(e) => update({ mode: e.target.value as TrialMode, jump: true })}
            >
              <option value="broadcast">Yayın</option>
              <option value="stand">Tribün</option>
              <option value="homeBench">Kulübe</option>
              <option value="wide">Geniş</option>
            </select>
            <select
              aria-label="Hız"
              className={button}
              value={speed}
              onChange={(e) => update({ speed: +e.target.value })}
            >
              {[0.5, 1, 2, 4, 8].map((s) => (
                <option key={s} value={s}>
                  {s}×
                </option>
              ))}
            </select>
            <button
              className={button}
              onClick={() =>
                update({
                  time: Math.max(0, (info?.goals[0] ?? 30) - 8),
                  speed: 0.5,
                  jump: true,
                  pause: false,
                })
              }
            >
              Ağır çekim
            </button>
          </div>
        </fieldset>
        <div className="rounded-xl bg-slate-900 p-3">
          <button
            disabled={!info || !!error}
            className="rounded-lg bg-teal-300 px-4 py-3 text-sm font-bold text-slate-950 disabled:opacity-50"
            onClick={() => {
              notify("");
              update({ test: !testing, jump: true, pause: false, speed: 1, mode: "broadcast" });
            }}
          >
            {testing
              ? "Testi durdur"
              : fallback
                ? "30 saniyelik CPU 3D testi"
                : "30 saniyelik FPS testi"}
          </button>
          <p className="mt-2 text-xs leading-5 text-slate-300">
            {fallback && "İşlemci modu sonuçları WebGL ile karşılaştırılamaz. "}3 sn ısınma sonrası
            aynı atağı yayın kamerasında ölçer. P95, karelerin %95’inin tamamlandığı süredir. Düşük
            olması daha iyi. Sonuçlar yalnızca bu ekran açıkken tutulur.
          </p>
          <p role="status" className="text-sm text-teal-300">
            {note}
          </p>
          {history.map((h, i) => (
            <div
              key={i}
              className="mt-2 flex flex-wrap gap-3 border-t border-slate-700 pt-2 text-sm tabular-nums"
            >
              <b>{i ? i + " önce" : "Son test"}</b>
              <span>{h.fps.toFixed(1)} FPS</span>
              <span>P95 {h.p95.toFixed(1)} ms</span>
              <span>{h.size}</span>
            </div>
          ))}
        </div>
        <p className="text-xs text-slate-400">
          İki kurgusal kadro · Puan, kondisyon, bütçe ve fikstür etkilenmez.
        </p>
      </div>
    </section>
  );
}

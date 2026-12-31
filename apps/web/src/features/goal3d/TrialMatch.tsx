import { formatMatchMinute } from "@kagz/shared";
import { OPENING } from "./opening-trial";
import { useEffect, useRef, useState } from "react";
import { frameStats, prepareTrial, type TrialMode } from "./trial-run";

import type { TrialPlan, TrialVersion } from "@/mocks/trial";
const versions = {
  classic: "Önceki kararlar",
  v53: "V5.3",
  v54: "V5.4",
  v55: "V5.5 · Şut kararı",
  v56: "V5.6 · Topa temas",
  v57: "V5.7 · Denge",
  v58: "V5.8 · İkinci hamle",
  v59: "V5.9 · Ayak teması",
  v60: "V6.0 · Kademe ve pres",
};
const descriptions: Record<TrialVersion, string> = {
  v60: "V6.0 · Koşu takibi, geriye çıkarılan paslar ve baskı altında üçgen kurma.",
  v59: "V5.9 · İlk kontrol ve top sürüşü. Krampon yakın plan kamerasıyla izle.",
  v58: "V5.8 · Kaleci refleksleri, seken top takibi ve uzak frikikte orta seçeneği.",
  v57: "V5.7 · Hava topuna koşu, orta zamanlaması ve ceza sahası çizgisinde faul kararı.",
  v56: "V5.6 · Son pas, koşu zamanlaması ve vuruş anında topa temas.",
  v55: "V5.5 · Vuruş mesafesi, koşucu seçimi ve kalecinin çizgiye dönüşü.",
  v54: "V5.4 · Açık şut hattı, ileri pas ve boş alana taşıma.",
  v53: "Saha konumuna göre kararlar ve devre arası uyarlaması.",
  classic: "Önceki karar motoru ve sabit talimatlar.",
};
const shotNames = {
  foot: "Ayak",
  header: "Kafa",
  volley: "Vole",
  bicycle: "Rövaşata",
  freeKick: "Frikik",
  penalty: "Penaltı",
};
const options = {
  balanced: "Dengeli oyun",
  press: "Kısa pas × Önde pres",
  wings: "Erken orta × Yerden orta",
  direct: "Hızlı hücum × Derin blok",
};
const moments = [
  ["shot", "Şut"],
  ["save", "Kurtarış"],
  ["rebound", "İkinci şut"],
  ["freeKick", "Frikik"],
  ["cross", "Orta"],
  ["pass", "Pas"],
  ["dribble", "Dribling"],
  ["tackle", "Müdahale"],
  ["goal", "Gol"],
] as const;
type Review = NonNullable<Awaited<ReturnType<typeof prepareTrial>>>["review"];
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
  const [info, setInfo] = useState<{ end: number; goals: number[]; review: Review }>();
  const [version, setVersion] = useState<TrialVersion>("v60");
  const [scenario, setScenario] = useState<TrialPlan>("balanced");
  const [focus, setFocus] = useState<number | null>(null);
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
    const abort = new AbortController();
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
    void prepareTrial(el, () => closed, !!fallback, version, scenario, abort.signal)
      .then((g) => {
        if (!g || closed) return;
        game = g;
        c.time = Math.min(c.time, g.end);
        setInfo({ review: g.review, end: g.end, goals: g.goals.map((e) => e.t) });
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
      abort.abort();
      cancelAnimationFrame(raf);
      observer?.disconnect();
      el.removeEventListener("trialchange", wake);
      el.removeEventListener("webglcontextlost", lost);
      document.removeEventListener("visibilitychange", visible);
      game?.scene.dispose();
    };
  }, [retry, fallback, version, scenario]);
  function update(next: Partial<typeof controls.current>) {
    const c = Object.assign(controls.current, next);
    if (next.time !== undefined && next.time < 0) setFocus(null);
    play(!c.pause);
    test(c.test);
    setMode(c.mode);
    setSpeed(c.speed);
    canvas.current?.dispatchEvent(new Event("trialchange"));
  }
  function switchMatch(next: TrialVersion, plan: TrialPlan) {
    if (next === version && plan === scenario) return;
    const c = controls.current;
    if (plan !== scenario) {
      c.time = -OPENING;
      c.pause = false;
      c.speed = 1;
      setSpeed(1);
      play(true);
    }
    c.jump = true;
    setFocus(null);
    setInfo(undefined);
    setView(zero);
    save([]);
    fail("");
    notify("");
    setScenario(plan);
    setVersion(next);
    reload((n) => n + 1);
  }
  const review = info?.review;
  const shots = review?.shots ?? [];
  const selected = shots.find((s) => s.t === focus);
  const metres = (n: number) => n.toFixed(1).replace(".", ",") + " m";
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
      <fieldset
        disabled={testing}
        className="flex flex-wrap items-center gap-2 border-y border-slate-700 bg-slate-900 px-4 py-2"
      >
        <strong className="mr-auto text-xs tracking-wider text-teal-300">TASLAK · OYNANIŞ</strong>
        <select
          aria-label="Taktik eşleşmesi"
          className={button}
          value={scenario}
          onChange={(e) => switchMatch(version, e.target.value as TrialPlan)}
        >
          {Object.entries(options).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
        <div className="flex flex-wrap gap-1 rounded-lg bg-slate-950 p-1">
          {(Object.keys(versions) as TrialVersion[]).map((v) => (
            <button
              key={String(v)}
              aria-pressed={version === v}
              className={
                "min-h-9 rounded-md px-3 text-sm font-semibold " +
                (version === v ? "bg-teal-300 text-slate-950" : "text-slate-300 hover:text-white")
              }
              onClick={() => switchMatch(v, scenario)}
            >
              {versions[v]}
            </button>
          ))}
        </div>
        <p className="w-full text-xs text-slate-300">
          {descriptions[version]} Aynı kadrolar ve başlangıç tohumu. Geçişte süre korunur,
          pozisyonlar değişebilir.
        </p>
      </fieldset>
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
            {error || "Taslak maç hesaplanıyor…"}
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
              {!fallback && <option value="boots">Krampon yakın plan</option>}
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
        {review && (
          <fieldset
            disabled={testing}
            className="min-w-0 rounded-xl border border-slate-700 bg-slate-900 p-3"
          >
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <strong className="text-sm">Sonraki pozisyona git</strong>
              <span className="text-xs text-slate-300">
                Maç toplamı · {review.xg.toFixed(2).replace(".", ",")} xG
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-3 lg:grid-cols-9">
              {moments.map(([kind, label]) => {
                const list = review.marks.filter((m) => m.kind === kind);
                const m =
                  list.find(
                    (x) =>
                      x.t >
                      Math.max(
                        view.t,
                        focus !== null && Math.abs(view.t - focus) < 3.2 ? focus : -1,
                      ) +
                        0.01,
                  ) ?? list[0];
                return (
                  <button
                    disabled={!m}
                    key={kind}
                    className="rounded-lg border border-slate-700 bg-slate-800 p-2 text-left text-xs text-slate-300 hover:border-teal-300 disabled:opacity-40"
                    onClick={() => {
                      if (m) {
                        setFocus(m.t);
                        update({ time: Math.max(0, m.t - 3), speed: 1, jump: true, pause: false });
                      }
                    }}
                  >
                    {label}
                    <strong className="mt-1 block text-lg tabular-nums text-teal-300">
                      {list.length}
                    </strong>
                  </button>
                );
              })}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                className={button}
                onClick={() => {
                  setFocus(null);
                  update({ time: Math.max(0, view.t - 10), jump: true, pause: false });
                }}
              >
                10 sn geri
              </button>
              <button
                className={button}
                onClick={() => {
                  setFocus(null);
                  update({ time: review.half, jump: true, pause: false });
                }}
              >
                İkinci yarı
              </button>
              {focus !== null && !fallback && (
                <button
                  className={button}
                  onClick={() =>
                    update({
                      time: review.contactAt(focus),
                      mode: "boots",
                      jump: true,
                      pause: true,
                    })
                  }
                >
                  Yakın planda durdur
                </button>
              )}
              {focus !== null && (
                <button
                  className={button}
                  onClick={() =>
                    update({ time: Math.max(0, focus - 3), speed: 0.5, jump: true, pause: false })
                  }
                >
                  Seçili anı 0.5× izle
                </button>
              )}
            </div>
            {version !== "classic" && version !== "v53" && shots.length > 0 && (
              <div className="mt-3 border-t border-slate-700 pt-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-slate-100">
                    {version === "v54" ? "Ayak şutları" : "Tüm şutlar"} · {shots.length}
                  </strong>
                  <span className="text-teal-300">
                    35 m üzeri · {shots.filter((s) => s.distance > 35).length}
                  </span>
                </div>
                <select
                  aria-label="Şuta git"
                  className={button + " mt-2 w-full"}
                  value=""
                  onChange={(e) => {
                    const shot = shots[Number(e.target.value)];
                    if (!shot || e.target.value === "") return;
                    setFocus(shot.t);
                    update({ time: Math.max(0, shot.t - 3), speed: 1, jump: true, pause: false });
                  }}
                >
                  <option value="" disabled>
                    Şut seç ve 3 saniye öncesinden izle
                  </option>
                  {shots.map((s, i) => (
                    <option key={i} value={i}>
                      {formatMatchMinute(s)} · {s.side === "home" ? "Boğaz FK" : "Anadolu SK"} ·{" "}
                      {s.kind && shotNames[s.kind]} · {metres(s.distance)}
                    </option>
                  ))}
                </select>
                {selected && (
                  <p className="mt-2 text-slate-200" aria-live="polite">
                    {formatMatchMinute(selected)} · Şut {metres(selected.distance)}
                    {selected.gap !== undefined && " · Yatay mesafe " + metres(selected.gap)}
                    {selected.gap !== undefined && " · Top yüksekliği " + metres(selected.height)}
                    {selected.depth !== undefined &&
                      " · Kaleci çizgiden " + metres(selected.depth) + " önde"}
                    {selected.xg !== null &&
                      " · " + selected.xg.toFixed(3).replace(".", ",") + " xG"}
                  </p>
                )}
              </div>
            )}
            {view.t >= review.half &&
              review.adjustments.map((line) => (
                <p key={line} className="mt-2 text-sm text-teal-200">
                  {line}
                </p>
              ))}
          </fieldset>
        )}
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

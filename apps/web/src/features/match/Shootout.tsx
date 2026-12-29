import {
  SHOOTOUT_HIT,
  shootoutDurationMs,
  shootoutScore,
  shootoutView,
  shootoutWinner,
  type MatchDetail,
  type ShootoutKick,
  type ShootoutView,
  type Side,
} from "@kagz/shared";
import { Play } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { lineupNames } from "./report";

interface Names {
  homeName: string;
  awayName: string;
  /** Oyuncu id → ad. */
  names: ReadonlyMap<string, string>;
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const mix = (a: number, b: number, p: number) => a + (b - a) * p;

/** Vuruşun kaleye göre yeri (yalnızca görüntü): gol kalenin içine, kaçan dışarı gider. */
function aim(kick: ShootoutKick, index: number) {
  let hash = index * 7;
  for (const c of kick.playerId) hash = (hash * 31 + c.charCodeAt(0)) % 9973;
  const side = hash % 2 ? 1 : -1;
  const spread = (hash % 5) * 4;
  if (!kick.scored) return hash % 3 ? { x: 160 + side * 104, y: 62, side } : { x: 160, y: 8, side };
  return { x: 160 + side * (44 + spread), y: 50 + spread * 2, side };
}

/** Kale, kaleci ve top: atan koşar, `SHOOTOUT_HIT` anında top kaleye varır. */
function KickScene({
  kick,
  index,
  progress,
}: {
  kick: ShootoutKick;
  index: number;
  progress: number;
}) {
  const target = aim(kick, index);
  const run = clamp(progress / (SHOOTOUT_HIT - 0.12));
  const fly = clamp((progress - (SHOOTOUT_HIT - 0.12)) / 0.12);
  const x = mix(160, target.x, fly);
  const y = mix(160, target.y, fly);
  const color = kick.side === "home" ? "var(--color-home)" : "var(--color-away)";
  // Golde kaleci ters köşeye uzanır.
  const dive = -target.side * 55 * fly;
  return (
    <svg viewBox="0 0 320 190" aria-hidden className="block min-h-0 w-full flex-1">
      <rect y="110" width="320" height="80" fill="var(--color-success)" opacity="0.18" />
      <path d="M50 110H270M20 150H300" stroke="currentColor" opacity="0.35" fill="none" />
      <g stroke="currentColor" opacity="0.2">
        {Array.from({ length: 11 }, (_, i) => (
          <path key={`v${i}`} d={`M${80 + i * 16} 30V110`} />
        ))}
        {Array.from({ length: 5 }, (_, i) => (
          <path key={`h${i}`} d={`M80 ${46 + i * 14}H240`} />
        ))}
      </g>
      <path d="M80 110V30H240V110" fill="none" stroke="currentColor" strokeWidth="5" />
      <g
        transform={`translate(${160 + dive} ${84 + 8 * fly}) rotate(${-target.side * 65 * fly})`}
        stroke="var(--color-warning)"
        strokeWidth="7"
        strokeLinecap="round"
        fill="none"
      >
        <path d="M0 -12V8M0 8L-7 26M0 8L7 26M0 -8L-15 -18M0 -8L15 -18" />
        <circle cy="-22" r="4" fill="var(--color-warning)" />
      </g>
      <g
        transform={`translate(${mix(110, 146, run)} ${mix(172, 158, run)})`}
        stroke={color}
        strokeWidth="7"
        strokeLinecap="round"
        fill="none"
      >
        <path
          d={`M0 -20V0M0 0L${-6 - 5 * Math.sin(run * 25)} 18M0 0L${6 + 5 * Math.sin(run * 25)} 18`}
        />
        <path d="M-9 -8L0 -16L9 -8" />
        <circle cy="-31" r="4" fill={color} />
      </g>
      <circle cx={x} cy={y} r={mix(7, 5, fly)} fill="white" stroke="black" strokeWidth="1.5" />
    </svg>
  );
}

/** Takımın atışları: dolu yuvarlak gol, çarpı kaçan; ilk beş atışın yeri baştan görünür. */
function Marks({ kicks, side, label }: { kicks: ShootoutKick[]; side: Side; label: string }) {
  const mine = kicks.filter((k) => k.side === side);
  const slots = Array.from({ length: Math.max(5, mine.length) }, (_, i) => mine[i]);
  return (
    <ol aria-label={`${label} atışları`} className="flex flex-wrap gap-0.5 sm:gap-1">
      {slots.map((k, i) => (
        <li
          key={i}
          aria-label={k ? (k.scored ? "gol" : "kaçtı") : "atılmadı"}
          className={cn(
            "flex size-4 items-center justify-center rounded-full border text-[10px] sm:size-5 sm:text-xs leading-none font-bold",
            !k
              ? "border-border"
              : k.scored
                ? "border-success bg-success text-background"
                : "border-danger text-danger",
          )}
        >
          {k ? (k.scored ? "✓" : "×") : ""}
        </li>
      ))}
    </ol>
  );
}

/** Penaltı atışları sahnesi: skor, atışlar, sıradaki oyuncu ve vuruş. Saha alanını kaplar. */
export function ShootoutScene({ view, homeName, awayName, names }: Names & { view: ShootoutView }) {
  const { shown, current, progress } = view;
  const score = shootoutScore(shown);
  const winner = shootoutWinner(shown);
  const team = (s: Side) => (s === "home" ? homeName : awayName);
  const done = progress >= SHOOTOUT_HIT;
  // İki atış arasında (sonraki henüz gelmediyse) son vuruşun sonucu ekranda kalır.
  const kick = current ?? shown.at(-1) ?? null;
  const settled = !current || done;
  const taker = kick ? (names.get(kick.playerId) ?? "?") : "";
  return (
    <div
      data-shootout
      className="flex h-full min-h-0 flex-col gap-1.5 overflow-hidden rounded-lg bg-background p-3"
    >
      <h3 className="text-center text-xs font-bold tracking-wide text-muted uppercase">
        Penaltı atışları
      </h3>
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
        <div className="flex min-w-0 flex-col items-end gap-1">
          <span className="max-w-full truncate text-sm font-semibold text-home">{homeName}</span>
          <Marks kicks={shown} side="home" label={homeName} />
        </div>
        <span className="font-display text-3xl font-bold tabular-nums">
          {score.home} – {score.away}
        </span>
        <div className="flex min-w-0 flex-col items-start gap-1">
          <span className="max-w-full truncate text-sm font-semibold text-away">{awayName}</span>
          <Marks kicks={shown} side="away" label={awayName} />
        </div>
      </div>
      {kick ? (
        <KickScene
          kick={kick}
          index={current ? shown.length - (done ? 1 : 0) : shown.length - 1}
          progress={current ? progress : 1}
        />
      ) : (
        <div className="flex-1" />
      )}
      <p role="status" className="min-h-6 truncate text-center text-base font-bold">
        {winner && !current ? (
          `${team(winner)} penaltılarla kazandı`
        ) : !kick ? (
          "Penaltılar başlıyor…"
        ) : settled ? (
          <span className={kick.scored ? "text-success" : "text-danger"}>
            {taker}: {kick.scored ? "GOL!" : "kaçtı!"}
          </span>
        ) : (
          `${taker} (${team(kick.side)}) topun başında`
        )}
      </p>
    </div>
  );
}

/**
 * Maç raporunda penaltı atışları: skor, atış listesi ve atışları baştan oynatma. Atışları
 * kaydedilmemiş eski maçta yalnızca skor yazar.
 */
export function ShootoutCard({
  match,
  homeName,
  awayName,
}: {
  match: MatchDetail;
  homeName: string;
  awayName: string;
}) {
  const names = useMemo(() => lineupNames(match.lineups), [match.lineups]);
  const [elapsed, setElapsed] = useState<number | null>(null);
  const kicks = match.shootout?.kicks;
  const playing = elapsed !== null;
  useEffect(() => {
    if (!playing || !kicks) return;
    const started = performance.now();
    const length = shootoutDurationMs(kicks.length, 1);
    let raf = requestAnimationFrame(function tick(now) {
      const ms = Math.max(0, now - started);
      setElapsed(ms < length ? ms : null);
      if (ms < length) raf = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(raf);
  }, [playing, kicks]);
  if (!match.shootout || !kicks) return null;
  const { score } = match.shootout;
  return (
    <section
      aria-labelledby="shootout-title"
      className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 id="shootout-title" className="font-semibold">
          Penaltılar {score.home}–{score.away}
        </h3>
        {kicks.length > 0 && (
          <Button
            variant="outline"
            className="min-h-11"
            onClick={() => setElapsed(playing ? null : 0)}
          >
            {playing ? (
              "Kapat"
            ) : (
              <>
                <Play aria-hidden className="size-4" /> Atışları izle
              </>
            )}
          </Button>
        )}
      </div>
      {playing ? (
        <div className="mx-auto aspect-[4/3] w-full max-w-lg">
          <ShootoutScene
            view={shootoutView(kicks, elapsed, 1)}
            homeName={homeName}
            awayName={awayName}
            names={names}
          />
        </div>
      ) : (
        kicks.length > 0 && (
          <div className="grid grid-cols-2 gap-3 text-sm">
            {(["home", "away"] as const).map((side) => (
              <ol key={side} aria-label={side === "home" ? homeName : awayName}>
                {kicks
                  .filter((k) => k.side === side)
                  .map((k, i) => (
                    <li key={i} className="flex min-w-0 items-center gap-1.5 py-0.5">
                      <span
                        aria-label={k.scored ? "gol" : "kaçtı"}
                        className={cn("font-bold", k.scored ? "text-success" : "text-danger")}
                      >
                        {k.scored ? "✓" : "×"}
                      </span>
                      <span className="truncate">{names.get(k.playerId) ?? "?"}</span>
                    </li>
                  ))}
              </ol>
            ))}
          </div>
        )
      )}
    </section>
  );
}

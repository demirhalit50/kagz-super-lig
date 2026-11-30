import type { MatchDetail, MatchEvent, MatchReplay } from "@kagz/shared";
import { FastForward, Pause, Play } from "lucide-react";
import { useMemo } from "react";
import { Button } from "@/components/ui/button";
import { formatMinute } from "@/lib/format";
import { cn } from "@/lib/utils";
import { describeEvent } from "./commentary";
import { Pitch } from "./Pitch";
import { SPEEDS, computeLiveStats, interpolateFrame } from "./replay";
import { useReplayClock } from "./useReplayClock";

interface Props {
  match: MatchDetail;
  replay: MatchReplay | undefined;
  homeName: string;
  awayName: string;
}

/** Maç ekranı: 2D saha, skor, hız seçimi, topa sahip olma / xG şeridi ve anlatım akışı. */
export function MatchViewer({ match, replay, homeName, awayName }: Props) {
  const frames = useMemo(() => replay?.frames ?? [], [replay]);
  const interval = replay?.frameInterval ?? 0.5;
  const duration = frames.length ? (frames.length - 1) * interval : 90 * 60;
  const clock = useReplayClock(duration);

  const frame = useMemo(
    () => interpolateFrame(frames, clock.t, interval),
    [frames, clock.t, interval],
  );
  const live = useMemo(() => computeLiveStats(match.events, clock.t), [match.events, clock.t]);

  const names = useMemo(() => {
    const map = new Map<string, string>();
    for (const side of ["home", "away"] as const) {
      for (const p of match.lineups?.[side] ?? []) map.set(p.playerId, p.name);
    }
    return map;
  }, [match.lineups]);

  const feed = useMemo(() => {
    const name = (id: string | null) => (id ? (names.get(id) ?? "?") : "");
    const team = (s: MatchEvent["side"]) =>
      s === "home" ? homeName : s === "away" ? awayName : "";
    const out: { e: MatchEvent; text: string }[] = [];
    for (const e of match.events) {
      if (e.t > clock.t) break;
      const text = describeEvent(e, name, team);
      if (text) out.push({ e, text });
    }
    return out.reverse();
  }, [match.events, clock.t, names, homeName, awayName]);

  return (
    <div className="flex flex-col gap-3">
      {/* Skor tabelası */}
      <div className="flex items-center justify-between rounded-lg border border-border bg-surface px-4 py-3">
        <span className="w-1/3 truncate text-sm font-semibold text-home">{homeName}</span>
        <div className="text-center">
          <div className="font-display text-3xl font-bold tabular-nums" aria-live="polite">
            {live.score.home} – {live.score.away}
          </div>
          <div className="text-xs text-muted tabular-nums">{formatMinute(clock.t)}</div>
        </div>
        <span className="w-1/3 truncate text-right text-sm font-semibold text-away">
          {awayName}
        </span>
      </div>

      <Pitch frame={frame} lineups={match.lineups} />

      {/* Oynatma kontrolleri */}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="icon"
          onClick={clock.toggle}
          aria-label={clock.playing ? "Duraklat" : "Oynat"}
          disabled={!frames.length}
        >
          {clock.playing ? <Pause /> : <Play />}
        </Button>
        <div className="flex rounded-md border border-border" role="group" aria-label="Hız">
          {SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => clock.setSpeed(s)}
              aria-pressed={clock.speed === s}
              className={cn(
                "min-h-11 min-w-11 px-2 text-sm font-semibold tabular-nums",
                clock.speed === s ? "bg-surface-2 text-foreground" : "text-muted",
              )}
            >
              {s}x
            </button>
          ))}
        </div>
        <Button variant="outline" onClick={clock.jumpToEnd} className="ml-auto">
          <FastForward /> Sonuca atla
        </Button>
      </div>
      <input
        type="range"
        min={0}
        max={duration}
        step={1}
        value={clock.t}
        onChange={(e) => clock.setT(Number(e.target.value))}
        aria-label="Maç zamanı"
        className="h-11 w-full accent-[var(--color-home)]"
      />

      {/* Topa sahip olma ve xG şeridi */}
      <div className="grid gap-2 rounded-lg border border-border bg-surface p-3 text-xs">
        <StatBar
          label="Topa sahip olma"
          home={live.possession.home}
          away={live.possession.away}
          suffix="%"
        />
        <StatBar label="xG" home={live.xg.home} away={live.xg.away} />
        <StatBar label="Şut" home={live.shots.home} away={live.shots.away} />
      </div>

      {/* Anlatım akışı */}
      <section aria-label="Anlatım" className="rounded-lg border border-border bg-surface">
        <h2 className="border-b border-border px-3 py-2 text-sm font-bold">Anlatım</h2>
        <ol className="max-h-72 overflow-y-auto">
          {feed.length === 0 && <li className="px-3 py-3 text-sm text-muted">Maç başlamadı.</li>}
          {feed.map(({ e, text }) => (
            <li
              key={e.seq}
              className={cn(
                "flex gap-3 border-b border-border/60 px-3 py-2 text-sm last:border-0",
                e.type === "goal" && "bg-success/10 font-semibold",
              )}
            >
              <span className="w-8 shrink-0 text-right text-muted tabular-nums">{e.minute}'</span>
              <span
                className={cn(
                  "mt-1.5 size-2 shrink-0 rounded-full",
                  e.side === "home" ? "bg-home" : e.side === "away" ? "bg-away" : "bg-muted",
                )}
              />
              <span>{text}</span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

function StatBar({
  label,
  home,
  away,
  suffix = "",
}: {
  label: string;
  home: number;
  away: number;
  suffix?: string;
}) {
  const total = home + away;
  const pct = total > 0 ? (100 * home) / total : 50;
  return (
    <div>
      <div className="mb-1 flex justify-between tabular-nums">
        <span className="font-semibold text-home">
          {home}
          {suffix}
        </span>
        <span className="text-muted">{label}</span>
        <span className="font-semibold text-away">
          {away}
          {suffix}
        </span>
      </div>
      <div className="flex h-2 overflow-hidden rounded-full bg-away">
        <div className="bg-home transition-[width] duration-300" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

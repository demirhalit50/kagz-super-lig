import type { MatchDetail, MatchEvent, MatchReplay } from "@kagz/shared";
import { FastForward, Pause, Play } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { formatMinute } from "@/lib/format";
import { cn } from "@/lib/utils";
import { describeEvent } from "./commentary";
import { ConditionPanel } from "./ConditionPanel";
import { enterLandscape } from "./landscape";
import { Pitch } from "./Pitch";
import { PressureChart } from "./PressureChart";
import {
  SPEEDS,
  ballCarrier,
  computeLiveStats,
  computePressure,
  conditionAt,
  eventCountAt,
  goalTimes,
  interpolateFrame,
} from "./replay";
import { useReplayClock } from "./useReplayClock";

const PANEL_TABS = [
  { id: "feed", label: "Anlatım" },
  { id: "stats", label: "İstatistik" },
  { id: "condition", label: "Kondisyon" },
] as const;
type PanelId = (typeof PANEL_TABS)[number]["id"];

interface Props {
  match: MatchDetail;
  replay: MatchReplay | undefined;
  replayLoading?: boolean;
  homeName: string;
  awayName: string;
}

/**
 * Maç ekranı: 2D saha, skor, hız seçimi (1x/2x), gol duraklaması ve sekmeli paneller
 * (anlatım; topa sahip olma, xG, baskı grafiği; kondisyon). Geniş alanda (yatay telefon, masaüstü) saha solda, paneller sağda durur.
 */
export function MatchViewer({ match, replay, replayLoading, homeName, awayName }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const frames = useMemo(() => replay?.frames ?? [], [replay]);
  const interval = replay?.frameInterval ?? 0.5;
  const duration = frames.length ? (frames.length - 1) * interval : 90 * 60;
  const goals = useMemo(() => goalTimes(match.events), [match.events]);
  const goalSeconds = useMemo(() => goals.map((g) => g.t), [goals]);
  const clock = useReplayClock(duration, goalSeconds);

  const frame = useMemo(
    () => interpolateFrame(frames, clock.t, interval),
    [frames, clock.t, interval],
  );

  // Olaya bağlı her şey yalnızca yeni bir olay gerçekleştiğinde yeniden hesaplanır.
  const count = eventCountAt(match.events, clock.t);
  const countT = count > 0 ? match.events[count - 1]!.t : 0;
  const live = useMemo(() => computeLiveStats(match.events, countT), [match.events, countT]);
  const carrier = useMemo(
    () => ballCarrier(match.events, count, match.lineups),
    [match.events, count, match.lineups],
  );

  const [panel, setPanel] = useState<PanelId>("feed");
  const fullPressure = useMemo(() => computePressure(match.events), [match.events]);
  const pressureMax = useMemo(
    () => Math.max(1, ...fullPressure.map((s) => Math.max(s.home, s.away))),
    [fullPressure],
  );
  const pressure = useMemo(() => computePressure(match.events, countT), [match.events, countT]);
  const conditionMinute = Math.floor(clock.t / 60);
  const condition = useMemo(
    () => conditionAt(replay?.condition, conditionMinute * 60),
    [replay?.condition, conditionMinute],
  );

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
    for (let i = 0; i < count; i++) {
      const e = match.events[i]!;
      const text = describeEvent(e, name, team);
      if (text) out.push({ e, text });
    }
    return out.reverse();
  }, [match.events, count, names, homeName, awayName]);

  const lastGoal = clock.goalHold ? feed.find((f) => f.e.type === "goal") : undefined;
  const ready = frames.length > 0;

  const onPlay = () => {
    if (!clock.playing) void enterLandscape(rootRef.current?.closest(".landscape-stage") ?? null);
    clock.toggle();
  };

  return (
    <div ref={rootRef} className="@container h-full">
      <div className="flex flex-col gap-3 @2xl:grid @2xl:h-full @2xl:grid-cols-[minmax(0,1fr)_minmax(220px,30%)] @2xl:gap-3">
        <div className="flex min-h-0 flex-col gap-2">
          {/* Skor tabelası */}
          <div className="flex items-center justify-between rounded-lg border border-border bg-surface px-3 py-2">
            <span className="w-1/3 truncate text-sm font-semibold text-home">{homeName}</span>
            <div className="text-center">
              <div
                className="font-display text-2xl font-bold tabular-nums @2xl:text-xl"
                aria-live="polite"
              >
                {live.score.home} – {live.score.away}
              </div>
              <div className="text-xs text-muted tabular-nums">{formatMinute(clock.t)}</div>
            </div>
            <span className="w-1/3 truncate text-right text-sm font-semibold text-away">
              {awayName}
            </span>
          </div>

          {/* Saha */}
          <div className="relative flex min-h-0 items-center justify-center @2xl:flex-1">
            <Pitch
              frame={frame}
              lineups={match.lineups}
              carrier={carrier}
              className="@2xl:h-full @2xl:w-auto @2xl:max-w-full"
            />
            {!ready && (
              <div className="absolute inset-0 flex items-center justify-center rounded-lg bg-background/60 text-sm text-muted">
                {replayLoading ? "Maç yükleniyor…" : "Tekrar verisi yok."}
              </div>
            )}
            {lastGoal && (
              <div
                role="status"
                className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center rounded-lg bg-background/40"
              >
                <span
                  className={cn(
                    "font-display text-5xl font-bold tracking-wide drop-shadow",
                    lastGoal.e.side === "home" ? "text-home" : "text-away",
                  )}
                >
                  GOL!
                </span>
                <span className="mt-1 max-w-[80%] text-center text-sm font-semibold">
                  {lastGoal.text}
                </span>
              </div>
            )}
          </div>

          {/* Oynatma kontrolleri */}
          <div className="flex items-center gap-2">
            <Button
              size="icon"
              onClick={onPlay}
              aria-label={clock.playing ? "Duraklat" : "Oynat"}
              disabled={!ready}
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
            <Timeline
              value={clock.t}
              duration={duration}
              goals={goals}
              onChange={clock.setT}
              className="hidden flex-1 @2xl:block"
            />
            <Button
              variant="outline"
              onClick={clock.jumpToEnd}
              className="ml-auto"
              disabled={!ready}
            >
              <FastForward /> <span className="@2xl:sr-only">Sonuca atla</span>
            </Button>
          </div>
          <Timeline
            value={clock.t}
            duration={duration}
            goals={goals}
            onChange={clock.setT}
            className="@2xl:hidden"
          />
        </div>

        <div className="flex min-h-0 flex-col rounded-lg border border-border bg-surface">
          {/* Panel sekmeleri */}
          <div role="tablist" aria-label="Maç panelleri" className="flex border-b border-border">
            {PANEL_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`tab-${tab.id}`}
                aria-selected={panel === tab.id}
                aria-controls={`panel-${tab.id}`}
                onClick={() => setPanel(tab.id)}
                className={cn(
                  "min-h-11 flex-1 border-b-2 px-2 text-sm font-semibold",
                  panel === tab.id
                    ? "border-home text-foreground"
                    : "border-transparent text-muted",
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div
            role="tabpanel"
            id={`panel-${panel}`}
            aria-labelledby={`tab-${panel}`}
            className="max-h-80 min-h-0 overflow-y-auto @2xl:max-h-none @2xl:flex-1"
          >
            {panel === "feed" && (
              <ol>
                {feed.length === 0 && (
                  <li className="px-3 py-3 text-sm text-muted">Maç başlamadı.</li>
                )}
                {feed.map(({ e, text }) => (
                  <li
                    key={e.seq}
                    className={cn(
                      "flex gap-3 border-b border-border/60 px-3 py-2 text-sm last:border-0",
                      e.type === "goal" && "bg-success/10 font-semibold",
                    )}
                  >
                    <span className="w-8 shrink-0 text-right text-muted tabular-nums">
                      {e.minute}'
                    </span>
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
            )}

            {panel === "stats" && (
              <div className="grid gap-3 p-3 text-xs">
                <StatBar
                  label="Topa sahip olma"
                  home={live.possession.home}
                  away={live.possession.away}
                  suffix="%"
                />
                <StatBar label="xG" home={live.xg.home} away={live.xg.away} />
                <StatBar label="Şut" home={live.shots.home} away={live.shots.away} />
                <PressureChart
                  slices={pressure}
                  totalSlices={fullPressure.length}
                  max={pressureMax}
                />
              </div>
            )}

            {panel === "condition" && (
              <ConditionPanel
                sample={condition}
                lineups={match.lineups}
                homeName={homeName}
                awayName={awayName}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Maç zamanı çubuğu; gollerin yeri takım renginde işaretlenir. */
function Timeline({
  value,
  duration,
  goals,
  onChange,
  className,
}: {
  value: number;
  duration: number;
  goals: { t: number; side: MatchEvent["side"] }[];
  onChange: (t: number) => void;
  className?: string;
}) {
  return (
    <div className={cn("relative", className)}>
      <input
        type="range"
        min={0}
        max={duration}
        step={1}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label="Maç zamanı"
        className="block h-11 w-full accent-[var(--color-home)]"
      />
      {goals.map((g, i) => (
        <span
          key={i}
          aria-hidden
          className={cn(
            "pointer-events-none absolute top-1 h-2 w-1 -translate-x-1/2 rounded-full",
            g.side === "home" ? "bg-home" : "bg-away",
          )}
          style={{ left: `${(100 * g.t) / duration}%` }}
        />
      ))}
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

import type { MatchEvent, MatchLineups, PositionFrame } from "@kagz/shared";
import { ChevronDown, ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { lineupNames } from "@/features/match/report";
import { Brawl3DViewer, Chance3DViewer, Goal3DViewer } from "./Goal3DViewer";
import { highlightMoments, momentLabel, type HighlightMode } from "./highlights";
import type { Kit } from "./players";

/** Bir an bitince sıradakine geçmeden önce beklenen süre (ms). */
const NEXT_DELAY_MS = 1200;

export interface Highlights3DProps {
  events: MatchEvent[];
  frames: PositionFrame[];
  frameInterval: number;
  lineups: MatchLineups | null;
  home: Kit;
  away: Kit;
  /** İki kulüp: golde gol müziği çalar (GAME_DESIGN › Ses ve müzik). */
  homeClubId?: string;
  awayClubId?: string;
}

/**
 * 3D maç özeti (GAME_DESIGN › 3D gol tekrarı › 3D maç özeti): goller, kavga ve büyük fırsatlar
 * maç saatine göre sırayla oynar; biri bitince kısa bir aradan sonra sıradaki başlar. Önceki /
 * sonraki düğmeleriyle anlar arasında gezilir.
 */
export function Highlights3D(props: Highlights3DProps) {
  const { events, lineups } = props;
  const [mode, setMode] = useState<HighlightMode>("extended");
  const lists = useMemo(
    () => ({
      extended: highlightMoments(events, "extended"),
      short: highlightMoments(events),
      all: highlightMoments(events, "all"),
    }),
    [events],
  );
  const moments = lists[mode];
  const [intro, setIntro] = useState(true);
  const names = useMemo(() => lineupNames(lineups), [lineups]);
  const [index, setIndex] = useState(0);
  const [restart, setRestart] = useState(0);
  const [finished, setFinished] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const go = useCallback((i: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setFinished(false);
    setIntro(false);
    setIndex(i);
  }, []);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const last = moments.length - 1;
  const onEnd = useCallback(() => {
    if (index >= last) {
      setFinished(true);
      return;
    }
    timer.current = setTimeout(() => go(index + 1), NEXT_DELAY_MS);
  }, [index, last, go]);

  if (!moments.length) {
    return <p className="text-sm text-muted">Bu maçta özetlenecek gol ya da büyük fırsat yok.</p>;
  }
  const m = moments[Math.min(index, last)]!;
  const nameOf = (id: string | null) => (id ? (names.get(id) ?? "?") : "?");
  const display = (item: typeof m) => {
    const label = momentLabel(item, nameOf);
    return item.distance === undefined
      ? label
      : label + " · " + item.distance.toFixed(1).replace(".", ",") + " m";
  };
  const label = display(m);
  const shared = { ...props, onEnd, intro };

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex items-center gap-1 text-xs">
        <select
          className="min-w-0 max-w-[36%] rounded-lg border border-border bg-slate-900 px-2 py-2 font-semibold text-emerald-300"
          aria-label="Özet türü"
          value={mode}
          onChange={(e) => {
            const next = e.target.value as HighlightMode;
            setMode(next);
            go(0);
          }}
        >
          <option value="extended">Geniş özet ({lists.extended.length})</option>
          <option value="all" disabled={!lists.all.length}>
            Tüm şutlar ({lists.all.length})
          </option>
          <option value="short" disabled={!lists.short.length}>
            Kısa özet ({lists.short.length})
          </option>
        </select>
        <Button
          variant="secondary"
          size="icon"
          aria-label="Önceki an"
          disabled={index === 0}
          onClick={() => go(index - 1)}
        >
          <ChevronLeft />
        </Button>
        <div className="relative flex min-w-0 flex-1 items-center gap-1 rounded-lg border border-border px-2 py-2 focus-within:ring-2 focus-within:ring-home">
          <p aria-live="polite" className="min-w-0 flex-1 truncate text-sm">
            <span className="text-muted tabular-nums">
              {index + 1}/{moments.length} ·{" "}
            </span>
            <span className={m.side === "home" ? "text-home" : "text-away"}>{label}</span>
            {finished && <span className="text-muted"> · Özet bitti</span>}
          </p>
          <ChevronDown className="size-4 shrink-0" />
          <select
            aria-label="Pozisyona git"
            className="absolute inset-0 size-full cursor-pointer bg-slate-900 text-white opacity-0"
            value={index}
            onChange={(e) => go(Number(e.target.value))}
          >
            {moments.map((item, i) => (
              <option key={i} value={i}>
                {i + 1}. {display(item)}
              </option>
            ))}
          </select>
        </div>
        {finished ? (
          <Button
            variant="secondary"
            size="icon"
            aria-label="Özeti baştan izle"
            onClick={() => {
              setRestart((r) => r + 1);
              go(0);
              setIntro(true);
            }}
          >
            <RotateCcw />
          </Button>
        ) : (
          <Button
            variant="secondary"
            size="icon"
            aria-label="Sonraki an"
            disabled={index >= last}
            onClick={() => go(index + 1)}
          >
            <ChevronRight />
          </Button>
        )}
      </div>
      <div className="min-h-0 flex-1" key={mode + restart}>
        {m.kind === "goal" ? (
          <Goal3DViewer key={index} {...shared} goalT={m.t} />
        ) : m.kind === "chance" ? (
          <Chance3DViewer key={index} {...shared} shotT={m.t} />
        ) : (
          <Brawl3DViewer key={index} {...shared} brawlT={m.t} />
        )}
      </div>
    </div>
  );
}

import { motionRoster } from "../goal3d/player-motion";
import {
  matchPeriods,
  type MatchCommentary,
  type MatchDetail,
  type MatchEvent,
  type MatchReplay,
} from "@kagz/shared";
import { FastForward, Maximize, Pause, Play } from "lucide-react";
import { MatchOpening, type OpeningData } from "./MatchOpening";
import { useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useClub } from "@/hooks/queries";
import { formatMinute } from "@/lib/format";
import { cn } from "@/lib/utils";
import { enterLandscape } from "./landscape";
import { MatchStage } from "./MatchStage";
import { SPEEDS, goalTimes } from "./replay";
import { useReplayClock } from "./useReplayClock";

interface Props {
  opening?: OpeningData | null;
  match: MatchDetail;
  replay: MatchReplay | undefined;
  replayLoading?: boolean;
  /** Yapay zeka spiker anlatımı; hazır değilse kısa anlatım. */
  commentary?: MatchCommentary;
  homeName: string;
  awayName: string;
  /** Tekrarın başlayacağı saniye (ör. haftanın golü bağlantısı). */
  startAt?: number;
}

/**
 * Oynanmış maçın tekrarı: ortak maç gövdesi (`MatchStage`) + oynat/duraklat, serbest hız seçimi
 * (1x/2x), zaman çubuğu ve "Sonuca atla" (GAME_DESIGN: maç bittikten sonra herkes kendi hızını seçer).
 */
export function MatchViewer({
  match,
  replay,
  replayLoading,
  commentary,
  homeName,
  awayName,
  startAt = 0,
  opening,
}: Props) {
  const aiCommentary = useMemo(
    () =>
      commentary?.status === "ready" && commentary.author
        ? {
            author: commentary.author,
            lines: new Map(commentary.lines.map((l) => [l.seq, l.text])),
          }
        : null,
    [commentary],
  );
  const rootRef = useRef<HTMLDivElement>(null);
  // Kadrolar ve Diziliş panellerinde güç: iki kulübün herkese açık kadrosundan (bugünkü güç).
  const home = useClub(match.fixture.homeClubId);
  const away = useClub(match.fixture.awayClubId);
  const profiles = useMemo(
    () => motionRoster(home.data?.players, away.data?.players),
    [home.data, away.data],
  );
  const abilities = useMemo(
    () =>
      new Map(
        [...(home.data?.players ?? []), ...(away.data?.players ?? [])].map((p) => [
          p.id,
          p.currentAbility,
        ]),
      ),
    [home.data, away.data],
  );
  const frames = useMemo(() => replay?.frames ?? [], [replay]);
  const interval = replay?.frameInterval ?? 0.5;
  const duration = frames.length ? (frames.length - 1) * interval : 90 * 60;
  const goals = useMemo(() => goalTimes(match.events), [match.events]);
  const goalSeconds = useMemo(() => goals.map((g) => g.t), [goals]);
  const clock = useReplayClock(duration, goalSeconds, startAt);
  const periods = useMemo(() => matchPeriods(match.events), [match.events]);
  const timeline = {
    value: clock.t,
    duration,
    goals,
    halfAt: periods.firstHalfEnd,
    label: (t: number) => formatMinute(t, periods),
    onChange: clock.setT,
  };
  const ready = frames.length > 0;

  const [intro, setIntro] = useState<"ready" | "show" | "done">("ready");
  const onPlay = () => {
    if (!clock.playing) void enterLandscape(rootRef.current?.closest(".landscape-stage") ?? null);
    if (
      intro === "ready" &&
      opening &&
      startAt === 0 &&
      clock.t === 0 &&
      clock.seekKey === 0 &&
      !clock.playing
    ) {
      setIntro("show");
      return;
    }
    clock.toggle();
  };

  return (
    <div ref={rootRef} className="relative h-full">
      {intro === "show" && opening && (
        <MatchOpening
          data={opening}
          onFinish={() => {
            setIntro("done");
            clock.toggle();
          }}
        />
      )}
      <MatchStage
        events={match.events}
        lineups={match.lineups}
        frames={frames}
        interval={interval}
        t={clock.t}
        goalHold={clock.goalHold}
        playing={clock.playing}
        seekKey={clock.seekKey}
        condition={replay?.condition}
        homeName={homeName}
        awayName={awayName}
        fixtureId={match.fixture.id}
        homeClubId={match.fixture.homeClubId}
        awayClubId={match.fixture.awayClubId}
        abilities={abilities}
        profiles={profiles}
        shotPowers={match.shotPowers}
        aiCommentary={aiCommentary}
        overlay={ready ? null : replayLoading ? "Maç yükleniyor…" : "Tekrar verisi yok."}
        controls={
          <>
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
              <Timeline {...timeline} className="hidden flex-1 match-wide:block" />
              <Button
                variant="outline"
                onClick={clock.jumpToEnd}
                className="ml-auto"
                disabled={!ready}
              >
                <FastForward /> <span className="match-wide:sr-only">Sonuca atla</span>
              </Button>
              <Button
                variant="outline"
                size="icon"
                aria-label="Tam ekran"
                onClick={() =>
                  void enterLandscape(rootRef.current?.closest(".landscape-stage") ?? null)
                }
              >
                <Maximize />
              </Button>
            </div>
            <Timeline {...timeline} className="match-wide:hidden" />
          </>
        }
      />
    </div>
  );
}

/** Maç zamanı çubuğu; gollerin yeri takım renginde, devre arası çizgiyle işaretlenir. */
function Timeline({
  value,
  duration,
  goals,
  halfAt,
  label,
  onChange,
  className,
}: {
  value: number;
  duration: number;
  goals: { t: number; side: MatchEvent["side"] }[];
  /** Devre arasının maç saati (ikinci yarının başı). */
  halfAt: number | null;
  /** Ekran okuyucu için dakika ("45+2'"). */
  label: (t: number) => string;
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
        aria-valuetext={label(value)}
        className="block h-11 w-full accent-[var(--color-home)]"
      />
      {halfAt !== null && halfAt < duration && (
        <span
          aria-hidden
          className="pointer-events-none absolute top-1 h-2 w-px -translate-x-1/2 bg-muted"
          style={{ left: `${(100 * halfAt) / duration}%` }}
        />
      )}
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

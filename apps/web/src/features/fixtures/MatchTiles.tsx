import {
  formatMatchMinute,
  type Club,
  type Fixture,
  type LiveRoundMatch,
  type LiveStandingRow,
} from "@kagz/shared";
import { ArrowDown, ArrowUp, Play } from "lucide-react";
import { Link } from "react-router";
import { MatchdayBadge } from "@/components/ClubBadge";
import { DerbyBadge, useDerbyLookup } from "@/features/derby/Derby";
import { ScenePhoto } from "@/features/scene/ScenePhoto";
import { formatKickoff } from "@/lib/format";
import { cn } from "@/lib/utils";

interface MatchProps {
  fixture: Fixture;
  clubs: Map<string, Club>;
  /** Aynı haftanın canlı skorları (`useRoundLiveScores`): tıklamadan skor ve dakika görünür. */
  live?: LiveRoundMatch;
}

/** Maçın ekranda yazan hâli: skor (varsa) ve altındaki kısa durum. */
function useMatchView({ fixture, clubs, live }: MatchProps) {
  const derby = !!useDerbyLookup()(fixture.homeClubId, fixture.awayClubId);
  const running = live ? live.phase === "live" : fixture.status === "live";
  const score = live && live.phase !== "waiting" ? live.score : (fixture.score ?? null);
  const kickoff = formatKickoff(fixture.scheduledAt).split(" ");
  const time = kickoff.pop()!;
  const minute = running && live?.clock ? formatMatchMinute(live.clock) : null;
  const state =
    fixture.status === "cancelled"
      ? "İPTAL"
      : fixture.forfeit
        ? "HÜKMEN"
        : running
          ? "Canlı"
          : score
            ? "Bitti"
            : kickoff.join(" ");
  return {
    home: clubs.get(fixture.homeClubId),
    away: clubs.get(fixture.awayClubId),
    derby,
    running,
    score,
    time,
    minute,
    state,
  };
}

/** Kendi maçın: iki kulübün rengiyle boyanmış stadyum, büyük armalar ve skor. */
export function OwnMatchPoster(props: MatchProps) {
  const { home, away, derby, running, score, time, minute, state } = useMatchView(props);
  return (
    <Link
      to={`/matches/${props.fixture.id}`}
      aria-current="true"
      className="relative isolate flex flex-col gap-4 overflow-hidden rounded-3xl p-4"
    >
      <ScenePhoto
        photo="stadium"
        color={home?.primaryColor ?? "var(--color-home)"}
        away={away?.primaryColor ?? "var(--color-away)"}
      />
      <span className="flex min-h-6 items-center gap-2">
        <span
          className={cn(
            "rounded-md px-2 py-0.5 text-xs font-bold text-white",
            running ? "bg-red-600" : "bg-black/55",
          )}
        >
          {running ? `CANLI${minute ? ` ${minute}` : ""}` : state}
        </span>
        {derby && <DerbyBadge />}
      </span>
      <span className="scene-text grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-center text-white">
        {[home, away].map((club, i) => (
          <span
            key={i}
            className={cn("flex min-w-0 flex-col items-center gap-2", i === 1 && "col-start-3")}
          >
            {club && <MatchdayBadge club={club} size="card" />}
            <span className="line-clamp-2 text-sm font-semibold break-words">
              {club?.name ?? "?"}
            </span>
          </span>
        ))}
        <b className="col-start-2 row-start-1 font-display text-5xl whitespace-nowrap tabular-nums">
          {score ? `${score.home} – ${score.away}` : <span className="text-4xl">{time}</span>}
        </b>
      </span>
      <span className="flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-white font-bold text-slate-900">
        {running && <Play className="size-5 fill-current" aria-hidden />}
        {running
          ? typeof WebGL2RenderingContext !== "undefined"
            ? "3D izle"
            : "Maçı izle"
          : score
            ? "Maç raporu"
            : "Maça git"}
      </span>
    </Link>
  );
}

/** Diğer maç: iki arma, ortada skor ya da saat. Takım adları kısa yazılır. */
export function MatchTile(props: MatchProps) {
  const { home, away, derby, running, score, time, minute, state } = useMatchView(props);
  const lost = (side: "home" | "away") =>
    !running && !!score && score[side] < score[side === "home" ? "away" : "home"];
  return (
    <Link
      to={`/matches/${props.fixture.id}`}
      className={cn(
        "flex min-h-28 flex-col items-center justify-center gap-1.5 rounded-2xl border bg-surface px-2 py-3 hover:bg-surface-2",
        running ? "border-success/40" : "border-border",
      )}
    >
      <span className="grid w-full grid-cols-[1fr_auto_1fr] items-center gap-1">
        {[home, away].map((club, i) => (
          <span
            key={i}
            className={cn(
              "flex min-w-0 flex-col items-center gap-1",
              i === 1 && "col-start-3",
              lost(i === 0 ? "home" : "away") && "opacity-55",
            )}
          >
            {club && <MatchdayBadge club={club} size="lg" />}
            <span className="sr-only">{club?.name ?? "?"}</span>
          </span>
        ))}
        <b
          className={cn(
            "col-start-2 row-start-1 font-display whitespace-nowrap tabular-nums",
            score ? "text-2xl" : "text-lg",
          )}
        >
          {score
            ? `${score.home} – ${score.away}`
            : props.fixture.status === "cancelled"
              ? "–"
              : time}
        </b>
      </span>
      <span
        className={cn(
          "flex items-center gap-1.5 text-xs font-semibold tabular-nums",
          running ? "text-success" : "text-muted",
        )}
      >
        {running && <span aria-hidden className="fixture-dot size-1.5 rounded-full bg-current" />}
        <span>{state}</span>
        {minute && <span>{minute}</span>}
        {derby && <DerbyBadge />}
      </span>
    </Link>
  );
}

/** Maçlar şu anki skorla biterse puan tablosu (sunucunun canlı tablosu): ilk üç ve kendi sıran. */
export function LiveTable({
  rows,
  clubs,
  ownClubId,
}: {
  rows: readonly LiveStandingRow[];
  clubs: Map<string, Club>;
  ownClubId: string | null;
}) {
  const shown = rows.filter((r, i) => i < 5 || r.clubId === ownClubId);
  if (shown.length === 0) return null;
  return (
    <section aria-labelledby="live-table-title">
      <h2 id="live-table-title" className="mb-1 font-display text-base font-semibold">
        Maçlar böyle biterse
      </h2>
      <ol aria-label="Canlı puan tablosu">
        {shown.map((r) => {
          const club = clubs.get(r.clubId);
          const move = r.previousPosition - r.position;
          const Arrow = move > 0 ? ArrowUp : ArrowDown;
          return (
            <li
              key={r.clubId}
              className={cn(
                "flex min-h-12 items-center gap-3 border-b border-border/60 px-2",
                r.clubId === ownClubId && "rounded-lg bg-home/15 font-semibold",
              )}
            >
              <b className="w-5 font-display tabular-nums">{r.position}</b>
              {club && <MatchdayBadge club={club} size="sm" />}
              <span className="min-w-0 flex-1 truncate text-sm">{club?.name ?? "?"}</span>
              {move !== 0 && (
                <span
                  aria-label={`${Math.abs(move)} sıra ${move > 0 ? "yükseldi" : "düştü"}`}
                  className={cn(
                    "flex items-center text-xs font-semibold tabular-nums",
                    move > 0 ? "text-success" : "text-danger",
                  )}
                >
                  <Arrow className="size-3.5" aria-hidden />
                  {Math.abs(move)}
                </span>
              )}
              <b className="w-7 text-right font-display text-lg tabular-nums">{r.points}</b>
            </li>
          );
        })}
      </ol>
      <Link
        to="/fixtures?view=table"
        className="flex min-h-11 items-center justify-end px-1 text-sm text-home"
      >
        Tüm tablo
      </Link>
    </section>
  );
}

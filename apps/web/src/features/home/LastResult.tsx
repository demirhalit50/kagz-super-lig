import { formatMatchMinute, type Club, type Fixture } from "@kagz/shared";
import { ChevronDown, Star } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { Skeleton } from "@/components/ui/skeleton";
import { useMatch } from "@/hooks/queries";
import { lineupNames, reportGoals } from "@/features/match/report";

function Report({ id }: { id: string }) {
  const { data, isLoading } = useMatch(id);
  if (isLoading) return <Skeleton className="h-14" />;
  if (!data || data.fixture.status !== "played") return <p>Maç özeti yüklenemedi.</p>;
  const goals = reportGoals(data);
  const best = data.playerOfTheMatchId && lineupNames(data.lineups).get(data.playerOfTheMatchId);
  const stats = data.stats;
  return (
    <div className="flex flex-col gap-2 text-xs text-muted">
      {goals.length > 0 && (
        <div className="grid grid-cols-2 gap-3">
          {(["home", "away"] as const).map((side) => (
            <ul key={side} className={side === "away" ? "text-right" : ""}>
              {goals
                .filter((g) => g.side === side)
                .map((g, i) => (
                  <li key={i}>
                    {g.name}
                    {g.ownGoal ? " (KK)" : ""}{" "}
                    <span className="text-foreground">{formatMatchMinute(g)}</span>
                  </li>
                ))}
            </ul>
          ))}
        </div>
      )}
      {best && (
        <p className="flex items-center justify-center gap-1 text-warning">
          <Star aria-hidden className="size-3" />
          Maçın oyuncusu · {best}
        </p>
      )}
      {stats && (
        <dl className="space-y-1">
          {(
            [
              ["Şut", stats.shots],
              ["İsabetli şut", stats.shotsOnTarget],
              ["Topa sahip olma", stats.possession],
            ] as const
          ).map(([key, v]) => {
            const fmt = (n: number) => (key === "Topa sahip olma" ? "%" + Math.round(n) : n);
            return (
              <div key={key} className="grid grid-cols-[1fr_auto_1fr] items-center text-center">
                <dt className="col-start-2">{key}</dt>
                <dd className="col-start-1 row-start-1 text-left font-semibold text-foreground">
                  {fmt(v.home)}
                </dd>
                <dd className="col-start-3 row-start-1 text-right font-semibold text-foreground">
                  {fmt(v.away)}
                </dd>
              </div>
            );
          })}
        </dl>
      )}
    </div>
  );
}

export function LastResult({
  fixtures,
  clubId,
  clubs,
}: {
  fixtures: Fixture[];
  clubId: string;
  clubs: Map<string, Club>;
}) {
  const [open, setOpen] = useState(false);
  const game = fixtures
    .filter(
      (f) =>
        f.status === "played" && f.score && (f.homeClubId === clubId || f.awayClubId === clubId),
    )
    .sort((a, b) => Date.parse(b.scheduledAt) - Date.parse(a.scheduledAt))[0];
  if (!game?.score) return null;
  return (
    <div className="rounded-xl border border-border bg-surface px-3 sm:px-5">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex min-h-14 w-full items-center gap-2 py-2 text-xs sm:text-sm"
      >
        <span className="shrink-0 text-muted">Son maç</span>
        <span className="flex min-w-0 flex-1 items-center justify-center gap-2 font-semibold">
          <span className="min-w-0 flex-1 truncate text-right">
            <span className="max-sm:sr-only">
              {clubs.get(game.homeClubId)?.name ?? "Ev sahibi"}
            </span>
            <span aria-hidden className="sm:hidden">
              {clubs.get(game.homeClubId)?.shortName ?? "Ev sahibi"}
            </span>
          </span>
          <b className="shrink-0 rounded-md bg-surface-2 px-2 py-1 font-display text-base tabular-nums">
            {game.score.home} – {game.score.away}
          </b>
          <span className="min-w-0 flex-1 truncate text-left">
            <span className="max-sm:sr-only">
              {clubs.get(game.awayClubId)?.name ?? "Deplasman"}
            </span>
            <span aria-hidden className="sm:hidden">
              {clubs.get(game.awayClubId)?.shortName ?? "Deplasman"}
            </span>
          </span>
        </span>
        <ChevronDown
          aria-hidden
          className={
            "size-4 shrink-0 text-muted motion-safe:transition-transform " +
            (open ? "rotate-180" : "")
          }
        />
      </button>
      {open && (
        <div className="border-t border-border pt-3">
          {game.forfeit ? (
            <p className="text-center text-sm">Hükmen sonuçlandı</p>
          ) : (
            <Report key={game.id} id={game.id} />
          )}
          <Link
            to={"/matches/" + game.id}
            className="flex min-h-11 items-center justify-center text-sm text-home"
          >
            Maç raporuna git
          </Link>
        </div>
      )}
    </div>
  );
}

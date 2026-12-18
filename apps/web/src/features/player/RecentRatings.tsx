import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { useQueries } from "@tanstack/react-query";
import { Link } from "react-router";
import { type Club, type Fixture } from "@kagz/shared";
import { Skeleton } from "@/components/ui/skeleton";
import { useFixtures } from "@/hooks/queries";
import { api } from "@/lib/api";
import { ratingTone } from "@/features/match/report";
import { formatKickoff } from "@/lib/format";

export function recentGames(fixtures: Fixture[], clubId: string) {
  return fixtures
    .filter(
      (f) =>
        f.status === "played" && !f.forfeit && (f.homeClubId === clubId || f.awayClubId === clubId),
    )
    .sort((a, b) => Date.parse(b.scheduledAt) - Date.parse(a.scheduledAt))
    .slice(0, 5)
    .reverse();
}

const colors = { good: "bg-success", ok: "bg-home", poor: "bg-danger" };
export function RecentRatings({
  playerId,
  clubId,
  clubs,
}: {
  playerId: string;
  clubId: string;
  clubs: Club[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <section
      aria-label="Maç performansı"
      className="rounded-xl border border-border bg-surface px-4"
    >
      <button
        type="button"
        className="flex w-full min-h-12 items-center justify-between gap-2 text-sm font-semibold"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        Son 5 maç · Performans
        <ChevronDown className={"size-4 text-muted " + (open ? "rotate-180" : "")} aria-hidden />
      </button>
      {open && <Chart clubId={clubId} playerId={playerId} clubs={clubs} />}
    </section>
  );
}
function Chart({ playerId, clubId, clubs }: { playerId: string; clubId: string; clubs: Club[] }) {
  const fixtures = useFixtures({ clubId });
  const games = recentGames(fixtures.data ?? [], clubId);
  // Aynı kadrodaki farklı oyuncular için tamamlanmış maçların önbelleği ortaktır.
  const results = useQueries({
    queries: games.map(({ id }) => ({
      queryKey: ["match", id],
      queryFn: () => api.getMatch({ params: { fixtureId: id } }),
      staleTime: 5 * 60_000,
      retry: false,
    })),
  });
  if (fixtures.isLoading || results.some((q) => q.isLoading))
    return <Skeleton className="h-28" aria-label="Maç puanları yükleniyor" />;
  if (fixtures.isError) return <p className="text-xs text-muted">Son maçlar yüklenemedi.</p>;
  if (!games.length) return <p className="pb-3 text-xs text-muted">Henüz oynanmış maç yok.</p>;
  const ratings = games.map((f, i) => {
    const side = f.homeClubId === clubId ? "home" : "away";
    const data = results[i]?.data;
    const opponent = clubs.find((c) => c.id === (side === "home" ? f.awayClubId : f.homeClubId));
    const rating =
      data?.fixture.status === "played"
        ? data.ratings?.[side].find((p) => p.playerId === playerId)?.rating
        : undefined;
    return {
      f,
      rating,
      opponent,
      error: results[i]?.isError,
      star: rating !== undefined && data?.playerOfTheMatchId === playerId,
    };
  });
  return (
    <div className="pb-3">
      <div className="flex flex-wrap justify-between gap-1 text-xs text-muted">
        <span>Kulübün maçları · Eskiden yeniye</span>
        <span>Oyuncu puanı / 10</span>
      </div>
      <div className="mt-2 flex gap-1">
        {ratings.map(({ f, rating, opponent, error, star }) => {
          const score = rating?.toFixed(1) ?? (error ? "!" : "–");
          const label = [
            formatKickoff(f.scheduledAt),
            opponent?.name,
            error ? "Yüklenemedi" : rating === undefined ? "Puan yok" : score,
            star ? "Maçın oyuncusu" : "",
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <Link
              key={f.id}
              to={"/matches/" + f.id}
              title={label}
              aria-label={label}
              className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1 rounded-md py-1 text-xs hover:bg-surface-2"
            >
              <span className="font-bold tabular-nums">
                {star && <span className="text-warning">★ </span>}
                {score}
              </span>
              <div className="flex h-9 w-2/3 max-w-20 items-end overflow-hidden rounded bg-surface-2">
                {rating !== undefined && (
                  <div
                    className={"w-full rounded " + colors[ratingTone(rating)]}
                    style={{ height: rating * 10 + "%" }}
                  />
                )}
              </div>
              <span className="max-w-full truncate text-muted">
                {opponent?.shortName ?? f.round + ". hf."}
              </span>
            </Link>
          );
        })}
      </div>
      {ratings.some((r) => r.error) && (
        <p className="text-xs text-muted">! Maç puanı yüklenemedi.</p>
      )}
    </div>
  );
}

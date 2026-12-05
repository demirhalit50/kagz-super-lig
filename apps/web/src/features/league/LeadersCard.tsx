import type { Club, Division, LeaderEntry } from "@kagz/shared";
import { useState } from "react";
import { Link } from "react-router-dom";
import { ClubBadge } from "@/components/ClubBadge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useSeasonLeaders } from "@/hooks/queries";
import { isFeatureReady } from "@/lib/features";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList } from "@/pages/common";

const TABS = [
  { key: "scorers", label: "Gol krallığı", unit: "gol" },
  { key: "assists", label: "Asist krallığı", unit: "asist" },
] as const;

/** Gol ve asist krallığı (GAME_DESIGN › Gol ve asist krallığı); yalnızca lig maçları. */
export function LeadersCard({
  division,
  clubs,
  ownClubId,
}: {
  division?: Division;
  clubs: Map<string, Club>;
  ownClubId: string | null;
}) {
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("scorers");
  const leaders = useSeasonLeaders(division);
  if (!isFeatureReady("leaders")) return null;
  const current = TABS.find((t) => t.key === tab)!;
  const list = leaders.data?.[tab] ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle>Krallık</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div
          role="tablist"
          aria-label="Krallık"
          className="grid grid-cols-2 gap-1 rounded-lg bg-surface-2 p-1"
        >
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => setTab(t.key)}
              className={cn(
                "min-h-11 rounded-md text-sm",
                tab === t.key ? "bg-surface font-semibold" : "text-muted",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
        {leaders.isLoading ? (
          <LoadingList rows={3} />
        ) : leaders.error ? (
          <ErrorBox error={leaders.error} />
        ) : list.length === 0 ? (
          <p className="text-sm text-muted">Henüz {current.unit} yok.</p>
        ) : (
          <ol className="flex flex-col" aria-label={current.label}>
            {list.map((e, i) => (
              <LeaderRow
                key={e.playerId}
                rank={i + 1}
                entry={e}
                unit={current.unit}
                club={e.clubId ? clubs.get(e.clubId) : undefined}
                own={e.clubId !== null && e.clubId === ownClubId}
              />
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}

function LeaderRow({
  rank,
  entry: e,
  unit,
  club,
  own,
}: {
  rank: number;
  entry: LeaderEntry;
  unit: string;
  club: Club | undefined;
  own: boolean;
}) {
  return (
    <li className={cn("border-b border-border/50 last:border-0", own && "rounded-md bg-surface-2")}>
      <Link
        to={`/players/${e.playerId}`}
        className="flex min-h-11 items-center gap-3 px-2 py-1.5 text-sm"
        aria-label={`${rank}. ${e.name}, ${club?.name ?? "kulüpsüz"}, ${e.value} ${unit}, ${e.matches} maç`}
      >
        <span className="w-5 text-right font-display font-bold text-muted tabular-nums">
          {rank}
        </span>
        {club && <ClubBadge club={club} size="sm" />}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{e.name}</span>
          <span className="block truncate text-xs text-muted">
            {club?.shortName ?? "Kulüpsüz"} · {e.matches} maç
          </span>
        </span>
        <span className="font-display text-lg font-bold tabular-nums">{e.value}</span>
      </Link>
    </li>
  );
}

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { StandingsTable } from "@/features/league/StandingsTable";
import { useClubs, useFixtures, useMe, useStandings } from "@/hooks/queries";
import { formatKickoff } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList, PageTitle } from "./common";
import { FixtureRow } from "./HomePage";

const VIEWS = [
  { key: "fixtures", label: "Fikstür" },
  { key: "table", label: "Puan tablosu" },
] as const;
type View = (typeof VIEWS)[number]["key"];

/** Fikstür ve puan tablosu. Seçili görünüm adres çubuğunda (`?view=table`) tutulur. */
export function FixturesPage() {
  const [params, setParams] = useSearchParams();
  const view: View = params.get("view") === "table" ? "table" : "fixtures";

  return (
    <div>
      <PageTitle>{view === "table" ? "Puan tablosu" : "Fikstür"}</PageTitle>
      <div
        role="tablist"
        aria-label="Lig"
        className="mb-4 grid grid-cols-2 gap-1 rounded-lg bg-surface p-1"
      >
        {VIEWS.map((v) => (
          <button
            key={v.key}
            type="button"
            role="tab"
            aria-selected={view === v.key}
            onClick={() => setParams(v.key === "table" ? { view: "table" } : {}, { replace: true })}
            className={cn(
              "min-h-11 rounded-md text-sm font-medium",
              view === v.key ? "bg-surface-2 text-foreground" : "text-muted hover:text-foreground",
            )}
          >
            {v.label}
          </button>
        ))}
      </div>
      {view === "table" ? <StandingsView /> : <FixturesView />}
    </div>
  );
}

function StandingsView() {
  const standings = useStandings();
  const clubs = useClubs();
  const me = useMe();
  const byId = useMemo(() => new Map((clubs.data ?? []).map((c) => [c.id, c])), [clubs.data]);

  if (standings.isLoading || clubs.isLoading) return <LoadingList rows={4} />;
  if (standings.error) return <ErrorBox error={standings.error} />;
  if (!standings.data) return null;
  return (
    <StandingsTable
      rows={standings.data.rows}
      clubs={byId}
      ownClubId={me.data?.user?.clubId ?? null}
    />
  );
}

function FixturesView() {
  const fixtures = useFixtures();
  const clubs = useClubs();
  const byId = useMemo(() => new Map((clubs.data ?? []).map((c) => [c.id, c])), [clubs.data]);
  const rounds = useMemo(
    () => [...new Set((fixtures.data ?? []).map((f) => f.round))].sort((a, b) => a - b),
    [fixtures.data],
  );
  const [round, setRound] = useState<number | null>(null);

  // Varsayılan: oynanmamış ilk hafta.
  useEffect(() => {
    if (round === null && fixtures.data?.length) {
      setRound(fixtures.data.find((f) => f.status !== "played")?.round ?? rounds.at(-1) ?? 1);
    }
  }, [fixtures.data, round, rounds]);

  const inRound = (fixtures.data ?? []).filter((f) => f.round === round);

  if (fixtures.error) return <ErrorBox error={fixtures.error} />;
  if (fixtures.isLoading) return <LoadingList />;
  return (
    <>
      <div
        className="-mx-4 mb-4 flex gap-1 overflow-x-auto px-4 pb-1"
        role="tablist"
        aria-label="Hafta"
      >
        {rounds.map((r) => (
          <button
            key={r}
            role="tab"
            aria-selected={r === round}
            onClick={() => setRound(r)}
            className={cn(
              "min-h-11 min-w-11 shrink-0 rounded-md border px-2 text-sm tabular-nums",
              r === round ? "border-home bg-home/15 text-home" : "border-border text-muted",
            )}
          >
            {r}
          </button>
        ))}
      </div>
      <Card className="p-2">
        {inRound[0] && (
          <p className="px-2 pb-2 text-xs text-muted">
            {round}. hafta · {formatKickoff(inRound[0].scheduledAt)}
          </p>
        )}
        {inRound.map((f) => (
          <FixtureRow key={f.id} fixture={f} clubs={byId} />
        ))}
      </Card>
    </>
  );
}

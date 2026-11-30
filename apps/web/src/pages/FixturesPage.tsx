import { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { useClubs, useFixtures } from "@/hooks/queries";
import { formatKickoff } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList, PageTitle } from "./common";
import { FixtureRow } from "./HomePage";

export function FixturesPage() {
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

  return (
    <div>
      <PageTitle>Fikstür</PageTitle>
      {fixtures.error && <ErrorBox error={fixtures.error} />}
      {fixtures.isLoading ? (
        <LoadingList />
      ) : (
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
      )}
    </div>
  );
}

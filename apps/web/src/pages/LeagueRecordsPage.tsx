import { Legends } from "./Legends";
import {
  LEAGUE_RECORD_GROUP_LABELS,
  LEAGUE_RECORD_GROUPS,
  LEAGUE_RECORD_META,
  type LeagueRecord,
} from "@kagz/shared";
import { Link } from "react-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useLeagueRecords } from "@/hooks/queries";
import { formatMoney } from "@/lib/format";
import { ErrorBox, LoadingList, PageTitle } from "./common";

function recordValue(r: LeagueRecord): string {
  if (r.key === "highestFee") return formatMoney(r.value);
  if (r.key === "highestRating") return r.value.toFixed(1);
  return `${r.value} ${LEAGUE_RECORD_META[r.key].unit}`;
}

/**
 * Lig rekorları (GAME_DESIGN › Lig rekorları): müzedeki kulüp rekorlarının lig geneli, yalnızca
 * resmi maçlar. Rekor kırılınca haber akışına "Rekor" haberi düşer.
 */
export function LeagueRecordsPage() {
  const records = useLeagueRecords();
  const list = records.data?.records ?? [];
  return (
    <div className="flex flex-col gap-4">
      <PageTitle>Lig rekorları</PageTitle>
      {list.length > 0 && <Legends list={list} />}
      {records.isLoading ? (
        <LoadingList rows={6} kind="table" />
      ) : records.error ? (
        <ErrorBox error={records.error} />
      ) : list.length === 0 ? (
        <p className="text-sm text-muted">
          Henüz resmi maç oynanmadı; ilk maçtan sonra rekorlar burada.
        </p>
      ) : (
        LEAGUE_RECORD_GROUPS.map((group) => {
          const items = list.filter((r) => LEAGUE_RECORD_META[r.key].group === group);
          if (items.length === 0) return null;
          return (
            <Card key={group}>
              <CardHeader>
                <CardTitle>{LEAGUE_RECORD_GROUP_LABELS[group]}</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="flex flex-col gap-3 text-sm">
                  {items.map((r) => (
                    <li key={r.key} className="flex flex-col gap-0.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-muted">{LEAGUE_RECORD_META[r.key].label}</span>
                        <span className="font-semibold tabular-nums">{recordValue(r)}</span>
                      </div>
                      <p>
                        {r.playerId ? (
                          <Link
                            to={`/players/${r.playerId}`}
                            className="font-medium underline-offset-2 hover:underline"
                          >
                            {r.playerName}
                          </Link>
                        ) : r.playerName ? (
                          <span className="font-medium">{r.playerName}</span>
                        ) : null}
                        {r.playerName && r.clubName && " · "}
                        {r.clubName}
                        {r.managerName && (
                          <span className="text-muted"> (menajer {r.managerName})</span>
                        )}
                      </p>
                      <p className="text-xs text-muted">
                        {r.fixtureId ? (
                          <Link
                            to={`/matches/${r.fixtureId}?view=report`}
                            className="inline-flex min-h-11 items-center underline-offset-2 hover:underline"
                          >
                            {r.detail} · {r.season}. sezon
                          </Link>
                        ) : (
                          <>
                            {r.detail} · {r.season}. sezon
                          </>
                        )}
                      </p>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          );
        })
      )}
    </div>
  );
}

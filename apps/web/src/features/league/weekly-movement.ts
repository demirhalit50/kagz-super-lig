import type { Fixture, Standings } from "@kagz/shared";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

export function priorRound(table: Standings | undefined, fixtures: readonly Fixture[] = []) {
  if (!table) return 0;
  let last = 0;
  for (const f of fixtures) {
    if (
      f.season === table.season &&
      f.division === table.division &&
      (f.competition ?? "league") === "league" &&
      f.status === "played" &&
      f.score
    )
      last = Math.max(last, f.round);
  }
  return last > 1 ? last - 1 : 0;
}

export function usePreviousPositions(
  table: Standings | undefined,
  fixtures: Fixture[] | undefined,
) {
  const throughRound = priorRound(table, fixtures);
  const { season, division } = table ?? {};
  return useQuery({
    queryKey: ["standings", division ?? null, season, throughRound],
    enabled: throughRound > 0,
    queryFn: () => api.getStandings({ query: { season, division, throughRound } }),
    retry: false,
    staleTime: 60_000,
    select: (data) => new Map(data.rows.map((r) => [r.clubId, r.position])),
  }).data;
}

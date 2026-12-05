/**
 * Mock gol ve asist krallığı: oynanmış lig maçlarının (kupa ve play-off hariç) olaylarından,
 * shared `countGoalsAndAssists` ve `rankLeaders` ile (sunucu da aynı fonksiyonları kullanır).
 */
import {
  countGoalsAndAssists,
  rankLeaders,
  type Division,
  type LeaderEntry,
  type SeasonLeaders,
} from "@kagz/shared";
import { fixturesWithScores, playersByClub, quickResult } from "./data";
import { divisionStandings } from "./divisions";

export function seasonLeaders(d?: Division): SeasonLeaders {
  const table = divisionStandings(d);
  const inLeague = new Set(table.rows.map((r) => r.clubId));
  const goals = new Map<string, number>();
  const assists = new Map<string, number>();
  const matches = new Map<string, number>();
  const add = (m: Map<string, number>, id: string, n = 1) => m.set(id, (m.get(id) ?? 0) + n);
  for (const f of fixturesWithScores()) {
    if (f.status !== "played" || f.forfeit) continue;
    if (f.competition && f.competition !== "league") continue;
    if (!inLeague.has(f.homeClubId)) continue;
    const r = quickResult(f);
    const c = countGoalsAndAssists(r.events);
    for (const [id, n] of c.goals) add(goals, id, n);
    for (const [id, n] of c.assists) add(assists, id, n);
    for (const p of [...r.ratings.home, ...r.ratings.away]) add(matches, p.playerId);
  }
  const info = new Map<string, { name: string; clubId: string }>();
  for (const [clubId, list] of playersByClub) {
    for (const p of list) info.set(p.id, { name: `${p.firstName} ${p.lastName}`, clubId });
  }
  const entries = (m: Map<string, number>): LeaderEntry[] =>
    rankLeaders(
      [...m].map(([playerId, value]) => ({
        playerId,
        name: info.get(playerId)?.name ?? "Bilinmeyen oyuncu",
        clubId: info.get(playerId)?.clubId ?? null,
        value,
        matches: matches.get(playerId) ?? 0,
      })),
    );
  return {
    season: table.season,
    division: table.division ?? null,
    scorers: entries(goals),
    assists: entries(assists),
  };
}

import { minutesPlayed } from "@kagz/engine";
import {
  PositionSchema,
  TEAM_OF_WEEK_LINES,
  TEAM_OF_WEEK_SHAPE,
  teamOfWeekLine,
  type TeamOfWeek,
  type TeamOfWeekOverview,
  type TeamOfWeekPick,
} from "@kagz/shared";
import { clubs, fixtures, getResult, playersByClub } from "./data";

/**
 * Haftanın 11'i (mock; GAME_DESIGN › Haftanın 11'i). Sunucudaki seçimle aynı kurallar: son 3 biten
 * lig haftasında en az 60 dakika oynayanlardan puanı en yüksek 4-4-2.
 */
const MIN_MINUTES = 60;
const WEEKS = 3;

let cache: TeamOfWeek[] | null = null;
export function resetTeamOfWeek() {
  cache = null;
}

function buildWeek(round: number): TeamOfWeek | null {
  const week = fixtures.filter(
    (f) => (f.competition ?? "league") === "league" && f.round === round,
  );
  if (week.length === 0 || week.some((f) => f.status !== "played")) return null;
  const entries: (TeamOfWeekPick & { minutes: number; age: number })[] = [];
  for (const f of week) {
    if (f.forfeit) continue;
    const r = getResult(f);
    const minutes = minutesPlayed(r.events, r.lineups);
    const position = new Map<string, string>();
    for (const side of ["home", "away"] as const) {
      for (const p of r.lineups[side]) position.set(p.playerId, p.position);
    }
    for (const e of r.events) {
      if (e.type === "substitution" && e.playerId && e.targetPlayerId) {
        position.set(e.playerId, position.get(e.targetPlayerId) ?? "CM");
      }
    }
    for (const side of ["home", "away"] as const) {
      const clubId = side === "home" ? f.homeClubId : f.awayClubId;
      const squad = playersByClub.get(clubId) ?? [];
      for (const { playerId, rating } of r.ratings[side]) {
        const p = squad.find((x) => x.id === playerId);
        if (!p) continue;
        const parsed = PositionSchema.safeParse(position.get(playerId));
        const pos = parsed.success ? parsed.data : "CM";
        entries.push({
          playerId,
          playerName: `${p.firstName} ${p.lastName}`,
          clubId,
          clubName: clubs.find((c) => c.id === clubId)?.name ?? "?",
          line: teamOfWeekLine(pos),
          position: pos,
          rating,
          goals: r.events.filter((e) => e.type === "goal" && e.playerId === playerId).length,
          assists: r.events.filter((e) => e.type === "goal" && e.targetPlayerId === playerId)
            .length,
          fixtureId: f.id,
          minutes: minutes[playerId] ?? 0,
          age: p.age,
        });
      }
    }
  }
  const eligible = entries
    .filter((e) => e.minutes >= MIN_MINUTES)
    .sort(
      (a, b) => b.rating - a.rating || b.goals + b.assists - (a.goals + a.assists) || a.age - b.age,
    );
  const picks = TEAM_OF_WEEK_LINES.flatMap((line) =>
    eligible.filter((e) => e.line === line).slice(0, TEAM_OF_WEEK_SHAPE[line]),
  ).map(({ minutes: _m, age: _a, ...p }) => p);
  return {
    season: week[0]!.season,
    round,
    division: null,
    picks,
    createdAt: week[week.length - 1]!.scheduledAt,
  };
}

export function mockTeamOfWeek(): TeamOfWeekOverview {
  if (!cache) {
    const rounds = [
      ...new Set(fixtures.filter((f) => f.status === "played").map((f) => f.round)),
    ].sort((a, b) => b - a);
    cache = rounds
      .map(buildWeek)
      .filter((w): w is TeamOfWeek => w !== null)
      .slice(0, WEEKS);
  }
  return { weeks: cache };
}

export function mockPlayerTeamOfWeekCount(playerId: string): number {
  return mockTeamOfWeek().weeks.filter((w) => w.picks.some((p) => p.playerId === playerId)).length;
}

export function mockClubTeamOfWeekPicks(clubId: string): number {
  return mockTeamOfWeek().weeks.reduce(
    (n, w) => n + w.picks.filter((p) => p.clubId === clubId).length,
    0,
  );
}

import type { LeagueRecord, LeagueRecords } from "@kagz/shared";
import { clubs, fixturesWithScores } from "./data";

/**
 * Lig rekorları (mock; GAME_DESIGN › Lig rekorları). Sunucu bütün resmi maçlardan hesaplar; mock
 * oynanmış maçların skorlarından maç rekorlarını ve galibiyet serisini çıkarır, bedel uydurmadır.
 */
const name = (id: string) => clubs.find((c) => c.id === id)?.name ?? "?";

export function mockLeagueRecords(): LeagueRecords {
  const played = fixturesWithScores()
    .filter((f) => f.status === "played" && f.score)
    .sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt));
  const base = {
    clubId: null,
    clubName: null,
    managerName: null,
    playerId: null,
    playerName: null,
    fixtureId: null,
  };
  const records: LeagueRecord[] = [];
  let win: LeagueRecord | null = null;
  let goals: LeagueRecord | null = null;
  const streak = new Map<string, number>();
  let longest: LeagueRecord | null = null;
  for (const f of played) {
    const { home, away } = f.score!;
    const detail = `${name(f.homeClubId)} ${home}-${away} ${name(f.awayClubId)}`;
    const winner = home > away ? f.homeClubId : away > home ? f.awayClubId : null;
    if (winner && (!win || Math.abs(home - away) > win.value)) {
      win = {
        ...base,
        key: "biggestWin",
        value: Math.abs(home - away),
        season: f.season,
        clubId: winner,
        clubName: name(winner),
        fixtureId: f.id,
        detail,
      };
    }
    if (!goals || home + away > goals.value) {
      goals = {
        ...base,
        key: "mostGoalsMatch",
        value: home + away,
        season: f.season,
        fixtureId: f.id,
        detail,
      };
    }
    for (const id of [f.homeClubId, f.awayClubId]) {
      const n = id === winner ? (streak.get(id) ?? 0) + 1 : 0;
      streak.set(id, n);
      if (n > 0 && (!longest || n > longest.value)) {
        longest = {
          ...base,
          key: "longestWinStreak",
          value: n,
          season: f.season,
          clubId: id,
          clubName: name(id),
          managerName: "Mock Menajer",
          fixtureId: f.id,
          detail: `${name(id)}: ${n} maç üst üste galibiyet`,
        };
      }
    }
  }
  for (const r of [win, goals, longest]) if (r) records.push(r);
  records.push({
    ...base,
    key: "highestFee",
    value: 4_200_000,
    season: 1,
    clubId: clubs[0]!.id,
    clubName: clubs[0]!.name,
    playerName: "Mock Yıldız",
    detail: "1. sezon açık artırması",
  });
  return { records };
}

/**
 * Mock sezon özeti kartları (`getSeasonSummaries`). Sadeleştirme: her menajerin geçen sezon (1.
 * sezon) kendi kulübünü yönettiği tek bir örnek kart; sayılar sabit, oyuncular kulübün kadrosundan.
 * Gerçek hesap sunucuda (`social/season-summary.ts`).
 */
import type { SeasonSummaries } from "@kagz/shared";
import { clubs, playersByClub } from "./data";
import { managerByUserId, managerOf } from "./managers";

export function mockSeasonSummaries(userId: string): SeasonSummaries | null {
  const manager = managerByUserId(userId);
  if (!manager?.clubId) return null;
  const club = clubs.find((c) => c.id === manager.clubId)!;
  const squad = playersByClub.get(club.id) ?? [];
  const rival = clubs
    .filter((c) => c.id !== club.id)
    .map((c) => managerOf(c.id))
    .find((m) => m !== null);
  const opponent = clubs.find((c) => c.id !== club.id)!;
  const p = (i: number) => {
    const pl = squad[i % Math.max(1, squad.length)]!;
    return { playerId: pl.id, playerName: `${pl.firstName} ${pl.lastName}` };
  };
  return {
    manager,
    cards: [
      {
        season: 1,
        clubId: club.id,
        clubName: club.name,
        position: 3,
        league: { played: 22, wins: 12, draws: 5, losses: 5, goalsFor: 38, goalsAgainst: 24 },
        topScorer: { ...p(10), goals: 14 },
        topRated: { ...p(8), averageRating: 7.4, matches: 21 },
        bestBuy: { ...p(9), fee: 350_000, averageRating: 7.1, matches: 18 },
        worstBuy: { ...p(6), fee: 4_200_000, averageRating: 6.2, matches: 15 },
        nemesis: rival
          ? { userId: rival.userId, name: rival.name, pointsLost: 6, played: 2 }
          : null,
        biggestWin: {
          fixtureId: "00000000-0000-4000-8000-0000000000f1",
          competition: "league",
          opponentClubId: opponent.id,
          opponentClubName: opponent.name,
          goalsFor: 5,
          goalsAgainst: 0,
        },
        seasonGoal: { kind: "topThird", status: "achieved", reward: 300 },
        bettingNet: 420,
      },
    ],
  };
}

import type {
  AwardKind,
  ClubMuseum,
  ClubRecords,
  Fixture,
  GoalOfWeekWinner,
  Legend,
  SeasonAwards,
  Trophy,
} from "@kagz/shared";
import { findPlayer } from "./admin-corrections";
import { quickResult } from "./data";

/**
 * Mock kulüp müzesi (gerçekte sunucu, Faz 8 [B]). Mock'ta tek sezon var; müze bu sezonun
 * oynanmış maçlarından, haftanın golü kazananlarından ve açıklanmış ödüllerden hesaplanır.
 * Transfer bedelleri SAHTE (`awards.ts` › `mockPurchases`; açık artırma geçmişi yok).
 */
export interface MuseumInput {
  /** Bütün maçlar (lig + kupa). */
  fixtures: Fixture[];
  goalWinners: GoalOfWeekWinner[];
  /** Sezon ödülleri (yalnızca `revealed` ise kupa dolabına girer). */
  awards: SeasonAwards;
  /** Sezon bitince şampiyonlar; bitmediyse null. */
  championClubId: string | null;
  cupWinnerClubId: string | null;
  purchases: Array<{ playerId: string; clubId: string; season: number; fee: number }>;
  legendCount: number;
}

interface PlayerStat {
  matches: number;
  goals: number;
  seasons: Set<number>;
  goalsBySeason: Map<number, number>;
}

/** Kulübün oynanmış maçlarından oyuncu istatistikleri (kendi kalesine gol sayılmaz). */
function clubStats(clubId: string, fixtures: Fixture[]) {
  const players = new Map<string, PlayerStat>();
  const stat = (id: string) => {
    let s = players.get(id);
    if (!s)
      players.set(id, (s = { matches: 0, goals: 0, seasons: new Set(), goalsBySeason: new Map() }));
    return s;
  };
  let biggestWin: ClubRecords["biggestWin"] = null;
  for (const f of fixtures) {
    if (f.status !== "played") continue;
    const side = f.homeClubId === clubId ? "home" : f.awayClubId === clubId ? "away" : null;
    if (!side) continue;
    const r = quickResult(f);
    const mine = new Set(r.ratings[side].map((x) => x.playerId));
    for (const id of mine) {
      const s = stat(id);
      s.matches++;
      s.seasons.add(f.season);
    }
    for (const e of r.events) {
      if (e.type !== "goal" || e.side !== side || !e.playerId || !mine.has(e.playerId)) continue;
      const s = stat(e.playerId);
      s.goals++;
      s.goalsBySeason.set(f.season, (s.goalsBySeason.get(f.season) ?? 0) + 1);
    }
    const goalsFor = r.score[side];
    const goalsAgainst = r.score[side === "home" ? "away" : "home"];
    const diff = goalsFor - goalsAgainst;
    const best = biggestWin ? biggestWin.goalsFor - biggestWin.goalsAgainst : 0;
    if (diff > 0 && (diff > best || (diff === best && goalsFor > biggestWin!.goalsFor))) {
      biggestWin = {
        fixtureId: f.id,
        season: f.season,
        opponentClubId: side === "home" ? f.awayClubId : f.homeClubId,
        goalsFor,
        goalsAgainst,
      };
    }
  }
  return { players, biggestWin };
}

const KIND_ORDER = { league: 0, cup: 1, award: 2, goalOfWeek: 3 } as const;

export function clubMuseum(clubId: string, input: MuseumInput): ClubMuseum {
  const season = input.awards.season;
  const trophies: Trophy[] = [];
  const empty = { award: null, week: null, playerId: null, playerName: null, goal: null };
  if (input.championClubId === clubId) trophies.push({ kind: "league", season, ...empty });
  if (input.cupWinnerClubId === clubId) trophies.push({ kind: "cup", season, ...empty });

  const awardsByPlayer = new Map<string, AwardKind[]>();
  if (input.awards.status === "revealed") {
    for (const a of input.awards.awards) {
      const w = a.candidates.find((c) => c.id === a.winnerId);
      if (!w || w.clubId !== clubId) continue;
      trophies.push({
        ...empty,
        kind: "award",
        season,
        award: a.kind,
        playerId: w.playerId,
        playerName: w.playerName,
        goal: w.goal && { fixtureId: w.goal.fixtureId, t: w.goal.t },
      });
      if (a.kind !== "flop")
        awardsByPlayer.set(w.playerId, [...(awardsByPlayer.get(w.playerId) ?? []), a.kind]);
    }
  }
  for (const w of input.goalWinners) {
    if (w.candidate.clubId !== clubId) continue;
    trophies.push({
      ...empty,
      kind: "goalOfWeek",
      season: w.season,
      week: w.week,
      playerId: w.candidate.playerId,
      playerName: w.candidate.playerName,
      goal: { fixtureId: w.candidate.fixtureId, t: w.candidate.t },
    });
  }
  trophies.sort(
    (a, b) =>
      b.season - a.season ||
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      (b.week ?? 0) - (a.week ?? 0),
  );

  const { players, biggestWin } = clubStats(clubId, input.fixtures);
  const entries = [...players.entries()];
  const top = (key: (s: PlayerStat) => number) =>
    entries
      .filter(([, s]) => key(s) > 0)
      .sort((a, b) => key(b[1]) - key(a[1]) || a[0].localeCompare(b[0]))
      .slice(0, input.legendCount)
      .map(([id]) => id);
  const legendIds = new Set([
    ...top((s) => s.matches),
    ...top((s) => s.goals),
    ...awardsByPlayer.keys(),
  ]);
  const legends: Legend[] = [...legendIds]
    .flatMap((id) => {
      const p = findPlayer(id);
      const s = players.get(id);
      if (!p) return [];
      return [
        {
          playerId: id,
          playerName: `${p.firstName} ${p.lastName}`,
          position: p.position,
          matches: s?.matches ?? 0,
          goals: s?.goals ?? 0,
          seasons: s?.seasons.size ?? 0,
          awards: awardsByPlayer.get(id) ?? [],
          atClub: p.clubId === clubId,
        },
      ];
    })
    .sort(
      (a, b) => b.matches - a.matches || b.goals - a.goals || a.playerId.localeCompare(b.playerId),
    );

  let mostGoalsInSeason: ClubRecords["mostGoalsInSeason"] = null;
  for (const [id, s] of entries) {
    for (const [season, goals] of s.goalsBySeason) {
      if (!mostGoalsInSeason || goals > mostGoalsInSeason.goals) {
        const p = findPlayer(id);
        if (p)
          mostGoalsInSeason = {
            playerId: id,
            playerName: `${p.firstName} ${p.lastName}`,
            season,
            goals,
          };
      }
    }
  }

  let mostExpensiveTransfer: ClubRecords["mostExpensiveTransfer"] = null;
  for (const t of input.purchases) {
    if (t.clubId !== clubId || (mostExpensiveTransfer && t.fee <= mostExpensiveTransfer.fee))
      continue;
    const p = findPlayer(t.playerId);
    if (p) {
      mostExpensiveTransfer = {
        playerId: t.playerId,
        playerName: `${p.firstName} ${p.lastName}`,
        season: t.season,
        fee: t.fee,
      };
    }
  }

  return {
    clubId,
    trophies,
    legends,
    records: { biggestWin, mostGoalsInSeason, mostExpensiveTransfer },
    rules: { legendCount: input.legendCount },
  };
}

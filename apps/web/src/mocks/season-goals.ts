/**
 * Mock sezon hedefi (`getSeasonGoals`, `setSeasonGoal`). Sadeleştirmeler: seçim, sezonun hiçbir
 * lig maçı başlamamışsa açıktır; kupa ilerlemesi hep "kura çekilmedi"dir; gençlik dakikası oynanan
 * lig maçı başına 21 yaş ve altı her kadro oyuncusu için (en çok iki) 90 dakikadır. Değerlendirme
 * ve jeton ödemesi yoktur: hedefler hep `active`. Gerçek hesap sunucuda (`league/season-goals.ts`).
 */
import {
  topThirdCutoff,
  seasonGoalMet,
  type SeasonGoal,
  type SeasonGoalKind,
  type SeasonGoalProgress,
  type SeasonGoals,
  type User,
} from "@kagz/shared";
import { clubs, fixtures, fixturesWithScores, mockUser, playersByClub } from "./data";
import { divisionStandings } from "./divisions";
import { managerOf } from "./managers";

const SEASON = 1;
const REWARD = 3000;
const YOUTH_MINUTES = 1500;
const YOUTH_MAX_AGE = 21;

/** Kulüp → seçilen hedef ve seçim zamanı. */
const picks = new Map<string, { kind: SeasonGoalKind; pickedAt: string }>();

/** Başlangıç: ortak menajer gençlik hedefini seçmiş; oturumdaki menajer henüz seçmemiş. */
export function resetSeasonGoals() {
  picks.clear();
  const partner = clubs.find((c) => c.ownerName && !c.isBot && c.id !== mockUser.clubId);
  if (partner) picks.set(partner.id, { kind: "youth", pickedAt: "2026-08-01T10:00:00.000Z" });
}
resetSeasonGoals();

const leagueFixtures = () => fixtures.filter((f) => (f.competition ?? "league") === "league");

function firstLeagueKickoff(): string | null {
  const times = leagueFixtures().map((f) => f.scheduledAt);
  return times.length ? times.reduce((a, b) => (a < b ? a : b)) : null;
}

const selectionOpen = () => leagueFixtures().every((f) => f.status === "scheduled");

function progressOf(clubId: string, kind: SeasonGoalKind): SeasonGoalProgress | null {
  switch (kind) {
    case "topThird": {
      const rows = divisionStandings().rows;
      const row = rows.find((r) => r.clubId === clubId);
      if (!row) return null;
      return {
        kind,
        position: row.position,
        target: topThirdCutoff(rows.length),
        clubs: rows.length,
      };
    }
    case "cup":
      return { kind, round: null, target: "semiFinal", eliminated: false };
    case "youth": {
      const young = (playersByClub.get(clubId) ?? []).filter((p) => p.age <= YOUTH_MAX_AGE);
      const played = fixturesWithScores().filter(
        (f) =>
          f.status === "played" &&
          (f.competition ?? "league") === "league" &&
          (f.homeClubId === clubId || f.awayClubId === clubId),
      ).length;
      return {
        kind,
        minutes: played * 90 * Math.min(2, young.length),
        target: YOUTH_MINUTES,
        maxAge: YOUTH_MAX_AGE,
      };
    }
  }
}

function goalOf(clubId: string): SeasonGoal | null {
  const pick = picks.get(clubId);
  const manager = managerOf(clubId);
  if (!pick || !manager) return null;
  const progress = progressOf(clubId, pick.kind);
  if (!progress) return null;
  return {
    id: `goal-${SEASON}-${clubId}`,
    season: SEASON,
    clubId,
    manager: { userId: manager.userId, name: manager.name },
    kind: pick.kind,
    status: "active",
    met: seasonGoalMet(progress),
    progress,
    reward: null,
    pickedAt: pick.pickedAt,
  };
}

export function seasonGoals(user: User | null): SeasonGoals {
  const own = user?.clubId ?? null;
  const options = own
    ? (["topThird", "cup", "youth"] as const)
        .map((k) => progressOf(own, k))
        .filter((p): p is SeasonGoalProgress => p !== null)
    : null;
  return {
    season: SEASON,
    selectionOpen: selectionOpen(),
    selectionClosesAt: firstLeagueKickoff(),
    reward: REWARD,
    goals: clubs.map((c) => goalOf(c.id)).filter((g): g is SeasonGoal => g !== null),
    options: options && options.length > 0 ? options : null,
  };
}

/** Hedef seçimi; hata kodu ya da seçilen hedef. */
export function setSeasonGoal(
  clubId: string,
  kind: SeasonGoalKind,
): SeasonGoal | "selection_closed" {
  if (!selectionOpen()) return "selection_closed";
  picks.set(clubId, { kind, pickedAt: new Date().toISOString() });
  return goalOf(clubId)!;
}

/**
 * Mock menajer sayfası ve ikili geçmiş (`listManagers`, `getManager`, `getHeadToHead`,
 * `getMatchHeadToHead`). Sadeleştirme: kulüp hiç el değiştirmemiş sayılır; her kulübün sahibi o
 * kulübün bütün maçlarını yönetmiştir. Şampiyonluk, ödül ve iddia kazancı yoktur. Gerçek hesap
 * sunucuda (`league/managers.ts`).
 */
import {
  HEAD_TO_HEAD_RECENT,
  type Fixture,
  type HeadToHead,
  type HeadToHeadMatch,
  type ManagerProfile,
  type ManagerRecord,
  type ManagerRef,
  type ManagerSummary,
} from "@kagz/shared";
import { clubs, fixturesWithScores, mockUser } from "./data";
import { tournamentTitlesOf } from "./tournament";

/** Bir kulübün menajerinin kullanıcı id'si (oturumdaki kullanıcı kendi id'siyle). */
const userIdOf = (clubId: string) =>
  clubId === mockUser.clubId ? mockUser.id : `manager-${clubId}`;

/** Mock'ta menajeri olan kulüpler: kulüp sahibi adı varsa menajer sayılır. */
export function managerOf(clubId: string): ManagerRef | null {
  const club = clubs.find((c) => c.id === clubId);
  if (!club?.ownerName || club.isBot) return null;
  return { userId: userIdOf(club.id), name: club.ownerName, clubId: club.id };
}

export function managerByUserId(userId: string): ManagerRef | null {
  const club = clubs.find((c) => userIdOf(c.id) === userId);
  return club ? managerOf(club.id) : null;
}

const emptyRecord = (): ManagerRecord => ({
  played: 0,
  wins: 0,
  draws: 0,
  losses: 0,
  goalsFor: 0,
  goalsAgainst: 0,
});

const OFFICIAL = new Set(["league", "cup", "playoff"]);

/** Kulübün oynanmış resmi maçları (yeniden eskiye), `clubId` açısından taraf işaretli. */
function playedBy(clubId: string): HeadToHeadMatch[] {
  return fixturesWithScores()
    .filter(
      (x) =>
        x.status === "played" &&
        x.score &&
        OFFICIAL.has(x.competition ?? "league") &&
        (x.homeClubId === clubId || x.awayClubId === clubId),
    )
    .map((x): HeadToHeadMatch => ({
      fixtureId: x.id,
      season: x.season,
      competition: x.competition ?? "league",
      scheduledAt: x.scheduledAt,
      homeClubId: x.homeClubId,
      awayClubId: x.awayClubId,
      homeScore: x.score!.home,
      awayScore: x.score!.away,
      penalties: null,
      managerSide: x.homeClubId === clubId ? "home" : "away",
    }))
    .sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt));
}

function tally(matches: HeadToHeadMatch[]): ManagerRecord {
  const record = emptyRecord();
  for (const m of matches) {
    const gf = m.managerSide === "home" ? m.homeScore : m.awayScore;
    const ga = m.managerSide === "home" ? m.awayScore : m.homeScore;
    record.played += 1;
    record.goalsFor += gf;
    record.goalsAgainst += ga;
    if (gf > ga) record.wins += 1;
    else if (gf === ga) record.draws += 1;
    else record.losses += 1;
  }
  return record;
}

function between(manager: ManagerRef, opponent: ManagerRef): HeadToHead {
  const theirs = opponent.clubId;
  const played = playedBy(manager.clubId!).filter(
    (m) => m.homeClubId === theirs || m.awayClubId === theirs,
  );
  let biggest: HeadToHeadMatch | null = null;
  for (const m of played) {
    const margin = Math.abs(m.homeScore - m.awayScore);
    if (!biggest || margin > Math.abs(biggest.homeScore - biggest.awayScore)) biggest = m;
  }
  return {
    manager,
    opponent,
    record: tally(played),
    biggestMargin: biggest,
    recent: played.slice(0, HEAD_TO_HEAD_RECENT),
    friendly: emptyRecord(),
    tournament: emptyRecord(),
  };
}

/** İki kulübün menajerleri arasındaki oynanmış maçlar (ev sahibinin menajeri açısından). */
export function matchHeadToHead(f: Fixture): HeadToHead | null {
  const manager = managerOf(f.homeClubId);
  const opponent = managerOf(f.awayClubId);
  if (!manager || !opponent) return null;
  return between(manager, opponent);
}

/** `getHeadToHead`: iki menajerden biri yoksa ya da aynı kişiyse hata kodu döner. */
export function headToHead(
  userId: string,
  opponentUserId: string,
): HeadToHead | "not_found" | "bad_request" {
  if (userId === opponentUserId) return "bad_request";
  const manager = managerByUserId(userId);
  const opponent = managerByUserId(opponentUserId);
  if (!manager || !opponent) return "not_found";
  return between(manager, opponent);
}

function seasonsOf(matches: HeadToHeadMatch[]) {
  return new Set(matches.map((m) => m.season));
}

/** Menajerler: galibiyete, sonra maça, sonra ada göre. */
export function listManagers(): ManagerSummary[] {
  return clubs
    .map((c) => managerOf(c.id))
    .filter((m): m is ManagerRef => m !== null)
    .map((manager) => {
      const played = playedBy(manager.clubId!);
      return { manager, seasons: seasonsOf(played).size, record: tally(played), titles: 0 };
    })
    .sort(
      (a, b) =>
        b.record.wins - a.record.wins ||
        b.record.played - a.record.played ||
        a.manager.name.localeCompare(b.manager.name, "tr"),
    );
}

export function managerProfile(userId: string): ManagerProfile | null {
  const manager = managerByUserId(userId);
  if (!manager) return null;
  const club = clubs.find((c) => c.id === manager.clubId)!;
  const played = playedBy(club.id);
  const seasons = [...seasonsOf(played)].sort((a, b) => a - b);
  return {
    manager,
    seasons: seasons.length,
    record: tally(played),
    titles: [],
    bestLeagueFinish: null,
    awards: [],
    bettingNet: 0,
    clubs: [
      {
        clubId: club.id,
        clubName: club.name,
        firstSeason: seasons[0] ?? 1,
        lastSeason: seasons.at(-1) ?? 1,
        played: played.length,
      },
    ],
    seasonGoals: [],
    tournamentTitles: tournamentTitlesOf(club.id).map((t) => ({
      tournamentId: t.id,
      season: t.season,
      startsAt: t.startsAt,
      clubId: club.id,
    })),
    // Ayın menajeri (mock): oturumdaki menajer bir kez seçildi (sunucu puan tablosundan seçer).
    managerOfMonth:
      userId === mockUser.id
        ? [
            {
              season: seasons[0] ?? 1,
              fromRound: 1,
              toRound: 4,
              clubId: club.id,
              clubName: club.name,
              points: 10,
              goalDiff: 6,
              goalsFor: 9,
              reward: 500,
            },
          ]
        : [],
  };
}

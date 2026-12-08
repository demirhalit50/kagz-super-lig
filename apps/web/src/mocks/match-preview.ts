/**
 * Mock maç önü: muhtemel 11'ler (`getMatchPreview`) ve iki menajerin ikili geçmişi
 * (`getMatchHeadToHead`). Sadeleştirme: kayıtlı taktik olduğu gibi döner; kayıt yoksa maç saatinde
 * sakat ve cezalı olmayanlardan otomatik dizilim. Gerçek onarım ve hesap sunucuda.
 */
import { autoPickTactic } from "@kagz/engine";
import {
  HEAD_TO_HEAD_RECENT,
  type Fixture,
  type HeadToHead,
  type HeadToHeadMatch,
  type ManagerRecord,
  type MatchPreview,
  type PreviewLineup,
  type SavedTactic,
} from "@kagz/shared";
import { clubs, fixturesWithScores, mockUser, playersByClub } from "./data";

function lineupFor(
  clubId: string,
  kickoff: string,
  saved: SavedTactic | undefined,
  final: boolean,
): PreviewLineup | null {
  const squad = playersByClub.get(clubId) ?? [];
  const at = Date.parse(kickoff);
  const fit = squad.filter(
    (p) =>
      !p.injuredMatches &&
      !p.suspendedMatches &&
      !(p.injuredUntil && Date.parse(p.injuredUntil) > at),
  );
  const tactic = saved?.tactic ?? (fit.length >= 11 ? autoPickTactic(fit) : null);
  if (!tactic) return null;
  const byId = new Map(squad.map((p) => [p.id, p]));
  return {
    formation: tactic.formation,
    starters: [...tactic.lineup]
      .sort((a, b) => a.slot - b.slot)
      .map((s) => {
        const p = byId.get(s.playerId);
        return {
          slot: s.slot,
          playerId: s.playerId,
          shirtNumber: p?.shirtNumber ?? null,
          name: p ? `${p.firstName} ${p.lastName}` : "?",
          position: p?.position ?? "?",
        };
      }),
    source: saved ? "saved" : "auto",
    final,
  };
}

export function matchPreview(
  f: Fixture,
  savedTactic: (clubId: string) => SavedTactic | undefined,
): MatchPreview | null {
  if (f.status !== "scheduled" && f.status !== "locked") return null;
  const final = f.status === "locked";
  return {
    fixtureId: f.id,
    home: lineupFor(f.homeClubId, f.scheduledAt, savedTactic(f.homeClubId), final),
    away: lineupFor(f.awayClubId, f.scheduledAt, savedTactic(f.awayClubId), final),
  };
}

/** Mock'ta menajeri olan kulüpler: kulüp sahibi adı varsa menajer sayılır. */
function managerOf(clubId: string) {
  const club = clubs.find((c) => c.id === clubId);
  if (!club?.ownerName || club.isBot) return null;
  return {
    userId: club.id === mockUser.clubId ? mockUser.id : `manager-${club.id}`,
    name: club.ownerName,
    clubId: club.id,
  };
}

const emptyRecord = (): ManagerRecord => ({
  played: 0,
  wins: 0,
  draws: 0,
  losses: 0,
  goalsFor: 0,
  goalsAgainst: 0,
});

/** İki kulübün menajerleri arasındaki oynanmış maçlar (ev sahibinin menajeri açısından). */
export function matchHeadToHead(f: Fixture): HeadToHead | null {
  const manager = managerOf(f.homeClubId);
  const opponent = managerOf(f.awayClubId);
  if (!manager || !opponent) return null;
  const mine = manager.clubId;
  const theirs = opponent.clubId;
  const played: HeadToHeadMatch[] = fixturesWithScores()
    .filter(
      (x) =>
        x.status === "played" &&
        x.score &&
        ((x.homeClubId === mine && x.awayClubId === theirs) ||
          (x.homeClubId === theirs && x.awayClubId === mine)),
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
      managerSide: x.homeClubId === mine ? "home" : "away",
    }))
    .sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt));
  const record = emptyRecord();
  let biggest: HeadToHeadMatch | null = null;
  for (const m of played) {
    const gf = m.managerSide === "home" ? m.homeScore : m.awayScore;
    const ga = m.managerSide === "home" ? m.awayScore : m.homeScore;
    record.played += 1;
    record.goalsFor += gf;
    record.goalsAgainst += ga;
    if (gf > ga) record.wins += 1;
    else if (gf === ga) record.draws += 1;
    else record.losses += 1;
    const margin = Math.abs(m.homeScore - m.awayScore);
    if (!biggest || margin > Math.abs(biggest.homeScore - biggest.awayScore)) biggest = m;
  }
  return {
    manager,
    opponent,
    record,
    biggestMargin: biggest,
    recent: played.slice(0, HEAD_TO_HEAD_RECENT),
    friendly: emptyRecord(),
  };
}

/**
 * Mock Salı Turnuvası (`getTournament`, `listTournaments`, `getTournamentById`, `joinTournament`,
 * `leaveTournament`). Sadeleştirmeler: kaydı açık bir turnuva (sıradaki Salı 21:00) ve biten bir
 * turnuva hazır gelir; biten turnuvada menajersiz kulüpler de oynamış sayılır (mock'ta yalnızca iki
 * menajer var) ve maçlarının ekranı yoktur. Kura gerçek tarifle hesaplanır: doğrulama ekranı aynı
 * sonucu bulur. Turnuva ilerlemez (kayıt kapanmaz). Gerçek iş sunucuda (`league/tournament.ts`).
 */
import type {
  LiveSpeed,
  Tournament,
  TournamentOverview,
  TournamentRules,
  TournamentSpeed,
  TournamentSummary,
  TournamentTie,
} from "@kagz/shared";
import { clubs, MOCK_TRADE_PARTNER_ID } from "./data";
import { sha256Hex } from "./sha256";

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
export const TOURNAMENT_RULES: TournamentRules = {
  entryCloseMinutes: 60,
  speed: 2,
  roundGapMinutes: 3,
  prizeWinner: 1500,
  prizeFinalist: 500,
};

/** Sıradaki (ya da bir önceki) Salı 18:00 UTC (İstanbul 21:00). */
function tuesday(now: number, weeksAhead: number): number {
  const d = new Date(now);
  const base = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 18);
  const ahead = (2 - d.getUTCDay() + 7) % 7;
  const next = base + ahead * DAY;
  return (next > now ? next : next + 7 * DAY) + weeksAhead * 7 * DAY;
}

/** Kura sırası: sha256("<tohum>:<kulüp id>") küçükten büyüğe (sunucudaki `drawOrder`). */
const drawOrder = (ids: readonly string[], seed: string) =>
  ids
    .map((id) => ({ id, key: sha256Hex(`${seed}:${id}`) }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.id < b.id ? -1 : 1))
    .map((x) => x.id);

/** Kura tohumu (shared `tournament.ts`'teki tarif). */
export const drawSeedOf = (startsAt: string, entrants: readonly string[], seed: string) =>
  sha256Hex(["kagz-tournament-draw:v1", startsAt, [...entrants].sort().join(","), seed].join("|"));

let current: Tournament;
let last: Tournament;
let speed: LiveSpeed = TOURNAMENT_RULES.speed;

function finishedTournament(now: number): Tournament {
  const startsAt = new Date(tuesday(now, -1)).toISOString();
  const seed = "mock-tohum-sali-1";
  const players = clubs
    .filter((c) => !c.joinsSeason)
    .slice(0, 3)
    .map((c) => c.id);
  const entrants = [...new Set([...players, MOCK_TRADE_PARTNER_ID])];
  const order = drawOrder(entrants, `${drawSeedOf(startsAt, entrants, seed)}:bracket`);
  const at = (m: number) => new Date(Date.parse(startsAt) + m * MIN).toISOString();
  const tie = (
    id: string,
    round: TournamentTie["round"],
    slot: number,
    home: string,
    away: string,
    score: [number, number],
    pens: [number, number] | null,
    when: string,
  ): TournamentTie => {
    const homeWins = score[0] > score[1] || (pens !== null && pens[0] > pens[1]);
    return {
      id,
      round,
      slot,
      fixtureId: `tournament-fixture-${id}`,
      homeClubId: home,
      awayClubId: away,
      scheduledAt: when,
      status: "played",
      score: { home: score[0], away: score[1] },
      penalties: pens ? { home: pens[0], away: pens[1] } : null,
      winnerClubId: homeWins ? home : away,
    };
  };
  const s0 = tie("t1-sf0", "semiFinal", 0, order[0]!, order[1]!, [2, 1], null, at(0));
  const s1 = tie("t1-sf1", "semiFinal", 1, order[2]!, order[3]!, [1, 1], [4, 3], at(0));
  const final = tie("t1-f", "final", 0, s0.winnerClubId!, s1.winnerClubId!, [3, 0], null, at(5));
  return {
    id: "tournament-1",
    season: 1,
    status: "finished",
    cancelReason: null,
    entryClosesAt: new Date(Date.parse(startsAt) - 60 * MIN).toISOString(),
    startsAt,
    entrants: entrants.map((clubId, i) => ({
      clubId,
      joinedAt: new Date(Date.parse(startsAt) - (5 - i) * 60 * MIN).toISOString(),
      selected: true,
    })),
    size: 4,
    participantClubIds: order,
    ties: [s0, s1, final],
    championClubId: final.winnerClubId,
    runnerUpClubId: final.winnerClubId === final.homeClubId ? final.awayClubId : final.homeClubId,
    seedHash: sha256Hex(seed),
    seed,
  };
}

function openTournament(now: number): Tournament {
  // Kaydı hâlâ açık olan ilk Salı: Salı kayıt kapandıktan sonra (17:00–18:00 UTC) bir sonraki hafta.
  let starts = tuesday(now, 0);
  if (starts - TOURNAMENT_RULES.entryCloseMinutes * MIN <= now) starts += 7 * DAY;
  return {
    id: "tournament-2",
    season: 1,
    status: "open",
    cancelReason: null,
    entryClosesAt: new Date(starts - TOURNAMENT_RULES.entryCloseMinutes * MIN).toISOString(),
    startsAt: new Date(starts).toISOString(),
    entrants: [
      {
        clubId: MOCK_TRADE_PARTNER_ID,
        joinedAt: new Date(now - 30 * MIN).toISOString(),
        selected: null,
      },
    ],
    size: null,
    participantClubIds: [],
    ties: [],
    championClubId: null,
    runnerUpClubId: null,
    seedHash: sha256Hex("mock-tohum-sali-2"),
    seed: null,
  };
}

export function resetTournaments(now = Date.now()) {
  last = finishedTournament(now);
  current = openTournament(now);
  speed = TOURNAMENT_RULES.speed;
}
resetTournaments();

/** Adminin seçtiği hız (gerçekte `live/matchday-speed.ts`). */
export const tournamentSpeed = (): TournamentSpeed => ({
  id: current.id,
  startsAt: current.startsAt,
  speed: speed,
  live: 0,
});
export function setTournamentSpeed(value: LiveSpeed) {
  speed = value;
}

export const tournamentOverview = (): TournamentOverview => ({
  current,
  last,
  rules: { ...TOURNAMENT_RULES, speed },
});

export const tournamentHistory = (): TournamentSummary[] =>
  [last].map((t): TournamentSummary => ({
    id: t.id,
    season: t.season,
    startsAt: t.startsAt,
    status: t.status,
    size: t.size,
    participantCount: t.participantClubIds.length,
    championClubId: t.championClubId,
    runnerUpClubId: t.runnerUpClubId,
  }));

export const tournamentById = (id: string) => [current, last].find((t) => t.id === id) ?? null;

/** Kulübün Salı Turnuvası şampiyonlukları (müze sayacı ve menajer sayfası). */
export const tournamentTitlesOf = (clubId: string) =>
  [last].filter((t) => t.status === "finished" && t.championClubId === clubId);

export type TournamentEntryOutcome =
  | { ok: true; tournament: Tournament }
  | { ok: false; status: 403 | 409; code: string; message: string };

export function setTournamentEntry(
  userClubId: string | null,
  clubId: string,
  join: boolean,
  now = Date.now(),
): TournamentEntryOutcome {
  if (userClubId !== clubId) {
    return { ok: false, status: 403, code: "forbidden", message: "Yalnızca kulübün sahibi" };
  }
  if (current.status !== "open" || now >= Date.parse(current.entryClosesAt)) {
    return { ok: false, status: 409, code: "tournament_closed", message: "Kayıt kapalı" };
  }
  const club = clubs.find((c) => c.id === clubId);
  if (!club || club.isBot || !club.ownerName) {
    return { ok: false, status: 409, code: "not_eligible", message: "Bu kulüp katılamaz" };
  }
  const has = current.entrants.some((e) => e.clubId === clubId);
  if (join && !has) {
    current = {
      ...current,
      entrants: [
        ...current.entrants,
        { clubId, joinedAt: new Date(now).toISOString(), selected: null },
      ],
    };
  } else if (!join && has) {
    current = { ...current, entrants: current.entrants.filter((e) => e.clubId !== clubId) };
  }
  return { ok: true, tournament: current };
}

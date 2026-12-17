import { Rng } from "@kagz/engine";
import {
  AWARD_KINDS,
  type Award,
  type AwardCandidate,
  type AwardKind,
  type AwardRules,
  type Fixture,
  type GoalOfWeekWinner,
  type PlayerPublic,
  type SeasonAwards,
  type User,
  type VoteAwardBody,
} from "@kagz/shared";
import { findPlayer } from "./admin-corrections";
import { playersByClub, quickResult } from "./data";

const DAY = 86_400_000;

export interface AwardsInput {
  /** Sezonun lig maçları. */
  league: Fixture[];
  /** Sezonun haftanın golü kazananları (Puskás adayları). */
  goalWinners: GoalOfWeekWinner[];
  championClubId: string | null;
  cupWinnerClubId: string | null;
  rules: AwardRules;
}

interface Stat {
  matches: number;
  sum: number;
}

/** Oyuncuların lig maç puanları ve kulüplerin oynadığı lig maçı sayısı. */
function seasonStats(league: Fixture[]) {
  const players = new Map<string, Stat>();
  const clubMatches = new Map<string, number>();
  for (const f of league) {
    if (f.status !== "played") continue;
    for (const id of [f.homeClubId, f.awayClubId]) {
      clubMatches.set(id, (clubMatches.get(id) ?? 0) + 1);
    }
    const r = quickResult(f).ratings;
    for (const x of [...r.home, ...r.away]) {
      const s = players.get(x.playerId) ?? { matches: 0, sum: 0 };
      s.matches++;
      s.sum += x.rating;
      players.set(x.playerId, s);
    }
  }
  return { players, clubMatches };
}

type Stats = ReturnType<typeof seasonStats>;
const avg = (s: Stat | undefined) =>
  s && s.matches ? Math.round((s.sum / s.matches) * 100) / 100 : null;

function base(kind: AwardKind, p: PlayerPublic, stats: Stats, key = p.id): AwardCandidate {
  const s = stats.players.get(p.id);
  return {
    id: `${kind}-${key}`,
    playerId: p.id,
    playerName: `${p.firstName} ${p.lastName}`,
    clubId: p.clubId ?? "",
    age: p.age,
    matches: s?.matches ?? 0,
    averageRating: avg(s),
    transferFee: null,
    goal: null,
    votes: null,
  };
}

/** Kürdon'dor / genç: kulübünün maçlarının en az `minMatchShare`'inde oynamış, ortalaması en yüksek. */
function bestPlayers(
  kind: AwardKind,
  stats: Stats,
  rules: AwardRules,
  filter: (p: PlayerPublic) => boolean,
): AwardCandidate[] {
  const list: AwardCandidate[] = [];
  for (const [clubId, players] of playersByClub) {
    const need = Math.ceil((stats.clubMatches.get(clubId) ?? 0) * rules.minMatchShare);
    for (const p of players) {
      const s = stats.players.get(p.id);
      if (!s || s.matches < Math.max(1, need) || !filter(p)) continue;
      list.push(base(kind, p, stats));
    }
  }
  return list
    .sort(
      (a, b) =>
        b.averageRating! - a.averageRating! || b.matches - a.matches || a.id.localeCompare(b.id),
    )
    .slice(0, rules.candidates);
}

/** SAHTE: mock'ta açık artırma geçmişi yok; bu sezon alınmış sayılan oyuncular ve bedelleri. */
export function mockPurchases(season: number): Array<{ player: PlayerPublic; fee: number }> {
  const rng = new Rng(`flop:${season}`);
  const all = [...playersByClub.values()].flat();
  const out: Array<{ player: PlayerPublic; fee: number }> = [];
  const used = new Set<string>();
  while (out.length < 10 && used.size < all.length) {
    const p = rng.pick(all);
    if (used.has(p.id)) continue;
    used.add(p.id);
    out.push({ player: p, fee: rng.int(10, 160) * 50_000 });
  }
  return out;
}

/**
 * Yılın Çöpü: "pahalı ama kötü". Puan = bedel × (7 − ortalama); 3 maçtan az oynayanın ortalaması
 * 5,5 sayılır (pahalı ama oynamayan da aday olur). Sunucu varsayılanının kopyası (`settings` ›
 * `awards.flop`; Hamıbıra onayı, 2026-12-09).
 */
function flops(season: number, stats: Stats, rules: AwardRules): AwardCandidate[] {
  return mockPurchases(season)
    .map(({ player, fee }) => {
      const c = { ...base("flop", player, stats), transferFee: fee };
      const r = c.matches >= 3 && c.averageRating !== null ? c.averageRating : 5.5;
      return { c, score: fee * (7 - Math.min(7, r)) };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.c.id.localeCompare(b.c.id))
    .slice(0, rules.candidates)
    .map((x) => x.c);
}

function puskas(winners: GoalOfWeekWinner[], stats: Stats): AwardCandidate[] {
  return [...winners]
    .sort((a, b) => a.week - b.week)
    .flatMap((w) => {
      const p = findPlayer(w.candidate.playerId);
      if (!p) return [];
      return [
        {
          ...base("puskas", p, stats, w.candidate.id),
          clubId: w.candidate.clubId,
          goal: {
            fixtureId: w.candidate.fixtureId,
            week: w.week,
            t: w.candidate.t,
            minute: w.candidate.minute,
            ...(w.candidate.added ? { added: w.candidate.added } : {}),
            difficulty: w.candidate.difficulty,
          },
        },
      ];
    })
    .slice(0, 30);
}

const votes = new Map<string, Map<string, string>>();
let revealed = false;
export function resetAwards() {
  votes.clear();
  revealed = false;
}
/** Mock'ta tarih geçmişte kaldığı için tören elle açılır (testler ve deneme). */
export const setAwardsRevealed = (v: boolean) => {
  revealed = v;
};

/** SAHTE: diğer lig üyelerinin oyları (açıklanınca görünür). */
function otherVotes(key: string, candidates: AwardCandidate[]): string[] {
  const rng = new Rng(`awards:${key}`);
  return candidates.length ? Array.from({ length: 6 }, () => rng.pick(candidates).id) : [];
}

export function seasonAwards(input: AwardsInput, user: User | null): SeasonAwards {
  const season = input.league[0]?.season ?? 1;
  const finished = input.league.length > 0 && input.league.every((f) => f.status === "played");
  const common = {
    season,
    rules: input.rules,
    championClubId: finished ? input.championClubId : null,
    cupWinnerClubId: input.cupWinnerClubId,
  };
  if (!finished) return { ...common, status: "notStarted", closesAt: null, awards: [] };

  const last = Math.max(...input.league.map((f) => Date.parse(f.scheduledAt)));
  const stats = seasonStats(input.league);
  const lists: Record<AwardKind, AwardCandidate[]> = {
    kurdondor: bestPlayers("kurdondor", stats, input.rules, () => true),
    puskas: puskas(input.goalWinners, stats),
    youngPlayer: bestPlayers(
      "youngPlayer",
      stats,
      input.rules,
      (p) => p.age <= input.rules.youngMaxAge,
    ),
    flop: flops(season, stats, input.rules),
  };
  const awards: Award[] = AWARD_KINDS.map((kind) => {
    const key = `${season}:${kind}`;
    const candidates = lists[kind];
    const myVoteId = user ? (votes.get(key)?.get(user.id) ?? null) : null;
    if (!revealed) return { kind, candidates, myVoteId, winnerId: null, totalVotes: null };
    const all = [...(votes.get(key)?.values() ?? []), ...otherVotes(key, candidates)];
    const counted = candidates.map((c) => ({ ...c, votes: all.filter((v) => v === c.id).length }));
    const winner = counted.reduce<AwardCandidate | null>(
      (b, c) => (!b || c.votes! > b.votes! ? c : b),
      null,
    );
    return {
      kind,
      candidates: counted,
      myVoteId,
      winnerId: winner?.id ?? null,
      totalVotes: all.length,
    };
  });
  return {
    ...common,
    status: revealed ? "revealed" : "voting",
    closesAt: new Date(last + input.rules.votingDays * DAY).toISOString(),
    awards,
  };
}

export type AwardVoteOutcome =
  | { ok: true; awards: SeasonAwards }
  | { ok: false; status: 404 | 409; code: string; message: string };

export function voteAward(input: AwardsInput, user: User, body: VoteAwardBody): AwardVoteOutcome {
  const current = seasonAwards(input, user);
  if (body.season !== current.season) {
    return { ok: false, status: 404, code: "not_candidate", message: "Bu sezonun oylaması yok" };
  }
  if (current.status !== "voting") {
    return { ok: false, status: 409, code: "voting_closed", message: "Oylama açık değil" };
  }
  const c = current.awards
    .find((a) => a.kind === body.kind)
    ?.candidates.find((x) => x.id === body.candidateId);
  if (!c) return { ok: false, status: 404, code: "not_candidate", message: "Bu oyuncu aday değil" };
  if (c.clubId === user.clubId) {
    return {
      ok: false,
      status: 409,
      code: "own_club_player",
      message: "Kendi takımının oyuncusuna oy veremezsin",
    };
  }
  const key = `${body.season}:${body.kind}`;
  const map = votes.get(key) ?? new Map<string, string>();
  map.set(user.id, c.id);
  votes.set(key, map);
  return { ok: true, awards: seasonAwards(input, user) };
}

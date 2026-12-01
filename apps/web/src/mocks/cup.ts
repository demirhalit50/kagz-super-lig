/**
 * Mock lig kupası. Kural GAME_DESIGN › Lig kupası; sayılar mock ayarlarından gelir.
 *
 * SAHTE kısımlar: motor henüz uzatma, penaltı atışları ve kupa ateşi oynatmıyor. 90 dakika gerçek
 * motorla (kupa ateşi olmadan) oynanır; berabere biterse uzatma ve penaltılar burada sabit seed'le
 * uydurulur. Ekran denensin diye mock'ta 1. tur oynanmış sayılır (`setCupProgress` ile değişir).
 */
import { Rng } from "@kagz/engine";
import {
  CUP_ROUNDS,
  computeStandings,
  type Cup,
  type CupRound,
  type CupRules,
  type CupTie,
  type Fixture,
} from "@kagz/shared";
import { clubs, fixtures, fixturesWithScores, quickResult } from "./data";

export const CUP_AFTER_LEAGUE_ROUNDS = [4, 9, 14, 19] as const;
const DAY = 86_400_000;

let progress = 1;
/** Kaç turun oynanmış sayılacağı (0–4). Testler ve mock ekranı için. */
export const setCupProgress = (n: number) => {
  progress = Math.max(0, Math.min(CUP_ROUNDS.length, n));
};
export const resetCup = () => {
  progress = 1;
};

/** Ligin o haftasından sonraki Perşembe 21:00 (İstanbul, UTC 18:00). */
function cupDate(afterLeagueRound: number): string {
  const league = fixtures.find((f) => f.round === afterLeagueRound)!;
  const d = new Date(Date.parse(league.scheduledAt) + DAY);
  while (d.getUTCDay() !== 4) d.setTime(d.getTime() + DAY);
  d.setUTCHours(18, 0, 0, 0);
  return d.toISOString();
}

function leaguePositions(): Map<string, number> {
  const rows = computeStandings(
    clubs.map((c) => c.id),
    fixturesWithScores(),
  );
  return new Map(rows.map((r) => [r.clubId, r.position]));
}

type Played = Pick<CupTie, "score" | "decidedBy" | "penalties" | "winnerClubId">;

/** 90 dakika motorla; berabereyse SAHTE uzatma ve penaltılar. */
function play(f: Fixture): Played {
  const r = quickResult(f);
  const score = { ...r.score };
  if (score.home !== score.away) {
    return {
      score,
      decidedBy: "regular",
      penalties: null,
      winnerClubId: score.home > score.away ? f.homeClubId : f.awayClubId,
    };
  }
  const rng = new Rng(`kagz-mock-cup-et-${f.id}`);
  if (rng.chance(0.4)) {
    if (rng.chance(0.5)) score.home++;
    else score.away++;
    return {
      score,
      decidedBy: "extraTime",
      penalties: null,
      winnerClubId: score.home > score.away ? f.homeClubId : f.awayClubId,
    };
  }
  const pens = { home: 0, away: 0 };
  for (let i = 0; i < 5; i++) {
    if (rng.chance(0.75)) pens.home++;
    if (rng.chance(0.75)) pens.away++;
  }
  while (pens.home === pens.away) {
    const h = rng.chance(0.75);
    const a = rng.chance(0.75);
    if (h) pens.home++;
    if (a) pens.away++;
  }
  return {
    score,
    decidedBy: "penalties",
    penalties: pens,
    winnerClubId: pens.home > pens.away ? f.homeClubId : f.awayClubId,
  };
}

/** Şanslı kaybedenler: penaltıyla elenen, az farkla kaybeden, çok gol atan, ligde altta olan. */
function luckyLosers(ties: CupTie[], pos: Map<string, number>, n: number): string[] {
  const losers = ties.map((t) => {
    const loser = t.winnerClubId === t.homeClubId ? t.awayClubId : t.homeClubId;
    const isHome = loser === t.homeClubId;
    const own = isHome ? t.score!.home : t.score!.away;
    const other = isHome ? t.score!.away : t.score!.home;
    return { loser, pens: t.decidedBy === "penalties", diff: other - own, goals: own };
  });
  losers.sort(
    (a, b) =>
      Number(b.pens) - Number(a.pens) ||
      a.diff - b.diff ||
      b.goals - a.goals ||
      (pos.get(b.loser) ?? 0) - (pos.get(a.loser) ?? 0),
  );
  return losers.slice(0, n).map((l) => l.loser);
}

function build(rules: CupRules): { cup: Cup; fixtures: Fixture[] } {
  const allFixtures: Fixture[] = [];
  const pos = leaguePositions();
  const rounds: CupRound[] = [];
  let participants = clubs.map((c) => c.id);
  let championClubId: string | null = null;
  CUP_ROUNDS.forEach((round, ri) => {
    const afterLeagueRound = CUP_AFTER_LEAGUE_ROUNDS[ri]!;
    const scheduledAt = cupDate(afterLeagueRound);
    const drawn = ri <= progress && participants.length >= 2;
    const ties: CupTie[] = [];
    let lucky: string[] = [];
    if (drawn) {
      const rng = new Rng(`kagz-mock-cup-draw-${round}`);
      const pool = [...participants];
      const order: string[] = [];
      while (pool.length) order.push(pool.splice(rng.int(0, pool.length - 1), 1)[0]!);
      const neutral = round === "final";
      for (let i = 0; i + 1 < order.length; i += 2) {
        const a = order[i]!;
        const b = order[i + 1]!;
        // Ligde daha altta olan (sıra numarası büyük) iç sahada oynar.
        const [home, away] = neutral || (pos.get(a) ?? 0) >= (pos.get(b) ?? 0) ? [a, b] : [b, a];
        const gap = Math.abs((pos.get(home) ?? 0) - (pos.get(away) ?? 0));
        const lower = (pos.get(home) ?? 0) > (pos.get(away) ?? 0) ? home : away;
        const fixture: Fixture = {
          id: `cup-${ri + 1}-${i / 2 + 1}`,
          season: 1,
          round: ri + 1,
          homeClubId: home,
          awayClubId: away,
          scheduledAt,
          status: ri < progress ? "played" : "scheduled",
          seedHash: `mock-hash-cup-${ri + 1}-${i / 2 + 1}`.padEnd(64, "0"),
          score: null,
          competition: "cup",
        };
        allFixtures.push(fixture);
        const result: Played =
          ri < progress
            ? play(fixture)
            : { score: null, decidedBy: null, penalties: null, winnerClubId: null };
        ties.push({
          id: fixture.id,
          round,
          fixtureId: fixture.id,
          homeClubId: home,
          awayClubId: away,
          neutral,
          scheduledAt,
          status: fixture.status,
          ...result,
          underdogClubId: gap >= rules.underdogGap ? lower : null,
        });
      }
      if (ri < progress) {
        const winners = ties.map((t) => t.winnerClubId!);
        if (round === "firstRound") lucky = luckyLosers(ties, pos, rules.luckyLosers);
        participants = [...winners, ...lucky];
        if (round === "final") championClubId = winners[0] ?? null;
      }
    }
    rounds.push({ round, afterLeagueRound, scheduledAt, drawn, ties, luckyLoserClubIds: lucky });
  });
  return { cup: { season: 1, rounds, championClubId, rules }, fixtures: allFixtures };
}

/** Kupa maçlarının fikstür kayıtları (maç ekranı için). */
export function cupFixtures(rules: CupRules): Fixture[] {
  return build(rules).fixtures;
}

export function cup(rules: CupRules): Cup {
  return build(rules).cup;
}

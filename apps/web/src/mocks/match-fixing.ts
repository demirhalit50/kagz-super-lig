import type {
  ClearMatchFixingBody,
  MatchFixingCase,
  MatchFixingCases,
  MatchFixingDetail,
  MatchFixingLineupEntry,
  MatchFixingPenalty,
  MatchFixingPenaltyBody,
  MatchFixingPenaltyResult,
  MatchFixingSuspect,
  User,
} from "@kagz/shared";
import { clubs, fixtures, getResult } from "./data";

/**
 * Şike tespiti (mock; GAME_DESIGN › Admin paneli ve güven › Şike tespiti). Gerçek puanı sunucu
 * lig maçı bitince hesaplar; mock'ta oynanmış iki maç şüpheli sayılır: biri başka iki kulübün
 * (karar verilebilir), biri adminin kendi kulübünün maçı (karar verilemez).
 */
export const MOCK_MATCH_FIXING_RULES = { threshold: 50, watch: 30 } as const;

const suspect = (clubId: string, points: number): MatchFixingSuspect => ({
  clubId,
  clubName: clubs.find((c) => c.id === clubId)?.name ?? "?",
  points,
  flagged: points >= MOCK_MATCH_FIXING_RULES.threshold,
  signals: [
    {
      kind: "strength",
      points: Math.min(40, points - 24),
      detail: "En iyi 11 ile sahadaki 11 arasında ortalama 9,2 güç farkı",
    },
    { kind: "position", points: 8, detail: "1 oyuncu mevkisinden uzakta" },
    { kind: "passive", points: 16, detail: "Oyun anlayışı + pres 3, son maçların ortalaması 6,0" },
  ].filter((s) => s.points > 0) as MatchFixingSuspect["signals"],
  exceptions: [],
  status: "open",
});

let statusOverrides = new Map<string, MatchFixingSuspect["status"]>();
let penalties: (MatchFixingPenalty & { fixtureId: string })[] = [];
let cancelled = new Set<string>();

export function resetMatchFixing() {
  statusOverrides = new Map();
  penalties = [];
  cancelled = new Set();
}

/** Mock'ta şüpheli sayılan maçlar: biri başkalarının, biri adminin kendi kulübünün. */
export function mockMatchFixingCases(user: User | null): MatchFixingCases {
  const played = fixtures.filter((f) => f.status === "played");
  const others = played.find((f) => f.homeClubId !== user?.clubId && f.awayClubId !== user?.clubId);
  const own = played.find((f) => f.homeClubId === user?.clubId || f.awayClubId === user?.clubId);
  const cases: MatchFixingCase[] = [];
  for (const [f, points] of [
    [others, 68],
    [own, 42],
  ] as const) {
    if (!f) continue;
    const s = suspect(f.awayClubId, points);
    s.status = statusOverrides.get(`${f.id}:${s.clubId}`) ?? s.status;
    cases.push({
      fixtureId: f.id,
      season: f.season,
      round: f.round,
      playedAt: f.scheduledAt,
      homeClubId: f.homeClubId,
      homeName: clubs.find((c) => c.id === f.homeClubId)?.name ?? "?",
      awayClubId: f.awayClubId,
      awayName: clubs.find((c) => c.id === f.awayClubId)?.name ?? "?",
      score: f.score ?? getResult(f).score,
      suspects: [s],
      openClaims: 0,
      ownClub: f.homeClubId === user?.clubId || f.awayClubId === user?.clubId,
    });
  }
  return { ...MOCK_MATCH_FIXING_RULES, cases };
}

const lineup = (clubId: string, weak: boolean): MatchFixingLineupEntry[] =>
  ["GK", "RB", "CB", "CB", "LB", "DM", "CM", "CM", "RW", "LW", "ST"].map((slot, i) => ({
    playerId: `${clubId}-p${i}`,
    name: `Oyuncu ${i + 1}`,
    position: weak && i === 0 ? "ST" : (slot as MatchFixingLineupEntry["position"]),
    slotPosition: slot as MatchFixingLineupEntry["slotPosition"],
    ability: weak ? 52 + (i % 4) : 64 + (i % 5),
    condition: 90,
    age: 22 + i,
  }));

/** Detaylı tarama (mock): dizilimler uydurma, bir kupon, bir takas. */
export function mockMatchFixingDetail(
  fixtureId: string,
  user: User | null,
): MatchFixingDetail | null {
  const c = mockMatchFixingCases(user).cases.find((x) => x.fixtureId === fixtureId);
  if (!c) return null;
  return {
    ...c,
    suspects: c.suspects.map((s) => ({
      ...s,
      played: lineup(s.clubId, true),
      best: lineup(s.clubId, false),
      recentTactics: [
        {
          fixtureId: "f-prev",
          round: Math.max(1, c.round - 1),
          opponentName: c.homeName,
          formation: "4-3-3",
          mentality: 4,
          pressing: 3,
        },
      ],
      tactic: {
        formation: "5-4-1",
        mentality: 1,
        pressing: 1,
        minMentality: 1,
        minPressing: 1,
        liveChanges: 0,
      },
    })),
    bets: [
      {
        userName: "Mock Menajer",
        clubName: c.homeName,
        kind: "coupon",
        pick: "Maç sonucu: 1",
        selections: 1,
        stake: 500,
        status: cancelled.has(fixtureId) ? "void" : "won",
        payout: cancelled.has(fixtureId) ? 500 : 1400,
        against: true,
      },
    ],
    trades: [],
    claims: [],
    penalties: penalties
      .filter((p) => p.fixtureId === fixtureId)
      .map(({ fixtureId: _f, ...p }) => p),
    betsCancelled: cancelled.has(fixtureId),
    simulation: { status: "none", runs: 0, clubs: [], finishedAt: null },
  };
}

type Decision<T> =
  { ok: true; value: T } | { ok: false; status: number; code: string; message: string };

function decidable(
  fixtureId: string,
  clubId: string,
  user: User | null,
): Decision<MatchFixingCase> {
  const c = mockMatchFixingCases(user).cases.find((x) => x.fixtureId === fixtureId);
  if (!c) return { ok: false, status: 404, code: "not_found", message: "Maç bulunamadı" };
  if (c.ownClub) {
    return { ok: false, status: 403, code: "own_club_match", message: "Kendi kulübünün maçı" };
  }
  if (clubId !== c.homeClubId && clubId !== c.awayClubId) {
    return { ok: false, status: 400, code: "bad_request", message: "Kulüp bu maçta oynamadı" };
  }
  return { ok: true, value: c };
}

export function mockPenalize(
  fixtureId: string,
  body: MatchFixingPenaltyBody,
  user: User | null,
): Decision<MatchFixingPenaltyResult> {
  const d = decidable(fixtureId, body.clubId, user);
  if (!d.ok) return d;
  if (body.cancelBets && cancelled.has(fixtureId)) {
    return { ok: false, status: 409, code: "bets_already_cancelled", message: "Zaten iptal" };
  }
  if (body.cancelBets) cancelled.add(fixtureId);
  statusOverrides.set(`${fixtureId}:${body.clubId}`, "punished");
  const penalty: MatchFixingPenalty = {
    id: `penalty-${penalties.length + 1}`,
    clubId: body.clubId,
    clubName: clubs.find((c) => c.id === body.clubId)?.name ?? "?",
    points: body.points,
    fine: body.fine,
    cancelBets: body.cancelBets,
    morale: body.morale,
    announced: body.announce,
    reason: body.reason,
    createdAt: new Date().toISOString(),
  };
  penalties.push({ ...penalty, fixtureId });
  return {
    ok: true,
    value: {
      penalty,
      bets: body.cancelBets
        ? { coupons: 1, liveBets: 0, reclaimed: 900, negativeWallets: 0 }
        : null,
    },
  };
}

export function mockClear(
  fixtureId: string,
  body: ClearMatchFixingBody,
  user: User | null,
): Decision<MatchFixingDetail> {
  const d = decidable(fixtureId, body.clubId, user);
  if (!d.ok) return d;
  statusOverrides.set(`${fixtureId}:${body.clubId}`, "cleared");
  return { ok: true, value: mockMatchFixingDetail(fixtureId, user)! };
}

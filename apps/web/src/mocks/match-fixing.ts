import type { MatchFixingCase, MatchFixingCases, MatchFixingSuspect, User } from "@kagz/shared";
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

export function resetMatchFixing() {
  statusOverrides = new Map();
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

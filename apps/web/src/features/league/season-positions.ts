import { computeStandings, type Division, type Fixture } from "@kagz/shared";

export interface SeasonPosition {
  round: number;
  position: number;
  points: number;
}

/**
 * Kulübün her lig haftası sonundaki sırası: o haftaya kadar oynanmış lig maçlarından puan tablosu
 * (`computeStandings`, sunucuyla aynı ölçütler). Kupa maçları sayılmaz; iki ligde yalnızca
 * kulübün ligi. Son eşitlik ölçütü sezonun kura sırasıdır ve istemcide yoktur; `order` (güncel
 * puan tablosunun sırası) onun yerine geçer, yalnızca her şeyi eşit takımlarda fark eder.
 */
export function seasonPositions(
  clubId: string,
  fixtures: readonly Fixture[],
  division: Division | undefined,
  order: readonly string[] = [],
): SeasonPosition[] {
  const league = fixtures.filter(
    (f) => (f.competition ?? "league") === "league" && f.division === division,
  );
  if (!league.some((f) => f.homeClubId === clubId || f.awayClubId === clubId)) return [];
  const ids = new Set(league.flatMap((f) => [f.homeClubId, f.awayClubId]));
  const clubIds = [
    ...order.filter((id) => ids.has(id)),
    ...[...ids].filter((id) => !order.includes(id)),
  ];
  const rounds = [
    ...new Set(league.filter((f) => f.status === "played" && f.score).map((f) => f.round)),
  ].sort((a, b) => a - b);

  return rounds.flatMap((round) => {
    const row = computeStandings(
      clubIds,
      league.filter((f) => f.round <= round),
    ).find((r) => r.clubId === clubId);
    return row ? [{ round, position: row.position, points: row.points }] : [];
  });
}

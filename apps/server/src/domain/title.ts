import { POINTS_WIN, computeStandings, type Fixture } from "@kagz/shared";

export type TitleFixture = Pick<
  Fixture,
  "homeClubId" | "awayClubId" | "round" | "scheduledAt" | "status" | "score"
>;

/**
 * Şampiyonluğu kesinleşen kulüp; henüz kesin değilse null.
 *
 * Kesinlik: lider, kalan bütün maçlarını kazansa bile hiçbir rakibin **puanca** yetişememesi
 * (puan eşitliği averaj ölçütlerine kalacağı için kesin sayılmaz) ya da sezonun bütün maçlarının
 * oynanmış olması (sıralama `computeStandings`'in eşitlik kurallarıyla). Oynanmamış her maç
 * (ertelenen ve yayındaki dahil) "kalan maç"tır; admin'in iptal ettiği (`cancelled`) maç değildir. `clubIds` sezonun kura sırasıdır.
 */
export function clinchedChampion(
  clubIds: readonly string[],
  fixtures: readonly TitleFixture[],
  /** Puan cezaları (kulüp → silinen puan; GAME_DESIGN › Kredi). */
  deductions?: ReadonlyMap<string, number>,
): string | null {
  if (fixtures.length === 0) return null;
  const table = computeStandings(clubIds, fixtures, deductions);
  const leader = table[0];
  if (!leader) return null;
  const remaining = new Map<string, number>();
  for (const f of fixtures) {
    if ((f.status === "played" && f.score !== null) || f.status === "cancelled") continue;
    remaining.set(f.homeClubId, (remaining.get(f.homeClubId) ?? 0) + 1);
    remaining.set(f.awayClubId, (remaining.get(f.awayClubId) ?? 0) + 1);
  }
  if (remaining.size === 0) return leader.clubId;
  for (const row of table.slice(1)) {
    const reach = row.points + POINTS_WIN * (remaining.get(row.clubId) ?? 0);
    if (reach >= leader.points) return null;
  }
  return leader.clubId;
}

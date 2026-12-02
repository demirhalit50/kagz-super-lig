/**
 * Bilet geliri (GAME_DESIGN › Stadyum ve ekonomi): kapasite × doluluk. Doluluk ev sahibinin
 * formuna ve rakibin gücüne bağlıdır; kapasite stadyum seviyesinden gelir. Derbi etkisi Faz 7'de.
 * Saf fonksiyonlar; sayılar `settings` › `economy.tickets` ve `facility.stadium`.
 */
export interface TicketRules {
  /** Tam dolu 1. seviye stadyumun maç geliri (€); büyük stadyumda kapasiteyle orantılı artar. */
  fullHouse: number;
  baseOccupancy: number;
  /** Son 5 maçtaki her galibiyet dolulukta bu kadar artış, her yenilgi bu kadar düşüş. */
  formStep: number;
  /** Rakip liderse doluluk bu kadar artar, sonuncuysa bu kadar düşer (arası doğrusal). */
  opponentSwing: number;
  minOccupancy: number;
}

export type Result = "W" | "D" | "L";

/** Son 5 maçın form puanı: galibiyet +1, yenilgi −1 (−5 … +5). */
export function formPoints(lastResults: readonly Result[]): number {
  return lastResults.slice(-5).reduce((s, r) => s + (r === "W" ? 1 : r === "L" ? -1 : 0), 0);
}

/**
 * Doluluk (0–1). `opponentRank` rakibin puan tablosundaki sırası (1 = lider); sezonun ilk
 * maçlarında sıra anlamsızken `null` verilir ve rakip etkisi olmaz.
 */
export function occupancy(
  form: number,
  opponentRank: number | null,
  clubCount: number,
  rules: TicketRules,
): number {
  const opponent =
    opponentRank === null || clubCount < 2
      ? 0
      : rules.opponentSwing * (1 - (2 * (opponentRank - 1)) / (clubCount - 1));
  const value = rules.baseOccupancy + rules.formStep * form + opponent;
  return Math.min(1, Math.max(rules.minOccupancy, value));
}

/**
 * Maçın bilet geliri (€), bin €'ya yuvarlanır. `capacityFactor`: ev sahibinin stadyum kapasitesinin
 * 1. seviye stadyuma oranı (büyük stadyum aynı dolulukta daha çok bilet satar).
 */
export function ticketIncome(
  form: number,
  opponentRank: number | null,
  clubCount: number,
  rules: TicketRules,
  capacityFactor = 1,
): number {
  const full = rules.fullHouse * Math.max(0, capacityFactor);
  return Math.round((full * occupancy(form, opponentRank, clubCount, rules)) / 1_000) * 1_000;
}

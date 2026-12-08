import type { players } from "../db/schema";
import { seasonSalary, type PricingRules } from "./pricing";

/**
 * Kiralık oyuncunun saf kuralları (GAME_DESIGN › Kiralık oyuncu; shared `trade.ts` › Kiralama).
 * Kulüp kredisiyle (`league/loans.ts`) ilgisi yok. Veritabanı işleri `league/player-loans.ts`'te.
 */

type PlayerRow = typeof players.$inferSelect;

/** `settings` › `loanPlayer.*`. */
export interface LoanRules {
  maxAge: number;
  maxIn: number;
  maxOut: number;
}

/** Oyuncu şu an başka bir kulüpte kiralık mı oynuyor. */
export const isOnLoan = (p: Pick<PlayerRow, "loanFromClubId">): boolean =>
  p.loanFromClubId !== null;

/**
 * Kiralayanın ödeyeceği sezonluk maaş: sözleşmeli oyuncuda kendi maaşı, sözleşmesiz PAF oyuncusunda
 * (maaşı 0) güncel MY ve yaşına göre formül maaşı.
 */
export function loanSalary(
  p: Pick<PlayerRow, "salary" | "contractUntilSeason" | "currentAbility" | "age">,
  rules: PricingRules,
): number {
  return p.contractUntilSeason === null && p.salary === 0
    ? seasonSalary(p.currentAbility, p.age, rules)
    : p.salary;
}

export type LoanBlock = "player_on_loan" | "loan_too_old" | "loan_contract_ending";

/**
 * Oyuncu `season` sonuna kadar kiralanabilir mi; değilse nedeni. Sözleşmesiz PAF oyuncusu
 * kiralanabilir; sözleşmesi o sezon (ya da önce) biten kiralanamaz.
 */
export function loanBlock(
  p: Pick<PlayerRow, "loanFromClubId" | "age" | "contractUntilSeason">,
  ctx: { maxAge: number; season: number },
): LoanBlock | null {
  if (isOnLoan(p)) return "player_on_loan";
  if (p.age > ctx.maxAge) return "loan_too_old";
  if (p.contractUntilSeason !== null && p.contractUntilSeason <= ctx.season) {
    return "loan_contract_ending";
  }
  return null;
}

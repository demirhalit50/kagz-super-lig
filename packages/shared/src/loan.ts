import { z } from "zod";
import { MoneySchema } from "./auction";
import { IdSchema, IsoDateTimeSchema } from "./common";

/**
 * Kredi (GAME_DESIGN › Stadyum ve ekonomi › Kredi; kullanıcı isteği, 2026-12-07).
 *
 * - Yalnızca menajerli kulüp, aynı anda tek kredi. Tutar `terms.step` adımlarla
 *   `terms.step`–`terms.maxAmount`; para hemen bütçeye girer.
 * - Geri ödenecek tutar `loanTotalDue(principal, interestRate)` (faiz çekerken sabitlenir).
 * - Vade `termMatches` maç (lig ve kupa; dostluk sayılmaz). Plan çekerken seçilir:
 *   `installments` her maçtan sonra `installment` keser (yetmezse kalanı `overdue` olur),
 *   `lumpSum` vade dolunca borcun tamamını çeker.
 * - Vade dolduğunda borç kalırsa `penaltyPoints` lig puanı silinir, transfer yasağı başlar ve
 *   `graceMatches` maç ek süre verilir (`dueAfterMatches` artar); borç bitene kadar tekrarlar.
 * - Transfer yasağı (`transferBan`): gecikmiş taksit varken ya da vadesi geçmiş borç varken.
 *   Açık artırmada teklif ve takas (gönderme, kabul) `transfer_ban` (409) ile reddedilir.
 *
 * Ayrıntı yalnızca kulübün sahibine açıktır (403); puan cezası puan tablosunda herkese görünür
 * (`StandingRow.deduction`).
 */

export const LOAN_PLANS = ["installments", "lumpSum"] as const;
export const LoanPlanSchema = z.enum(LOAN_PLANS);
export type LoanPlan = z.infer<typeof LoanPlanSchema>;

export const LOAN_PLAN_LABELS: Record<LoanPlan, string> = {
  installments: "Taksitli (her maçtan sonra)",
  lumpSum: "Vade sonunda tek seferde",
};

/** Kredi koşulları (`settings` › `loan.*`). */
export const LoanTermsSchema = z
  .object({
    maxAmount: MoneySchema,
    step: MoneySchema,
    /** Faiz oranı (0,1 = %10). */
    interestRate: z.number().min(0).max(1),
    termMatches: z.number().int().min(1),
    graceMatches: z.number().int().min(1),
    penaltyPoints: z.number().int().min(1),
  })
  .strict();
export type LoanTerms = z.infer<typeof LoanTermsSchema>;

export const LoanSchema = z
  .object({
    id: IdSchema,
    plan: LoanPlanSchema,
    /** Çekilen tutar. */
    principal: MoneySchema,
    /** Faiziyle geri ödenecek toplam. */
    totalDue: MoneySchema,
    /** Kalan borç. */
    remaining: MoneySchema,
    /** Taksitli planda ödenememiş taksitler (vade sonunda planında hep 0). */
    overdue: MoneySchema,
    /** Taksitli planda maç başına taksit; vade sonunda planında 0. */
    installment: MoneySchema,
    /** Kredi çekildikten sonra sayılan maç. */
    matchesPlayed: z.number().int().min(0),
    /** Borcun tamamının ödenmesi gereken maç (ek sürelerle artar). */
    dueAfterMatches: z.number().int().min(1),
    /** Kaç kez puan cezası verildi. */
    penalties: z.number().int().min(0),
    transferBan: z.boolean(),
    takenAt: IsoDateTimeSchema,
  })
  .strict();
export type Loan = z.infer<typeof LoanSchema>;

export const LoanStateSchema = z
  .object({
    /** Süren kredi; yoksa null. */
    loan: LoanSchema.nullable(),
    terms: LoanTermsSchema,
    /** Kulübün kullanılabilir bütçesi (bütçe − açık artırma blokesi). */
    available: MoneySchema,
  })
  .strict();
export type LoanState = z.infer<typeof LoanStateSchema>;

export const TakeLoanBodySchema = z
  .object({ amount: z.number().int().positive(), plan: LoanPlanSchema })
  .strict();
export type TakeLoanBody = z.infer<typeof TakeLoanBodySchema>;

export const RepayLoanBodySchema = z.object({ amount: z.number().int().positive() }).strict();
export type RepayLoanBody = z.infer<typeof RepayLoanBodySchema>;

/**
 * Hatalar (409): `loan_active` (süren kredi var), `invalid_amount` (adım ya da sınır dışı;
 * ödemede kalan borçtan fazla), `no_loan` (ödenecek kredi yok), `insufficient_funds`
 * (kullanılabilir bütçe ödemeye yetmiyor).
 */
export const LOAN_ERROR_CODES = [
  "loan_active",
  "invalid_amount",
  "no_loan",
  "insufficient_funds",
] as const;
export type LoanErrorCode = (typeof LOAN_ERROR_CODES)[number];

export const LOAN_ERROR_MESSAGES: Record<LoanErrorCode, string> = {
  loan_active: "Süren bir kredin var; yenisi için önce onu bitir.",
  invalid_amount: "Tutar geçersiz.",
  no_loan: "Ödenecek kredin yok.",
  insufficient_funds: "Kullanılabilir bütçe yetmiyor.",
};

/** Faiziyle geri ödenecek toplam (tam euro). */
export const loanTotalDue = (principal: number, interestRate: number): number =>
  Math.round(principal * (1 + interestRate));

/** Taksitli planda maç başına taksit (son taksit kalan kadar). */
export const loanInstallment = (totalDue: number, termMatches: number): number =>
  Math.ceil(totalDue / termMatches);

/** Tutar koşullara uyuyor mu (adım ve sınırlar). */
export const validLoanAmount = (amount: number, terms: Pick<LoanTerms, "maxAmount" | "step">) =>
  Number.isInteger(amount) &&
  amount >= terms.step &&
  amount <= terms.maxAmount &&
  amount % terms.step === 0;

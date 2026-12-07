import {
  LOAN_ERROR_MESSAGES,
  LOAN_PLAN_LABELS,
  loanInstallment,
  loanTotalDue,
  validLoanAmount,
  type Loan,
  type LoanErrorCode,
  type LoanState,
  type LoanTerms,
  type RepayLoanBody,
  type TakeLoanBody,
} from "@kagz/shared";
import { financeOf } from "./auction";
import { clubs, mockUser } from "./data";
import { addTransaction } from "./economy";

/**
 * Mock kredi (gerçekte sunucu; GAME_DESIGN › Stadyum ve ekonomi › Kredi). Koşullar `loan.*`
 * varsayılanları. Mock sadeleştirmesi: mock'ta maç oynanmadığı için taksit kesilmez ve vade
 * dolmaz; tablodaki ceza işaretini göstermek için bir bot kulübün 3 puanı silinmiş sayılır.
 */
export const MOCK_LOAN_TERMS: LoanTerms = {
  maxAmount: 5_000_000,
  step: 500_000,
  interestRate: 0.1,
  termMatches: 10,
  graceMatches: 5,
  penaltyPoints: 3,
};

const active = new Map<string, Loan>();
let serial = 0;

type Result = { ok: true; state: LoanState } | { ok: false; code: LoanErrorCode; message: string };
const fail = (code: LoanErrorCode): Result => ({
  ok: false,
  code,
  message: LOAN_ERROR_MESSAGES[code],
});

export function loanState(clubId: string, now = Date.now()): LoanState {
  return {
    loan: active.get(clubId) ?? null,
    terms: MOCK_LOAN_TERMS,
    available: financeOf(clubId, now).available,
  };
}

export function takeLoan(clubId: string, body: TakeLoanBody, now = Date.now()): Result {
  if (active.has(clubId)) return fail("loan_active");
  if (!validLoanAmount(body.amount, MOCK_LOAN_TERMS)) return fail("invalid_amount");
  const totalDue = loanTotalDue(body.amount, MOCK_LOAN_TERMS.interestRate);
  const at = new Date(now).toISOString();
  active.set(clubId, {
    id: `00000000-0000-4000-8000-${String(++serial).padStart(12, "0")}`,
    plan: body.plan,
    principal: body.amount,
    totalDue,
    remaining: totalDue,
    overdue: 0,
    installment:
      body.plan === "installments" ? loanInstallment(totalDue, MOCK_LOAN_TERMS.termMatches) : 0,
    matchesPlayed: 0,
    dueAfterMatches: MOCK_LOAN_TERMS.termMatches,
    penalties: 0,
    transferBan: false,
    takenAt: at,
  });
  addTransaction(clubId, {
    id: `${clubId}-loan-${serial}`,
    at,
    kind: "loan",
    amount: body.amount,
    description: `Kredi çekildi: ${LOAN_PLAN_LABELS[body.plan].toLocaleLowerCase("tr")}`,
  });
  return { ok: true, state: loanState(clubId, now) };
}

export function repayLoan(clubId: string, body: RepayLoanBody, now = Date.now()): Result {
  const loan = active.get(clubId);
  if (!loan) return fail("no_loan");
  if (body.amount > loan.remaining) return fail("invalid_amount");
  if (body.amount > financeOf(clubId, now).available) return fail("insufficient_funds");
  const remaining = loan.remaining - body.amount;
  addTransaction(clubId, {
    id: `${clubId}-loan-repay-${++serial}`,
    at: new Date(now).toISOString(),
    kind: "loanRepayment",
    amount: -body.amount,
    description: remaining === 0 ? "Kredi kapatıldı" : "Kredi erken ödemesi",
  });
  if (remaining === 0) active.delete(clubId);
  else {
    const overdue = Math.max(0, loan.overdue - body.amount);
    active.set(clubId, {
      ...loan,
      remaining,
      overdue,
      transferBan: overdue > 0 || loan.penalties > 0,
    });
  }
  return { ok: true, state: loanState(clubId, now) };
}

/** Kulüp kredi borcu yüzünden transfer yasaklı mı. */
export const mockTransferBanned = (clubId: string) => active.get(clubId)?.transferBan ?? false;

/** Puan cezaları (kulüp → silinen puan): örnek olarak bir bot kulüp. */
export function mockDeductions(): Map<string, number> {
  const bot = clubs.find((c) => c.isBot && c.id !== mockUser.clubId);
  return new Map(bot ? [[bot.id, MOCK_LOAN_TERMS.penaltyPoints]] : []);
}

/** Testler için: kulübün kredisini doğrudan yazar (ör. gecikmiş taksit, ceza). */
export function setMockLoan(clubId: string, loan: Loan | null) {
  if (loan) active.set(clubId, loan);
  else active.delete(clubId);
}

export function resetLoans() {
  active.clear();
  serial = 0;
}

import {
  ApiRequestError,
  LOAN_ERROR_MESSAGES,
  LOAN_PLAN_LABELS,
  LOAN_PLANS,
  loanInstallment,
  loanTotalDue,
  type Loan,
  type LoanPlan,
  type LoanState,
  type LoanTerms,
} from "@kagz/shared";
import { Minus, Plus } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Fact } from "@/features/squad/PlayerSheet";
import { useClubLoan, useLoanActions } from "@/hooks/queries";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

function errorText(err: unknown): string {
  if (err instanceof ApiRequestError && err.code in LOAN_ERROR_MESSAGES) {
    return LOAN_ERROR_MESSAGES[err.code as keyof typeof LOAN_ERROR_MESSAGES];
  }
  return "Olmadı. Tekrar dene.";
}

const percent = (rate: number) => `%${Math.round(rate * 100)}`;

/** Plan seçeneğinin altındaki açıklama. */
export function planText(plan: LoanPlan, amount: number, terms: LoanTerms): string {
  const total = loanTotalDue(amount, terms.interestRate);
  return plan === "installments"
    ? `Her maçtan sonra ${formatMoney(loanInstallment(total, terms.termMatches))} kesilir (${terms.termMatches} taksit).`
    : `${terms.termMatches}. maçtan sonra ${formatMoney(total)} tek seferde çekilir.`;
}

/** Erken ödeme seçenekleri: gecikme, bir taksit, bütçe kadar, tamamı (aynı tutar bir kez). */
export function repayOptions(loan: Loan, available: number): { label: string; amount: number }[] {
  const options = [
    { label: "Gecikmeyi öde", amount: loan.overdue },
    {
      label: "Bir taksit öde",
      amount: loan.plan === "installments" ? Math.min(loan.installment, loan.remaining) : 0,
    },
    { label: "Bütçen kadar öde", amount: available < loan.remaining ? available : 0 },
    { label: "Tamamını öde", amount: loan.remaining },
  ];
  const seen = new Set<number>();
  return options.filter((o) => {
    if (o.amount <= 0 || seen.has(o.amount)) return false;
    seen.add(o.amount);
    return true;
  });
}

/**
 * Kredi (GAME_DESIGN › Stadyum ve ekonomi › Kredi): kredi yokken tutar ve plan seçilip çekilir;
 * süren kredide kalan borç, vade, gecikme ve transfer yasağı görünür, erken ödeme yapılır.
 */
export function LoanCard({ clubId }: { clubId: string }) {
  const q = useClubLoan(clubId);
  if (!q.data) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Kredi</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {q.data.loan ? (
          <ActiveLoan clubId={clubId} state={q.data} loan={q.data.loan} />
        ) : (
          <LoanOffer clubId={clubId} terms={q.data.terms} />
        )}
      </CardContent>
    </Card>
  );
}

function LoanOffer({ clubId, terms }: { clubId: string; terms: LoanTerms }) {
  const { take } = useLoanActions(clubId);
  const [amount, setAmount] = useState(terms.step);
  const [plan, setPlan] = useState<LoanPlan | null>(null);
  const total = loanTotalDue(amount, terms.interestRate);
  const step = (dir: 1 | -1) =>
    setAmount((a) => Math.min(terms.maxAmount, Math.max(terms.step, a + dir * terms.step)));

  return (
    <>
      <p className="text-muted">
        Ligden en çok {formatMoney(terms.maxAmount)} çekebilirsin; para hemen bütçene girer. Faiz{" "}
        {percent(terms.interestRate)}, vade {terms.termMatches} maç (lig, kupa ve play-off; dostluk
        sayılmaz). Vadesinde borç kalırsa {terms.penaltyPoints} lig puanın silinir, transfer yasağı
        başlar ve {terms.graceMatches} maç ek süre verilir.
      </p>
      <div className="flex items-center justify-between gap-2">
        <Button
          variant="outline"
          size="icon"
          aria-label="Tutarı azalt"
          disabled={amount <= terms.step}
          onClick={() => step(-1)}
        >
          <Minus aria-hidden="true" />
        </Button>
        <div className="flex flex-col items-center" aria-live="polite">
          <span className="font-display text-2xl font-bold tabular-nums">
            {formatMoney(amount)}
          </span>
          <span className="text-xs text-muted">Geri ödeyeceğin: {formatMoney(total)}</span>
        </div>
        <Button
          variant="outline"
          size="icon"
          aria-label="Tutarı artır"
          disabled={amount >= terms.maxAmount}
          onClick={() => step(1)}
        >
          <Plus aria-hidden="true" />
        </Button>
      </div>
      <ul className="flex flex-col gap-2" aria-label="Geri ödeme planı">
        {LOAN_PLANS.map((p) => {
          const active = plan === p;
          return (
            <li key={p}>
              <button
                type="button"
                aria-pressed={active}
                onClick={() => setPlan(active ? null : p)}
                className={cn(
                  "flex min-h-11 w-full flex-col gap-1 rounded-lg border p-3 text-left transition-colors",
                  active ? "border-home bg-home/10" : "border-border hover:bg-surface-2",
                )}
              >
                <span className="font-semibold">{LOAN_PLAN_LABELS[p]}</span>
                <span className="text-xs text-muted">{planText(p, amount, terms)}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted">Plan sonradan değişmez; erken ödemede faiz indirimi yok.</p>
      <Button
        className="min-h-11"
        disabled={!plan || take.isPending}
        onClick={() => plan && take.mutate({ amount, plan })}
      >
        {plan ? `${formatMoney(amount)} kredi çek` : "Önce bir plan seç"}
      </Button>
      {take.error && (
        <p role="alert" className="text-danger">
          {errorText(take.error)}
        </p>
      )}
    </>
  );
}

function ActiveLoan({ clubId, state, loan }: { clubId: string; state: LoanState; loan: Loan }) {
  const { repay } = useLoanActions(clubId);
  const paid = loan.totalDue - loan.remaining;
  const pct = Math.round((paid / loan.totalDue) * 100);
  const left = Math.max(0, loan.dueAfterMatches - loan.matchesPlayed);

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="home">{LOAN_PLAN_LABELS[loan.plan]}</Badge>
        {loan.transferBan && <Badge variant="danger">Transfer yasağı</Badge>}
      </div>
      <div className="flex flex-col gap-1">
        <div className="flex items-baseline justify-between gap-2 text-xs">
          <span className="text-muted">Ödenen</span>
          <span className="tabular-nums">
            {formatMoney(paid)} / {formatMoney(loan.totalDue)} · %{pct}
          </span>
        </div>
        <div
          role="meter"
          aria-label="Ödenen borç"
          aria-valuemin={0}
          aria-valuemax={loan.totalDue}
          aria-valuenow={paid}
          aria-valuetext={`%${pct}`}
          className="h-2 overflow-hidden rounded-full bg-surface-2"
        >
          <div className="h-full rounded-full bg-home" style={{ width: `${pct}%` }} />
        </div>
      </div>
      <dl className="grid grid-cols-3 gap-2 text-center">
        <Fact label="Kalan borç" value={formatMoney(loan.remaining)} strong />
        <Fact label="Maç" value={`${loan.matchesPlayed}/${loan.dueAfterMatches}`} />
        {loan.plan === "installments" ? (
          <Fact label="Taksit" value={formatMoney(loan.installment)} />
        ) : (
          <Fact label="Vadeye" value={`${left} maç`} />
        )}
      </dl>
      {loan.overdue > 0 && (
        <p className="text-warning">
          Gecikmiş taksit: {formatMoney(loan.overdue)}. Sonraki maçta önce bu kesilir.
        </p>
      )}
      {loan.penalties > 0 && (
        <p className="text-danger">
          Vade geçti: {loan.penalties} kez puan cezası aldın. Borç bitmezse {left} maç sonra yeniden{" "}
          {state.terms.penaltyPoints} puan silinir.
        </p>
      )}
      {loan.transferBan && (
        <p className="rounded-md bg-danger/10 p-2 text-danger">
          Transfer yasağın var: açık artırmada teklif veremez, takas yapamazsın. Oyuncu satmak
          serbest. Borcu ödeyince kalkar.
        </p>
      )}
      <section aria-label="Erken ödeme" className="flex flex-col gap-2">
        <p className="text-xs text-muted">
          Erken ödeme (faiz indirimi yok). Kullanılabilir bütçe: {formatMoney(state.available)}
        </p>
        {repayOptions(loan, state.available).map((o) => (
          <Button
            key={o.label}
            variant="outline"
            className="min-h-11 justify-between"
            disabled={o.amount > state.available || repay.isPending}
            onClick={() => repay.mutate(o.amount)}
          >
            <span>{o.label}</span>
            <span className="tabular-nums">{formatMoney(o.amount)}</span>
          </Button>
        ))}
        {repay.error && (
          <p role="alert" className="text-danger">
            {errorText(repay.error)}
          </p>
        )}
      </section>
    </>
  );
}

import type { FinanceTransaction } from "@kagz/shared";

export interface BudgetPoint {
  /** Gün (İstanbul saatiyle, `YYYY-MM-DD`). */
  day: string;
  /** Günün son hareketinin zamanı (ms). */
  at: number;
  /** Gün sonundaki bütçe. */
  balance: number;
  /** Gün içindeki net değişim. */
  change: number;
}

const dayKey = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "Europe/Istanbul",
});

/**
 * Gün gün bütçe: hareketler (yeniden eskiye gelir) eskiden yeniye toplanır, son nokta bugünkü
 * bütçeye eşit olur. Başlangıç bütçesi, bugünkü bütçeden bütün hareketlerin çıkarılmasıyla bulunur
 * (açılış hareketi varsa 0'dan başlar).
 */
export function budgetSeries(
  budget: number,
  transactions: readonly Pick<FinanceTransaction, "at" | "amount">[],
): BudgetPoint[] {
  const oldestFirst = [...transactions].sort(
    (a, b) => new Date(a.at).getTime() - new Date(b.at).getTime(),
  );
  let balance = budget - oldestFirst.reduce((s, t) => s + t.amount, 0);
  const out: BudgetPoint[] = [];
  for (const t of oldestFirst) {
    const at = new Date(t.at).getTime();
    const day = dayKey.format(at);
    balance += t.amount;
    const last = out.at(-1);
    if (last?.day === day) {
      last.at = at;
      last.balance = balance;
      last.change += t.amount;
    } else {
      out.push({ day, at, balance, change: t.amount });
    }
  }
  return out;
}

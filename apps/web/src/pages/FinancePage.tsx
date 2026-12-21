import { isExpiring } from "@/features/finance/ContractPanel";
import { Badge } from "@/components/ui/badge";
import { AnimatedNumber } from "@/components/ui/animated-number";
import {
  FINANCE_KIND_LABELS,
  POSITION_LABELS,
  type ClubFinanceDetail,
  type FinanceKind,
} from "@kagz/shared";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BudgetChart } from "@/features/finance/BudgetChart";
import { LoanCard } from "@/features/finance/LoanCard";
import { budgetSeries } from "@/features/finance/budget-series";
import { SponsorCard } from "@/features/finance/SponsorCard";
import { WageMeter } from "@/features/finance/WageMeter";
import { Fact } from "@/features/squad/PlayerSheet";
import { useClubFinance, useClubs, useFinances, useMe } from "@/hooks/queries";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList, PageTitle, NoClubPlaceholder } from "./common";
import { SegmentedTabs, useTabParam } from "@/components/ui/tabs";

const dayFormat = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "short",
  timeZone: "Europe/Istanbul",
});
const signed = (v: number) => (v > 0 ? `+${formatMoney(v)}` : formatMoney(v));
const TX_PAGE = 15;

/**
 * Bütçe ve finans (GAME_DESIGN > Ekonomi). Kendi kulübünde gelir-gider, maaşlar ve bütçe
 * hareketleri; altta tüm kulüplerin herkese açık bütçe ve maaş / tavan durumu (Halit kararı).
 */
export function FinancePage() {
  const me = useMe();
  const clubId = me.data?.user?.clubId ?? undefined;
  const detail = useClubFinance(clubId);

  return (
    <div className="flex flex-col gap-4">
      <PageTitle>Finans</PageTitle>
      {!clubId ? (
        <NoClubPlaceholder />
      ) : detail.isLoading ? (
        <LoadingList rows={4} />
      ) : detail.error || !detail.data ? (
        <ErrorBox error={detail.error} />
      ) : (
        <OwnFinance d={detail.data} />
      )}
      {/* Kulübü olan için lig tablosu kendi sekmesindedir; kulübü olmayan yalnızca onu görür. */}
      {(!clubId || detail.error) && <LeagueFinances ownClubId={clubId} />}
    </div>
  );
}

/** Sayfanın bölümleri (adreste `?bolum=`): uzun sayfa tek seferde açılmasın diye. */
const FINANCE_SECTIONS = ["ozet", "hareketler", "maaslar", "lig"] as const;

function OwnFinance({ d }: { d: ClubFinanceDetail }) {
  const incomeTotal = d.income.reduce((s, i) => s + i.amount, 0);
  const expenseTotal = d.expenses.reduce((s, e) => s + e.amount, 0);
  const [txShown, setTxShown] = useState(TX_PAGE);
  const [section, setSection] = useTabParam("bolum", FINANCE_SECTIONS);
  const budgetPoints = useMemo(
    () => budgetSeries(d.summary.budget, d.transactions),
    [d.summary.budget, d.transactions],
  );

  return (
    <>
      <dl className="grid grid-cols-3 gap-2 text-center">
        <Fact
          label="Bütçe"
          value={
            <span className={cn(d.summary.budget < 0 && "text-danger")}>
              <AnimatedNumber value={d.summary.budget} format={formatMoney} />
            </span>
          }
          strong
        />
        <Fact label="Bloke" value={<AnimatedNumber value={d.blocked} format={formatMoney} />} />
        <Fact
          label="Kullanılabilir"
          value={<AnimatedNumber value={d.available} format={formatMoney} />}
        />
      </dl>
      {d.summary.budget < 0 && (
        <p role="status" className="-mt-2 text-xs text-danger">
          Bütçen eksi: maaşlar ve giderler bütçeni aştı. Gelen para (oyuncu satışı, gelirler) önce
          bu eksiyi kapatır; eksi kapanmadan harcama yapamazsın.
        </p>
      )}
      {d.blocked > 0 && (
        <p className="-mt-2 text-xs text-muted">
          Bloke: açık artırmada önde olduğun tekliflerin toplamı. Teklifin geçilirse hemen geri
          gelir.{" "}
          <Link to="/auction" className="text-home underline">
            Açık artırma
          </Link>
        </p>
      )}
      <WageMeter total={d.summary.wageTotal} cap={d.summary.wageCap} />
      <SegmentedTabs
        label="Finans bölümleri"
        tabs={[
          { key: "ozet", label: "Özet" },
          { key: "hareketler", label: "Hareketler" },
          { key: "maaslar", label: "Maaşlar" },
          { key: "lig", label: "Lig" },
        ]}
        value={section}
        onChange={setSection}
      />

      {section === "ozet" && (
        <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
          <SponsorCard clubId={d.summary.clubId} />
          <LoanCard clubId={d.summary.clubId} />

          {budgetPoints.length > 1 && (
            <Card>
              <CardHeader>
                <CardTitle>Bütçe seyri</CardTitle>
              </CardHeader>
              <CardContent>
                <BudgetChart points={budgetPoints} />
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>{d.season}. sezon gelir ve gider</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <Breakdown title="Gelir" rows={d.income} total={incomeTotal} />
              <Breakdown title="Gider" rows={d.expenses} total={expenseTotal} />
              <p className="flex justify-between border-t border-border pt-2 text-sm font-semibold sm:col-span-2">
                <span>Net</span>
                <span className="tabular-nums">{signed(incomeTotal - expenseTotal)}</span>
              </p>
            </CardContent>
          </Card>
        </div>
      )}

      {section === "hareketler" && (
        <Card>
          <CardHeader>
            <CardTitle>Bütçe hareketleri</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col text-sm" aria-label="Bütçe hareketleri">
              {d.transactions.slice(0, txShown).map((t) => (
                <li
                  key={t.id}
                  className="flex items-baseline gap-3 border-b border-border/50 py-2 last:border-0"
                >
                  <span className="w-14 shrink-0 text-xs text-muted tabular-nums">
                    {dayFormat.format(new Date(t.at))}
                  </span>
                  <span className="min-w-0 flex-1">{t.description}</span>
                  <span
                    className={cn(
                      "shrink-0 font-semibold tabular-nums",
                      t.amount < 0 && "text-muted",
                    )}
                  >
                    {signed(t.amount)}
                  </span>
                </li>
              ))}
            </ul>
            {d.transactions.length > txShown && (
              <Button
                variant="outline"
                className="mt-2 w-full"
                onClick={() => setTxShown((n) => n + TX_PAGE)}
              >
                Daha fazla göster
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {section === "maaslar" && (
        <Card>
          <CardHeader>
            <CardTitle>Oyuncu maaşları</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col text-sm" aria-label="Oyuncu maaşları">
              {d.wages.map((w) => (
                <li
                  key={w.playerId}
                  className="flex items-center gap-3 border-b border-border/50 py-1 last:border-0"
                >
                  <Link
                    to={`/players/${w.playerId}`}
                    className="flex min-h-11 min-w-0 flex-1 flex-col justify-center"
                  >
                    <span className="truncate font-medium">{w.name}</span>
                    <span className="text-xs text-muted">
                      {POSITION_LABELS[w.position]} · {w.contractSeasonsLeft} sezon sözleşme
                    </span>
                    {(isExpiring(w) || w.listed) && (
                      <span className="flex gap-1 pt-0.5">
                        {isExpiring(w) && <Badge variant="danger">Sözleşme bitiyor</Badge>}
                        {w.listed && <Badge variant="outline">Havuzda</Badge>}
                      </span>
                    )}
                    {w.onLoan && (
                      <Badge variant="outline" className="mt-0.5 self-start">
                        Kiralık
                      </Badge>
                    )}
                  </Link>
                  <span className="shrink-0 tabular-nums">{formatMoney(w.salary)}/sezon</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {section === "lig" && <LeagueFinances ownClubId={d.summary.clubId} />}
    </>
  );
}

function Breakdown({
  title,
  rows,
  total,
}: {
  title: string;
  rows: { kind: FinanceKind; amount: number }[];
  total: number;
}) {
  return (
    <section aria-label={title}>
      <h3 className="mb-1 text-xs font-semibold tracking-wide text-muted uppercase">{title}</h3>
      <dl className="text-sm">
        {rows.map((r) => (
          <div key={r.kind} className="flex justify-between border-b border-border/50 py-1.5">
            <dt className={cn(r.amount === 0 && "text-muted")}>{FINANCE_KIND_LABELS[r.kind]}</dt>
            <dd className={cn("tabular-nums", r.amount === 0 && "text-muted")}>
              {formatMoney(r.amount)}
            </dd>
          </div>
        ))}
        <div className="flex justify-between py-1.5 font-semibold">
          <dt>Toplam</dt>
          <dd className="tabular-nums">{formatMoney(total)}</dd>
        </div>
      </dl>
    </section>
  );
}

/** Tüm kulüplerin herkese açık bütçesi ve maaş / tavan durumu. */
function LeagueFinances({ ownClubId }: { ownClubId: string | undefined }) {
  const finances = useFinances();
  const clubs = useClubs();
  const name = (id: string) => clubs.data?.find((c) => c.id === id)?.name ?? id;
  const rows = [...(finances.data ?? [])].sort((a, b) => b.budget - a.budget);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Lig geneli</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <p className="text-xs text-muted">
          Herkes her kulübün bütçesini ve maaş durumunu görür; ayrıntılar yalnızca kulübün sahibine
          açıktır.
        </p>
        {finances.isLoading ? (
          <LoadingList rows={3} />
        ) : finances.error ? (
          <ErrorBox error={finances.error} />
        ) : (
          <ul className="flex flex-col gap-3" aria-label="Kulüplerin finansı">
            {rows.map((f) => (
              <li
                key={f.clubId}
                className={cn(
                  "flex flex-col gap-1 rounded-md p-2",
                  f.clubId === ownClubId && "bg-surface-2",
                )}
              >
                <span className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="truncate font-medium">{name(f.clubId)}</span>
                  <span className="shrink-0 font-semibold tabular-nums">
                    {formatMoney(f.budget)}
                  </span>
                </span>
                <WageMeter total={f.wageTotal} cap={f.wageCap} label="Maaş" />
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

import { POSITION_LABELS, type ActiveLoan, type Club, type Trade } from "@kagz/shared";
import { announceTrade } from "@/features/trade/signing";
import { useEffect, useMemo } from "react";
import { Link, useSearchParams } from "react-router";
import { ChevronRight } from "lucide-react";
import { TradeBuilder } from "@/features/trade/TradeBuilder";
import { TradeCard } from "@/features/trade/TradeCard";
import { fullName } from "@/features/squad/player-utils";
import { useClubTrades, useClubs, useMe } from "@/hooks/queries";
import { formatRemaining } from "@/lib/format";
import { HowItWorks } from "@/components/HowItWorks";
import { ErrorBox, LoadingList, NoClubPlaceholder, PageTitle } from "./common";

/** Geçmişte gösterilen en çok teklif. */
const HISTORY_LIMIT = 10;

/**
 * Takas ve doğrudan satış (GAME_DESIGN › Takas ve doğrudan satış). Gelen ve giden bekleyen
 * teklifler, yeni teklif ve geçmiş. Teklifi yalnızca iki kulübün menajeri görür. Oyuncu
 * sayfasından `?club=<kulüp>&player=<oyuncu>` ile gelinirse o oyuncu seçili açılır.
 */
export function TradePage() {
  const me = useMe();
  const clubId = me.data?.user?.clubId ?? undefined;
  const trades = useClubTrades(clubId);
  const clubs = useClubs();
  // Teklifi diğer menajer kabul ettiğinde de son imzayı bir kez göster.
  useEffect(() => {
    if (!clubId) return;
    const latest = trades.data?.trades.find(
      (t) =>
        t.proposerClubId === clubId &&
        t.status === "accepted" &&
        t.respondedAt &&
        Math.abs(Date.now() - Date.parse(t.respondedAt)) < 60_000,
    );
    if (latest) announceTrade(latest, clubId);
  }, [trades.data, clubId]);
  const [params] = useSearchParams();
  const clubById = useMemo(() => new Map((clubs.data ?? []).map((c) => [c.id, c])), [clubs.data]);

  if (me.isLoading) {
    return (
      <>
        <PageTitle>Takas</PageTitle>
        <LoadingList rows={3} />
      </>
    );
  }
  if (!clubId) {
    return (
      <>
        <PageTitle>Takas</PageTitle>
        <NoClubPlaceholder />
      </>
    );
  }
  if (trades.isLoading || clubs.isLoading) {
    return (
      <>
        <PageTitle>Takas</PageTitle>
        <LoadingList rows={3} />
      </>
    );
  }
  if (trades.error || !trades.data) {
    return (
      <>
        <PageTitle>Takas</PageTitle>
        <ErrorBox error={trades.error} />
      </>
    );
  }

  const { window, rules } = trades.data;
  const now = Date.now();
  const pending = trades.data.trades.filter((t) => t.status === "pending");
  const incoming = pending.filter((t) => t.receiverClubId === clubId);
  const outgoing = pending.filter((t) => t.proposerClubId === clubId);
  const history = trades.data.trades.filter((t) => t.status !== "pending").slice(0, HISTORY_LIMIT);
  const partners = (clubs.data ?? []).filter((c) => c.id !== clubId && !c.isBot && c.ownerName);
  const nameOf = (t: Trade) => {
    const other = t.proposerClubId === clubId ? t.receiverClubId : t.proposerClubId;
    return clubById.get(other)?.name ?? "Kulüp";
  };
  const list = (items: Trade[], label: string) => (
    <ul className="flex flex-col gap-2" aria-label={label}>
      {items.map((t) => (
        <TradeCard key={t.id} trade={t} clubId={clubId} partnerName={nameOf(t)} now={now} />
      ))}
    </ul>
  );

  return (
    <div className="flex flex-col gap-4">
      <PageTitle>Takas</PageTitle>
      <p className="-mt-2 text-sm text-muted">
        {window.open && window.endsAt ? (
          <>
            Transfer dönemi açık ·{" "}
            <span className="font-semibold text-foreground tabular-nums">
              {formatRemaining(Date.parse(window.endsAt) - now)} kaldı
            </span>
          </>
        ) : (
          "Takas yalnızca transfer dönemi açıkken yapılır; dönem kapanınca açık teklifler düşer."
        )}
      </p>
      <HowItWorks>
        <p>Oyuncu karşılığında oyuncu, para ya da ikisi verilebilir.</p>
        <p>
          Küçük taraf büyüğün en az %{Math.round((1 - rules.maxValueGap) * 100)}'i olmalı; oyuncular
          sözleşmesiyle geçer.
        </p>
      </HowItWorks>

      <section className="flex flex-col gap-2">
        <h2 className="font-display text-lg font-bold">Gelen teklifler</h2>
        {incoming.length ? (
          list(incoming, "Gelen teklifler")
        ) : (
          <p className="text-sm text-muted">Bekleyen gelen teklif yok.</p>
        )}
      </section>

      {outgoing.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="font-display text-lg font-bold">Giden teklifler</h2>
          {list(outgoing, "Giden teklifler")}
        </section>
      )}

      <ActiveLoans loans={trades.data.loans ?? []} clubId={clubId} clubs={clubById} />

      <section className="flex flex-col gap-2">
        <h2 className="font-display text-lg font-bold">Yeni teklif</h2>
        <TradeBuilder
          clubId={clubId}
          partners={partners}
          windowOpen={window.open}
          initialPartnerId={params.get("club") ?? undefined}
          initialRequestedId={params.get("player") ?? undefined}
        />
      </section>

      {history.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="font-display text-lg font-bold">Geçmiş</h2>
          {list(history, "Geçmiş teklifler")}
        </section>
      )}

      <Link
        to="/auction"
        className="flex min-h-11 items-center justify-end gap-1 text-sm text-home"
      >
        Açık artırma
        <ChevronRight className="size-4" aria-hidden />
      </Link>
    </div>
  );
}

/** Süren kiralamalar (GAME_DESIGN › Kiralık oyuncu): kiraladıkların ve kiraya verdiklerin. */
function ActiveLoans({
  loans,
  clubId,
  clubs,
}: {
  loans: ActiveLoan[];
  clubId: string;
  clubs: Map<string, Club>;
}) {
  if (loans.length === 0) return null;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-display text-lg font-bold">Süren kiralamalar</h2>
      <ul className="flex flex-col gap-1" aria-label="Süren kiralamalar">
        {loans.map((l) => {
          const borrowed = l.borrowerClubId === clubId;
          const other = clubs.get(borrowed ? l.ownerClubId : l.borrowerClubId);
          return (
            <li key={l.player.id}>
              <Link
                to={`/players/${l.player.id}`}
                className="flex min-h-11 items-center gap-2 rounded-md border border-border bg-surface px-3 py-1 text-sm"
              >
                <span className="w-9 shrink-0 text-xs text-muted">
                  {POSITION_LABELS[l.player.position]}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{fullName(l.player)}</span>
                  <span className="block text-xs text-muted">
                    {borrowed
                      ? `${other?.shortName ?? "?"} kulübünden kiraladın`
                      : `${other?.shortName ?? "?"} kulübüne kiraya verdin`}{" "}
                    · {l.untilSeason}. sezon sonunda döner
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

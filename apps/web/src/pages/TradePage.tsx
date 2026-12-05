import type { Trade } from "@kagz/shared";
import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { TradeBuilder } from "@/features/trade/TradeBuilder";
import { TradeCard } from "@/features/trade/TradeCard";
import { useClubTrades, useClubs, useMe } from "@/hooks/queries";
import { formatRemaining } from "@/lib/format";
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
      <p className="-mt-2 text-xs text-muted">
        Oyuncu karşılığında oyuncu, para ya da ikisi. Küçük taraf büyüğün en az %
        {Math.round((1 - rules.maxValueGap) * 100)}'i olmalı; oyuncular sözleşmesiyle geçer.
      </p>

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

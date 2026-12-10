import { POSITION_LABELS, TRANSFER_KIND_LABELS, type Club, type Transfer } from "@kagz/shared";
import { ArrowRight } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ClubBadge } from "@/components/ClubBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useTransfers } from "@/hooks/queries";
import { formatKickoff, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList } from "@/pages/common";

/** Aynı anlaşmanın (takasın) satırları tek kartta toplanır; sıra korunur. */
export function groupDeals(transfers: readonly Transfer[]): Transfer[][] {
  const deals: Transfer[][] = [];
  const index = new Map<string, number>();
  for (const t of transfers) {
    const at = index.get(t.dealId);
    if (at === undefined) {
      index.set(t.dealId, deals.length);
      deals.push([t]);
    } else {
      deals[at]!.push(t);
    }
  }
  return deals;
}

/** Oyuncunun bedeli: ayrılamıyorsa (takas, çok oyunculu anlaşma) boş. */
export function feeLabel(t: Pick<Transfer, "kind" | "fee">): string | null {
  if (t.fee === null) return null;
  if (t.fee > 0) return formatMoney(t.fee);
  return t.kind === "loan" ? "Bedelsiz kiralık" : "Bedelsiz";
}

/**
 * Son transferler (GAME_DESIGN › Son transferler ve oyuncu değer sıralaması): bir kulübe geçen her
 * oyuncu, en yenisi üstte: açık artırma, takas, doğrudan satış, kiralık. Kulübe göre süzülür.
 */
export function RecentTransfers({
  clubs,
  ownClubId,
}: {
  clubs: Map<string, Club>;
  ownClubId: string | null;
}) {
  const [clubId, setClubId] = useState("");
  const transfers = useTransfers(clubId ? { clubId } : {});
  const list = useMemo(
    () => transfers.data?.pages.flatMap((p) => p.transfers) ?? [],
    [transfers.data],
  );
  const deals = useMemo(() => groupDeals(list), [list]);
  const total = transfers.data?.pages.at(-1)?.total ?? 0;
  const clubOptions = [...clubs.values()].sort((a, b) => a.name.localeCompare(b.name, "tr"));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Son transferler</CardTitle>
        <p className="text-xs text-muted">
          Bir kulübe geçen oyuncular, en yenisi üstte: açık artırma, takas, doğrudan satış ve
          kiralık. Lige satış ve serbest bırakma burada görünmez.
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-xs text-muted">
          Kulüp
          <select
            value={clubId}
            onChange={(e) => setClubId(e.target.value)}
            className="min-h-11 rounded-md border border-border bg-surface px-2 text-sm"
          >
            <option value="">Hepsi</option>
            {clubOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>

        {transfers.isLoading ? (
          <LoadingList rows={4} />
        ) : transfers.error && list.length === 0 ? (
          <ErrorBox error={transfers.error} />
        ) : list.length === 0 ? (
          <p className="text-sm text-muted">
            {clubId ? "Bu kulübün transferi yok." : "Henüz transfer yok."}
          </p>
        ) : (
          <>
            <ol className="flex flex-col gap-2" aria-label="Son transferler">
              {deals.map((deal) => (
                <DealCard key={deal[0]!.dealId} deal={deal} clubs={clubs} ownClubId={ownClubId} />
              ))}
            </ol>
            <p className="text-xs text-muted">
              {total} transferden {list.length} tanesi gösteriliyor.
            </p>
            {transfers.hasNextPage && (
              <Button
                variant="outline"
                className="h-11"
                disabled={transfers.isFetchingNextPage}
                onClick={() => void transfers.fetchNextPage()}
              >
                {transfers.isFetchingNextPage ? "Yükleniyor…" : "Daha eski transferler"}
              </Button>
            )}
            {transfers.isFetchNextPageError && <ErrorBox error={transfers.error} />}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function DealCard({
  deal,
  clubs,
  ownClubId,
}: {
  deal: Transfer[];
  clubs: Map<string, Club>;
  ownClubId: string | null;
}) {
  const head = deal[0]!;
  const own =
    ownClubId !== null && deal.some((t) => t.toClubId === ownClubId || t.fromClubId === ownClubId);
  const money = deal.find((t) => t.dealMoney)?.dealMoney ?? null;
  const payer = money
    ? (clubs.get(money.payerClubId)?.name ??
      deal.find((t) => t.toClubId === money.payerClubId)?.toClubName ??
      deal.find((t) => t.fromClubId === money.payerClubId)?.fromClubName ??
      "Kulüp")
    : null;
  return (
    <li
      className={cn(
        "flex flex-col gap-2 rounded-lg border border-border/60 p-2",
        own && "border-home/60 bg-surface-2",
      )}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
        <Badge variant={head.kind === "auction" ? "default" : "home"}>
          {TRANSFER_KIND_LABELS[head.kind]}
        </Badge>
        <time dateTime={head.at}>{formatKickoff(head.at)}</time>
        {money && (
          <span className="ml-auto text-foreground">
            Üstüne <strong className="tabular-nums">{formatMoney(money.amount)}</strong>, {payer}{" "}
            öder
          </span>
        )}
      </div>
      {deal.map((t) => (
        <TransferRow key={t.id} transfer={t} clubs={clubs} />
      ))}
    </li>
  );
}

function TransferRow({ transfer: t, clubs }: { transfer: Transfer; clubs: Map<string, Club> }) {
  const fee = feeLabel(t);
  const from =
    t.source === "league"
      ? "Lig havuzu"
      : t.source === "free" || t.fromClubId === null
        ? "Serbest"
        : (t.fromClubName ?? "Kulüp");
  const fromClub = t.fromClubId ? clubs.get(t.fromClubId) : undefined;
  const toClub = clubs.get(t.toClubId);
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <span className="w-9 shrink-0 rounded bg-surface-2 px-1 text-center text-xs font-medium text-muted">
          {POSITION_LABELS[t.player.position]}
        </span>
        <Link
          to={`/players/${t.player.playerId}`}
          className="flex min-h-11 min-w-0 flex-1 items-center font-medium"
        >
          <span className="truncate">{t.player.name}</span>
        </Link>
        <span className="flex shrink-0 flex-col items-end">
          {fee && <span className="font-display font-bold tabular-nums">{fee}</span>}
          <span className="text-xs text-muted tabular-nums">Değeri {formatMoney(t.valueThen)}</span>
        </span>
      </div>
      {/* İki kulüp bir satıra sığmazsa alan kulüp alt satıra iner (adlar kesilmez). */}
      <div className="flex flex-wrap items-center gap-x-1 gap-y-1 text-xs">
        <span className="flex min-w-0 items-center gap-1">
          {fromClub && <ClubBadge club={fromClub} size="sm" />}
          <span className="truncate text-muted">{from}</span>
        </span>
        <span className="flex min-w-0 items-center gap-1">
          <ArrowRight className="size-4 shrink-0 text-muted" aria-label="kulübünden şuraya:" />
          {toClub && <ClubBadge club={toClub} size="sm" />}
          <span className="truncate font-medium">{t.toClubName}</span>
        </span>
      </div>
    </div>
  );
}

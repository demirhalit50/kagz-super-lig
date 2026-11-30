import { POSITION_LABELS, type Club, type Lot } from "@kagz/shared";
import { CircleAlert, CircleCheck, Clock } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { formatMoney, formatRemaining } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * Havuzdaki bir oyuncu. En yüksek teklifin tutarı görünür, kimin verdiği görünmez; yalnızca
 * önde olup olmadığın ("Öndesin") ya da teklifinin geçildiği yazılır.
 */
export function LotCard({
  lot,
  now,
  auctionEndsAt,
  outbid,
  selected,
  winner,
  details,
  onSelect,
}: {
  lot: Lot;
  now: number;
  auctionEndsAt: number;
  /** Bu oturumda teklif verdiğin ve artık önde olmadığın oyuncu. */
  outbid: boolean;
  selected: boolean;
  winner?: Club;
  /** Seçiliyken kartın altında gösterilen ayrıntı (özellikler). */
  details?: ReactNode;
  onSelect: () => void;
}) {
  const p = lot.player;
  const ends = Date.parse(lot.endsAt);
  const extended = lot.status === "open" && ends > auctionEndsAt;

  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        aria-label={`${p.firstName} ${p.lastName}`}
        className={cn(
          "flex w-full flex-col gap-2 rounded-lg border p-3 text-left text-sm",
          selected ? "border-home bg-home/10" : "border-border bg-surface",
        )}
      >
        <span className="flex items-start justify-between gap-2">
          <span className="min-w-0">
            <span className="block truncate font-semibold">
              {p.firstName} {p.lastName}
            </span>
            <span className="text-xs text-muted">
              {POSITION_LABELS[p.position]} · {p.age} yaş · PO {p.potentialRange.min}–
              {p.potentialRange.max}
            </span>
          </span>
          <span className="shrink-0 text-right">
            <span className="block font-display text-xl leading-none font-bold tabular-nums">
              {p.currentAbility}
            </span>
            <span className="text-[11px] text-muted">MY</span>
          </span>
        </span>

        <span className="flex flex-wrap items-center justify-between gap-2">
          <span className="tabular-nums">
            {lot.status === "open" ? (
              lot.highestBid === null ? (
                <>
                  <span className="text-muted">Taban </span>
                  <span className="font-semibold">{formatMoney(lot.basePrice)}</span>
                  <span className="text-muted"> · teklif yok</span>
                </>
              ) : (
                <>
                  <span className="text-muted">En yüksek </span>
                  <span className="font-semibold">{formatMoney(lot.highestBid)}</span>
                  <span className="text-muted"> · {lot.bidCount} teklif</span>
                </>
              )
            ) : lot.status === "sold" ? (
              <>
                <span className="text-muted">Satıldı: </span>
                <span className="font-semibold">
                  {winner?.name ?? "—"} · {formatMoney(lot.highestBid ?? 0)}
                </span>
              </>
            ) : (
              <span className="text-muted">Teklif almadı, ligden silinir</span>
            )}
          </span>
          <span className="flex items-center gap-1.5">
            {lot.leading && lot.status === "open" && (
              <Badge className="gap-1 bg-success/15 text-success">
                <CircleCheck className="size-3.5" aria-hidden />
                Öndesin
              </Badge>
            )}
            {outbid && !lot.leading && lot.status === "open" && (
              <Badge className="gap-1 bg-danger/15 text-danger">
                <CircleAlert className="size-3.5" aria-hidden />
                Teklifin geçildi
              </Badge>
            )}
            {extended && (
              <Badge variant="outline" className="gap-1 tabular-nums">
                <Clock className="size-3.5" aria-hidden />
                Uzadı · {formatRemaining(ends - now)}
              </Badge>
            )}
          </span>
        </span>
        <span className="text-xs text-muted tabular-nums">
          Maaş {formatMoney(lot.salary)}/sezon · {lot.contractSeasons} sezon sözleşme
        </span>
      </button>
      {details && <div className="px-1 pt-3 pb-1">{details}</div>}
    </li>
  );
}

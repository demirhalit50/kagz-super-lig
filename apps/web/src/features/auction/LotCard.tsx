import type { Club, Lot } from "@kagz/shared";
import { CircleAlert, CircleCheck, Clock } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { ChangeHighlight } from "@/components/ui/change-highlight";
import { formatMoney, formatRemaining } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Kartın ihtiyaç duyduğu teklif alanları (oyuncu ve hoca havuzunda aynı). */
export type LotLike = Pick<
  Lot,
  | "id"
  | "salary"
  | "contractSeasons"
  | "basePrice"
  | "highestBid"
  | "bidCount"
  | "endsAt"
  | "status"
  | "leading"
>;

/**
 * Havuzdaki bir oyuncu ya da hoca. En yüksek teklifin tutarı görünür, kimin verdiği görünmez; yalnızca
 * önde olup olmadığın ("Öndesin") ya da teklifinin geçildiği yazılır.
 */
export function LotCard({
  lot,
  name,
  subtitle,
  rating,
  now,
  auctionEndsAt,
  outbid,
  selected,
  winner,
  details,
  onSelect,
}: {
  lot: LotLike;
  name: string;
  subtitle: ReactNode;
  /** Sağ üstteki büyük sayı (oyuncuda MY, hocada ortalama). */
  rating: { value: ReactNode; label: string };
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
  const ends = Date.parse(lot.endsAt);
  const extended = lot.status === "open" && ends > auctionEndsAt;

  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        aria-label={name}
        className={cn(
          "flex w-full flex-col gap-2 rounded-lg border p-3 text-left text-sm",
          selected ? "border-home bg-home/10" : "border-border bg-surface",
        )}
      >
        <span className="flex items-start justify-between gap-2">
          <span className="min-w-0">
            <span className="block truncate font-semibold">{name}</span>
            <span className="text-xs text-muted">{subtitle}</span>
          </span>
          <span className="shrink-0 text-right">
            <span className="block font-display text-xl leading-none font-bold tabular-nums">
              {rating.value}
            </span>
            <span className="text-[11px] text-muted">{rating.label}</span>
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
                  <ChangeHighlight value={lot.highestBid} effect="flash" className="font-semibold">
                    {formatMoney(lot.highestBid)}
                  </ChangeHighlight>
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

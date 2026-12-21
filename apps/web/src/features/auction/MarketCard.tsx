import type { KitDesign, Lot } from "@kagz/shared";
import { POSITION_LABELS } from "@kagz/shared";
import { CircleAlert, CircleCheck, Clock } from "lucide-react";
import { ChangeHighlight } from "@/components/ui/change-highlight";
import { fromDesign } from "@/features/goal3d/kit";
import { usePortrait } from "@/features/squad/SquadPortrait";
import { formatMoney, formatRemaining } from "@/lib/format";
import { abilityBand } from "@/lib/rating";
import { cn } from "@/lib/utils";

/** Kulüpsüz oyuncunun portrede giydiği sade antrenman forması. */
const FREE_AGENT_KIT: KitDesign = {
  pattern: "plain",
  base: "#3a4656",
  patternColor: "#3a4656",
  sleeveColor: "#2b3542",
  collar: "round",
  numberColor: "#ffffff",
};
const KIT = fromDesign(FREE_AGENT_KIT);

const BAND_BG = ["", "bg-rating-1", "bg-rating-2", "bg-rating-3", "bg-rating-4", "bg-rating-5"];

/**
 * Transfer pazarı kartı (Burak isteği, 2026-12-21): 3D yüz, güç (MY), mevki, yaş, potansiyel
 * aralığı (iki rakam: tam değer gizli kalır), fiyat ve kalan süre. Teklif sayısı ya da "fırsat"
 * gibi etiket yok; yalnızca seni ilgilendiren iki durum çerçeve rengiyle: öndesin (yeşil),
 * teklifin geçildi (kırmızı).
 */
export function MarketCard({
  lot,
  now,
  auctionEndsAt,
  outbid,
  selected,
  onSelect,
}: {
  lot: Lot;
  now: number;
  auctionEndsAt: number;
  outbid: boolean;
  selected: boolean;
  onSelect: () => void;
}) {
  const p = lot.player;
  const { ref, url } = usePortrait(p.id, p.position, KIT);
  const ends = Date.parse(lot.endsAt);
  const extended = ends > auctionEndsAt;
  const leading = lot.leading;
  const lost = outbid && !leading;
  const name = `${p.firstName} ${p.lastName}`;
  return (
    <li className="min-w-0">
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        aria-label={name}
        className={cn(
          "relative flex w-full flex-col overflow-hidden rounded-xl border bg-surface text-left transition-colors",
          selected
            ? "border-home ring-2 ring-home/40"
            : leading
              ? "border-success/70"
              : lost
                ? "border-danger/70"
                : "border-border hover:bg-surface-2",
        )}
      >
        <span
          ref={ref}
          aria-hidden
          className="relative block h-32 bg-linear-to-b from-surface-3/60 to-surface sm:h-36"
        >
          {url ? (
            <img
              alt=""
              src={url}
              className="absolute inset-x-0 top-0 mx-auto h-full object-contain object-top"
            />
          ) : (
            <span className="absolute inset-0 grid place-items-center font-display text-4xl font-bold text-white/15">
              {p.firstName[0]}
              {p.lastName[0]}
            </span>
          )}
          <b
            className={cn(
              "absolute top-2 left-2 rounded-md px-1.5 font-display text-xl leading-7 text-background tabular-nums",
              BAND_BG[abilityBand(p.currentAbility)],
            )}
          >
            {p.currentAbility}
          </b>
          <span className="absolute top-10 left-2 rounded bg-black/60 px-1.5 text-[11px] font-bold">
            {POSITION_LABELS[p.position]}
          </span>
          {leading && (
            <CircleCheck
              aria-label="Öndesin"
              className="absolute top-2 right-2 size-5 rounded-full bg-background text-success"
            />
          )}
          {lost && (
            <CircleAlert
              aria-label="Teklifin geçildi"
              className="absolute top-2 right-2 size-5 rounded-full bg-background text-danger"
            />
          )}
        </span>
        <span className="flex flex-col gap-1 px-2.5 pt-1 pb-2.5">
          <span className="truncate text-sm font-semibold">{name}</span>
          <span className="flex items-center justify-between gap-1 text-[11px] text-muted tabular-nums">
            <span>{p.age} yaş</span>
            <span>
              PO{" "}
              <b className="text-foreground">
                {p.potentialRange.min}–{p.potentialRange.max}
              </b>
            </span>
          </span>
          <span className="mt-1 flex items-end justify-between gap-1">
            <span className="flex min-w-0 flex-col">
              <span className="text-[11px] text-muted">
                {lot.highestBid === null ? "Taban" : "En yüksek"}
              </span>
              <ChangeHighlight
                value={lot.highestBid ?? lot.basePrice}
                effect="flash"
                className="truncate font-display text-base font-bold tabular-nums"
              >
                {formatMoney(lot.highestBid ?? lot.basePrice)}
              </ChangeHighlight>
            </span>
            {extended && (
              <span className="flex shrink-0 items-center gap-0.5 text-[11px] text-warning tabular-nums">
                <Clock className="size-3" aria-hidden />
                {formatRemaining(ends - now)}
              </span>
            )}
          </span>
        </span>
      </button>
    </li>
  );
}

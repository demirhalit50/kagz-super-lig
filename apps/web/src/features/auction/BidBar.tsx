import type { Lot } from "@kagz/shared";
import { Gavel } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { fieldClass } from "@/features/admin/ActionSheet";
import { usePlaceBid, usePlaceCoachBid, usePlaceScoutBid } from "@/hooks/queries";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { bidErrorMessage, parseAmount, quickBids } from "./auction-utils";

const grouped = new Intl.NumberFormat("tr-TR");

/** Teklif verilebilen şey: havuzdaki oyuncu, hoca ya da avcı. */
export type BidTarget = Pick<Lot, "id" | "minNextBid" | "leading" | "status"> & { name: string };

/**
 * Ekranın altında sabit teklif çubuğu (telefonda alt menünün hemen üstünde). Seçili oyuncu ya da
 * hoca için tutar girilir veya hızlı düğmelerle seçilir.
 */
export function BidBar({
  lot,
  onBid,
  kind = "player",
}: {
  lot: BidTarget | null;
  onBid: (lotId: string) => void;
  kind?: "player" | "coach" | "scout";
}) {
  const playerBid = usePlaceBid();
  const coachBid = usePlaceCoachBid();
  const scoutBid = usePlaceScoutBid();
  const bid = kind === "coach" ? coachBid : kind === "scout" ? scoutBid : playerBid;
  const noun = kind === "coach" ? "hoca" : kind === "scout" ? "avcı" : "oyuncu";
  const [text, setText] = useState("");
  const [done, setDone] = useState<string | null>(null);

  const lotId = lot?.id;
  const min = lot?.minNextBid;
  const { reset } = bid;
  // Başka oyuncu seçilince kutu en düşük teklifle dolar, eski mesaj silinir.
  useEffect(() => {
    setText(min ? grouped.format(min) : "");
    reset();
    setDone(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- yalnızca oyuncu değişince
  }, [lotId, reset]);
  // Biri teklifi geçip en düşük tutar yükselirse, yazılan tutar artık yetmiyorsa güncellenir.
  useEffect(() => {
    if (min) setText((t) => ((parseAmount(t) ?? 0) >= min ? t : grouped.format(min)));
  }, [min]);

  const amount = parseAmount(text);
  /** Bu çubuktan teklif verildi ama artık önde değilsin. */
  const outbid = !!done && !!lot && !lot.leading;
  const open = lot?.status === "open";
  const canBid = !!lot && open && !lot.leading && amount !== null && amount >= lot.minNextBid;

  const submit = () => {
    if (!lot || !canBid || amount === null) return;
    bid.mutate(
      { lotId: lot.id, amount },
      {
        onSuccess: () => {
          setDone(`${formatMoney(amount)} teklif verdin; şu an öndesin.`);
          onBid(lot.id);
        },
      },
    );
  };

  return (
    <div className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-10 border-t border-border bg-surface/95 px-4 py-3 backdrop-blur md:bottom-0 md:left-[220px]">
      <div className="mx-auto flex max-w-5xl flex-col gap-2">
        {!lot ? (
          <p className="py-2 text-center text-sm text-muted">Teklif vermek için bir {noun} seç.</p>
        ) : (
          <form
            className="flex flex-col gap-2"
            aria-label="Teklif"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <p className="flex items-baseline justify-between gap-2 text-sm">
              <span className="truncate font-semibold">{lot.name}</span>
              <span className="shrink-0 text-xs text-muted tabular-nums">
                En düşük teklif {formatMoney(lot.minNextBid)}
              </span>
            </p>
            {open && !lot.leading && (
              <div className="grid grid-cols-3 gap-2">
                {quickBids(lot).map((q) => (
                  <Button
                    key={q.label}
                    type="button"
                    variant="outline"
                    className="h-11 flex-col gap-0 px-1 text-xs leading-tight"
                    onClick={() => setText(grouped.format(q.amount))}
                  >
                    <span>{q.label}</span>
                    <span className="text-muted tabular-nums">{formatMoney(q.amount)}</span>
                  </Button>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <label className="min-w-0 flex-1">
                <span className="sr-only">Teklif tutarı (€)</span>
                <input
                  inputMode="numeric"
                  className={cn(fieldClass, "font-semibold tabular-nums")}
                  value={text}
                  disabled={!open || lot.leading}
                  onChange={(e) => setText(e.target.value)}
                  aria-describedby="bid-status"
                />
              </label>
              <Button type="submit" className="h-11 shrink-0" disabled={!canBid || bid.isPending}>
                <Gavel />
                {bid.isPending ? "Gönderiliyor…" : "Teklif ver"}
              </Button>
            </div>
            <p
              id="bid-status"
              role={bid.error ? "alert" : undefined}
              aria-live="polite"
              className={cn(
                "min-h-4 text-xs",
                bid.error || (outbid && open)
                  ? "text-danger"
                  : lot.leading
                    ? "text-success"
                    : "text-muted",
              )}
            >
              {bid.error
                ? bidErrorMessage(bid.error)
                : outbid && open
                  ? `Teklifin geçildi; en az ${formatMoney(lot.minNextBid)} ile yeniden verebilirsin.`
                  : done && lot.leading
                    ? done
                    : !open
                      ? `Bu ${noun === "hoca" ? "hocanın" : noun === "avcı" ? "avcının" : "oyuncunun"} süresi doldu.`
                      : lot.leading
                        ? "En yüksek teklif senin; geçilirse para hemen bütçene döner."
                        : amount !== null && amount < lot.minNextBid
                          ? `En az ${formatMoney(lot.minNextBid)} olmalı.`
                          : amount !== null
                            ? `${formatMoney(amount)} bütçenden bloke edilir.`
                            : "Tutarı euro olarak yaz."}
            </p>
          </form>
        )}
      </div>
    </div>
  );
}

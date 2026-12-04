import type { Auction } from "@kagz/shared";
import { formatKickoff, formatRemaining } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * Dalgalı havuz (GAME_DESIGN › Transfer › Dalgalı havuz): kaçıncı dalgadayız, sıradaki dalga ne
 * zaman. Renk tek başına bilgi taşımaz: şerit gizli, durum metinle de yazılır.
 */
export function WaveStrip({ auction, now }: { auction: Auction; now: number }) {
  const waves = auction.waves;
  if (!waves) return null;
  const current = waves.current?.number ?? 0;
  const next = waves.nextOpensAt ? Date.parse(waves.nextOpensAt) : null;
  const closedEarly = auction.closedEarlyAt !== undefined;

  let text: string;
  if (auction.status === "scheduled") {
    text = `${waves.total} dalga; ilki ${formatKickoff(auction.startsAt)}'te açılır.`;
  } else if (closedEarly && auction.status === "open") {
    text = "Dönem erken kapatıldı: yeni dalga açılmayacak, açık oyuncular süresini dolduruyor.";
  } else if (auction.status === "closed") {
    text = closedEarly ? "Dönem erken kapatıldı." : "Bütün dalgalar bitti.";
  } else if (next !== null) {
    text = `Sıradaki dalga ${formatRemaining(next - now)} sonra (${formatKickoff(waves.nextOpensAt!)}).`;
  } else {
    text = "Son dalga açık; bu dönem için artık oyuncu konamaz.";
  }

  return (
    <section aria-label="Dalgalar" className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="font-semibold">
          {current ? `Dalga ${current} / ${waves.total}` : `${waves.total} dalga`}
        </span>
      </div>
      <div className="flex gap-1" aria-hidden="true">
        {Array.from({ length: waves.total }, (_, i) => (
          <span
            key={i}
            className={cn(
              "h-2 flex-1 rounded-full",
              i + 1 < current
                ? "bg-muted/50"
                : i + 1 === current
                  ? "bg-home"
                  : closedEarly
                    ? "bg-surface-2 opacity-40"
                    : "bg-surface-2",
            )}
          />
        ))}
      </div>
      <p className="text-xs text-muted tabular-nums">{text}</p>
    </section>
  );
}

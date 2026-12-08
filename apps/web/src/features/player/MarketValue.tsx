import { formatMoney } from "@/lib/format";

/**
 * Oyuncu değeri (GAME_DESIGN › Oyuncu ve kadro değerleri): güncel taban fiyat, MY ve yaştan.
 * Sunucu yalnızca kadro ve profilde doldurur; yoksa hiçbir şey çizilmez.
 */
export function MarketValueLine({ value }: { value: number | undefined }) {
  if (value === undefined) return null;
  return (
    <p className="flex items-center gap-2 text-sm text-muted">
      Oyuncu değeri
      <span className="font-semibold text-foreground tabular-nums">{formatMoney(value)}</span>
    </p>
  );
}

import { displayAttribute } from "@/lib/attribute-scale";
import { abilityBand, attributeBand, BAND_BG } from "@/lib/rating";
import { cn } from "@/lib/utils";

/** Özellik değerinin renkli çipi (ham 1–20, ekranda 100 üzerinden). */
export function AttributeBadge({
  raw,
  compact,
  className,
}: {
  raw: number;
  compact?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center justify-center rounded font-semibold text-background tabular-nums",
        BAND_BG[attributeBand(raw)],
        compact ? "min-w-6 px-1 text-[11px] leading-4" : "min-w-8 px-1.5 text-xs leading-5",
        className,
      )}
    >
      {displayAttribute(raw)}
    </span>
  );
}

/**
 * Gücün (MY) renkli rozeti: değer bandının renginde dolgu, koyu yazı (bkz. lib/rating.ts).
 * Erişilebilir ad için çevredeki metin ya da `label` kullanılır; renk tek başına anlam taşımaz.
 */
export function AbilityBadge({
  value,
  size = "md",
  className,
  label,
}: {
  value: number;
  size?: "sm" | "md" | "lg";
  className?: string;
  /** Verilirse ekran okuyucu için ad (ör. "Güç 72"). */
  label?: string;
}) {
  return (
    <span
      aria-label={label}
      className={cn(
        "inline-flex items-center justify-center rounded font-display font-bold text-background tabular-nums",
        BAND_BG[abilityBand(value)],
        size === "sm" && "min-w-6 px-1 text-[11px] leading-4",
        size === "md" && "min-w-8 px-1.5 text-sm leading-6",
        size === "lg" && "min-w-11 px-2 text-xl leading-8",
        className,
      )}
    >
      {value}
    </span>
  );
}

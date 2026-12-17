import { displayAttribute } from "@/lib/attribute-scale";
import { abilityBand, attributeBand, BAND_BG } from "@/lib/rating";
import { cn } from "@/lib/utils";

/**
 * Özellik değeri: sayı ve ince çubuk (ham 1–20, ekranda 100 üzerinden). Renk yalnızca çubuktadır;
 * dolu renkli kutu genel güce (MY) ayrılmıştır (arayüz incelemesi, madde 6: kadro baştan sona
 * kırmızı-turuncu görünmesin). Çubuğun boyu değerle orantılıdır, sayı her zaman yazılır.
 */
export function AttributeMeter({
  raw,
  compact,
  className,
}: {
  raw: number;
  /** Dar panel: kısa çubuk, küçük yazı. */
  compact?: boolean;
  className?: string;
}) {
  const shown = displayAttribute(raw);
  return (
    <span className={cn("inline-flex items-center", compact ? "gap-1" : "gap-2", className)}>
      <AttributeBar raw={raw} className={compact ? "w-7" : "w-14"} />
      <span
        className={cn(
          "text-right font-semibold text-foreground tabular-nums",
          compact ? "w-5 text-[11px]" : "w-6 text-sm",
        )}
      >
        {shown}
      </span>
    </span>
  );
}

/** Özelliğin ince çubuğu (süs: değer yanında yazılır). */
export function AttributeBar({ raw, className }: { raw: number; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("block h-1 overflow-hidden rounded-full bg-surface-3", className)}
    >
      <span
        className={cn("block h-full rounded-full", BAND_BG[attributeBand(raw)])}
        style={{ width: `${Math.min(100, Math.max(4, displayAttribute(raw)))}%` }}
      />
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

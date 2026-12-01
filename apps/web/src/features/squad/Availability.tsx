import type { PlayerPublic } from "@kagz/shared";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/**
 * Kadro dışı kalma (GAME_DESIGN › Sakatlık ve kart cezaları). Alanları sunucu doldurur;
 * `injuredMatches` / `suspendedMatches` kulübün kaç maçında daha oynayamayacağı, `yellowCards`
 * bu sezon biriken sarı kart. Herkese açıktır.
 */

type AvailabilityFields = Pick<PlayerPublic, "injuredMatches" | "suspendedMatches">;

/** Oyuncu bir sonraki maçta oynayabilir mi. */
export const isAvailable = (p: AvailabilityFields) =>
  !(p.injuredMatches ?? 0) && !(p.suspendedMatches ?? 0);

/** Oynayamama nedeni, düz yazı ("sakat, 2 maç"). Oynayabiliyorsa null. */
export function unavailableText(p: AvailabilityFields): string | null {
  const parts: string[] = [];
  if (p.injuredMatches) parts.push(`sakat, ${p.injuredMatches} maç`);
  if (p.suspendedMatches) parts.push(`cezalı, ${p.suspendedMatches} maç`);
  return parts.length ? parts.join("; ") : null;
}

/**
 * Sakat / cezalı / sarı kart etiketleri. `compact` dar satırlarda (taktik dizilimi) yalnızca
 * kısa etiket gösterir; süre ekran okuyucuya söylenir.
 */
export function AvailabilityTags({
  player,
  compact = false,
  className,
}: {
  player: Pick<PlayerPublic, "injuredMatches" | "suspendedMatches" | "yellowCards">;
  compact?: boolean;
  className?: string;
}) {
  const { injuredMatches: inj = 0, suspendedMatches: sus = 0, yellowCards: yel = 0 } = player;
  if (!inj && !sus && !yel) return null;
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1 align-middle", className)}>
      {inj > 0 && (
        <Badge
          variant="outline"
          className="border-danger/50 text-danger"
          aria-label={`Sakat, ${inj} maç oynayamaz`}
        >
          {compact ? "Sakat" : `Sakat · ${inj} maç`}
        </Badge>
      )}
      {sus > 0 && (
        <Badge variant="warning" aria-label={`Cezalı, ${sus} maç oynayamaz`}>
          {compact ? "Cezalı" : `Cezalı · ${sus} maç`}
        </Badge>
      )}
      {yel > 0 && !compact && (
        <Badge variant="outline" aria-label={`Bu sezon ${yel} sarı kart`}>
          <span
            aria-hidden="true"
            className="mr-1 inline-block h-2.5 w-2 rounded-[1px] bg-warning"
          />
          {yel}
        </Badge>
      )}
    </span>
  );
}

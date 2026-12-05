import type { PlayerPublic } from "@kagz/shared";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/**
 * Kadro dışı kalma (GAME_DESIGN › Sakatlık ve kart cezaları). Alanları sunucu doldurur;
 * `injuredUntil` sakatlığın bittiği an (eski biçimde `injuredMatches` maç sayısı), `suspendedMatches`
 * kulübün kaç maçında daha oynayamayacağı, `yellowCards`
 * bu sezon biriken sarı kart. Herkese açıktır.
 */

type AvailabilityFields = Pick<
  PlayerPublic,
  "injuredMatches" | "injuredUntil" | "suspendedMatches"
>;

const HOUR = 3_600_000;

/**
 * Sakatlığın kalan süresi: zamanla sakatlıkta (`injuredUntil`) "3 gün" / "5 saat", eski biçimde
 * "2 maç". Sakat değilse null.
 */
export function injuryLeft(
  p: Pick<PlayerPublic, "injuredMatches" | "injuredUntil">,
  now = Date.now(),
): string | null {
  if (p.injuredUntil != null) {
    const ms = Date.parse(p.injuredUntil) - now;
    if (ms <= 0) return null;
    return ms >= 24 * HOUR ? `${Math.ceil(ms / (24 * HOUR))} gün` : `${Math.ceil(ms / HOUR)} saat`;
  }
  return p.injuredMatches ? `${p.injuredMatches} maç` : null;
}

/** Oyuncu bir sonraki maçta oynayabilir mi. */
export const isAvailable = (p: AvailabilityFields) =>
  injuryLeft(p) === null && !(p.suspendedMatches ?? 0);

/** Oynayamama nedeni, düz yazı ("sakat, 2 maç"). Oynayabiliyorsa null. */
export function unavailableText(p: AvailabilityFields): string | null {
  const parts: string[] = [];
  const inj = injuryLeft(p);
  if (inj) parts.push(`sakat, ${inj}`);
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
  player: Pick<
    PlayerPublic,
    "injuredMatches" | "injuredUntil" | "suspendedMatches" | "yellowCards"
  >;
  compact?: boolean;
  className?: string;
}) {
  const { suspendedMatches: sus = 0, yellowCards: yel = 0 } = player;
  const inj = injuryLeft(player);
  if (!inj && !sus && !yel) return null;
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1 align-middle", className)}>
      {inj && (
        <Badge
          variant="outline"
          className="border-danger/50 text-danger"
          aria-label={`Sakat, ${inj} oynayamaz`}
        >
          {compact ? "Sakat" : `Sakat · ${inj}`}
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

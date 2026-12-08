import type { PlayerPublic } from "@kagz/shared";
import { Megaphone } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/**
 * "Süre istiyor" etiketi (GAME_DESIGN › Süre isteyen oyuncu): az oynayan iyi oyuncu sesini
 * çıkarır. Oyuna etkisi yoktur; yalnızca görünür. Herkese açık; etiketi sunucu verir ve kaldırır.
 */
export function PlayingTimeTag({
  player,
  className,
}: {
  player: Pick<PlayerPublic, "wantsPlayingTime">;
  className?: string;
}) {
  if (!player.wantsPlayingTime) return null;
  return (
    <Badge
      variant="outline"
      className={cn("gap-1 border-warning/50 align-middle text-warning", className)}
      aria-label="Süre istiyor: az oynadığı için forma bekliyor"
    >
      <Megaphone className="size-3" aria-hidden />
      Süre istiyor
    </Badge>
  );
}

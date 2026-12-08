import type { PlayerPublic } from "@kagz/shared";
import { Badge } from "@/components/ui/badge";
import { useClubs } from "@/hooks/queries";
import { cn } from "@/lib/utils";

/**
 * "Kiralık" etiketi (GAME_DESIGN › Kiralık oyuncu): oyuncu `clubId`'de kiralık oynar, sezon sonunda
 * sahibine döner. Herkese açık. `withOwner` sahibi olan kulübün kısa adını da yazar.
 */
export function LoanTag({
  player,
  withOwner = false,
  className,
}: {
  player: Pick<PlayerPublic, "loan">;
  withOwner?: boolean;
  className?: string;
}) {
  // Kiralık değilse kulüp listesi hiç istenmez (sorgusuz ekranlarda da çalışır).
  if (!player.loan) return null;
  return <LoanBadge loan={player.loan} withOwner={withOwner} className={className} />;
}

function LoanBadge({
  loan,
  withOwner,
  className,
}: {
  loan: NonNullable<PlayerPublic["loan"]>;
  withOwner: boolean;
  className?: string;
}) {
  const clubs = useClubs();
  const owner = clubs.data?.find((c) => c.id === loan.fromClubId);
  const ownerText = owner ? `${owner.shortName} kulübünden` : "";
  return (
    <Badge
      variant="outline"
      className={cn("border-home/50 align-middle text-home", className)}
      aria-label={`Kiralık ${ownerText}, ${loan.untilSeason}. sezon sonunda döner`}
    >
      Kiralık{withOwner && owner ? ` · ${owner.shortName}` : ""}
    </Badge>
  );
}

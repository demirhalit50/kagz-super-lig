import { clubKits, type Club } from "@kagz/shared";
import { isFeatureReady } from "@/lib/features";
import { cn } from "@/lib/utils";
import { ClubBadge } from "./ClubBadge";
import { KitView } from "./Kit";
import { MascotView } from "./Mascot";

type EmblemClub = Pick<
  Club,
  | "id"
  | "shortName"
  | "primaryColor"
  | "secondaryColor"
  | "crest"
  | "kitPattern"
  | "kits"
  | "mascot"
>;

/**
 * Kulübün kimliği yan yana: arma, forma ve (varsa) maskot. Kulüp başlıklarında kullanılır; arma
 * boyutu `lg` (48 px), forma ve maskot ona yakın.
 */
export function ClubEmblems({ club, className }: { club: EmblemClub; className?: string }) {
  return (
    <span className={cn("flex shrink-0 items-center gap-1.5", className)}>
      <ClubBadge club={club} size="lg" />
      <KitView
        kit={clubKits(club).home}
        className="size-10 shrink-0 text-foreground"
        title="Forma"
      />
      {club.mascot && isFeatureReady("mascot") && (
        <MascotView mascot={club.mascot} club={club} className="size-10 shrink-0" />
      )}
    </span>
  );
}

import { QueryClientContext } from "@tanstack/react-query";
import { PINK_KIT, type Club } from "@kagz/shared";
import { useContext } from "react";
import { EmblemDecor } from "@/features/cosmetics/Look";
import { Scribble, useClubTroll } from "@/features/trolls/effects";
import { cn } from "@/lib/utils";
import { CrestView } from "./Crest";

type BadgeClub = Pick<Club, "shortName" | "primaryColor" | "secondaryColor" | "crest"> & {
  id?: string;
};
type Size = "sm" | "md" | "lg";

/**
 * Kulübün arması (GAME_DESIGN › Kulüp arması) ya da arma yoksa kısa adı forma renkleriyle;
 * menajerin amblem süsü köşede. Etkin trol varsa
 * pembe forma ya da karalama görünür.
 */
export function ClubBadge({ club, size = "md" }: { club: BadgeClub; size?: Size }) {
  const qc = useContext(QueryClientContext);
  return qc && club.id ? (
    <TrolledBadge club={club} clubId={club.id} size={size} />
  ) : (
    <BadgeView club={club} size={size} scribbled={false} />
  );
}

function TrolledBadge({ club, clubId, size }: { club: BadgeClub; clubId: string; size: Size }) {
  const pink = useClubTroll(clubId, "pinkKit");
  const scribble = useClubTroll(clubId, "emblemScribble");
  const shown = pink
    ? { ...club, primaryColor: PINK_KIT.primary, secondaryColor: PINK_KIT.secondary }
    : club;
  return <BadgeView club={shown} size={size} scribbled={!!scribble} />;
}

function BadgeView({ club, size, scribbled }: { club: BadgeClub; size: Size; scribbled: boolean }) {
  if (club.crest) {
    return (
      <span
        className={cn(
          "relative inline-flex shrink-0 items-center justify-center",
          size === "sm" && "size-7",
          size === "md" && "size-9",
          size === "lg" && "size-12",
        )}
      >
        <CrestView crest={club.crest} club={club} className="size-full" title={club.shortName} />
        {scribbled && <Scribble />}
        <EmblemDecor clubId={club.id} />
      </span>
    );
  }
  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center rounded-md font-display font-bold",
        size === "sm" && "h-7 w-10 text-[11px]",
        size === "md" && "h-9 w-12 text-xs",
        size === "lg" && "h-12 w-16 text-sm",
      )}
      style={{ background: club.primaryColor, color: club.secondaryColor }}
    >
      {club.shortName}
      {scribbled && <Scribble />}
      <EmblemDecor clubId={club.id} />
    </span>
  );
}

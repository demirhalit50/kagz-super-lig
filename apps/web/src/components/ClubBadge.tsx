import { QueryClientContext } from "@tanstack/react-query";
import { PINK_KIT, type Club } from "@kagz/shared";
import { useContext } from "react";
import { EmblemDecor } from "@/features/cosmetics/Look";
import { Scribble, useClubTroll } from "@/features/trolls/effects";
import { readablePair } from "@/lib/contrast";
import { cn } from "@/lib/utils";
import { CrestView } from "./Crest";

type BadgeClub = Pick<Club, "shortName" | "primaryColor" | "secondaryColor" | "crest"> & {
  id?: string;
};
/** `row`: liste satırı; telefonda 40, geniş ekranda 48 piksel. */
type Size = "sm" | "md" | "lg" | "row" | "card";

/**
 * Kulübün arması (GAME_DESIGN › Kulüp arması) ya da arma yoksa kulüp renklerinde kısa adlı kalkan;
 * menajerin amblem süsü köşede. Etkin trol varsa
 * pembe forma ya da karalama görünür.
 */
export function ClubBadge({ club: given, size = "md" }: { club: BadgeClub; size?: Size }) {
  const qc = useContext(QueryClientContext);
  // Özel arması olmayan kulüp her ekranda aynı kalkanla görünür (görsel tutarlılık, 2026-12-20).
  const club = given.crest ? given : { ...given, crest: leagueShield };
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
  return <BadgeView club={shown} size={size} scribbled={!!scribble} exactColor={!!pink} />;
}

function BadgeView({
  club,
  size,
  scribbled,
  exactColor = false,
}: {
  club: BadgeClub;
  size: Size;
  scribbled: boolean;
  /** Zemin rengi aynen kalsın (pembe forma trolü): okunmuyorsa yalnızca yazı değişir. */
  exactColor?: boolean;
}) {
  if (club.crest) {
    return (
      <span
        className={cn(
          "relative inline-flex shrink-0 items-center justify-center",
          size === "sm" && "size-8",
          size === "md" && "size-9",
          size === "lg" && "size-12",
          size === "row" && "size-10 sm:size-12",
          size === "card" && "size-14 sm:size-16",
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
        size === "row" && "h-10 w-14 text-xs sm:h-12 sm:w-16 sm:text-sm",
        size === "card" && "h-14 w-20 text-sm sm:h-16 sm:w-24",
      )}
      style={readablePair(
        club.primaryColor,
        club.secondaryColor,
        4.5,
        exactColor ? "background" : "text",
      )}
    >
      {club.shortName}
      {scribbled && <Scribble />}
      <EmblemDecor clubId={club.id} />
    </span>
  );
}

/** Özel arması olmayan takımlarda maç kartları aynı kalkanı kullanır. */
export const leagueShield = { kind: "template", shape: "shield", symbol: "initials" } as const;
export function MatchdayBadge({ club, size }: { club: BadgeClub; size: Size }) {
  return <ClubBadge club={club} size={size} />;
}

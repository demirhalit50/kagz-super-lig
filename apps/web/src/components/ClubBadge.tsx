import type { Club } from "@kagz/shared";
import { cn } from "@/lib/utils";

/** Kulübün kısa adı, forma renkleriyle. */
export function ClubBadge({
  club,
  size = "md",
}: {
  club: Pick<Club, "shortName" | "primaryColor" | "secondaryColor">;
  size?: "sm" | "md" | "lg";
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-md font-display font-bold",
        size === "sm" && "h-7 w-10 text-[11px]",
        size === "md" && "h-9 w-12 text-xs",
        size === "lg" && "h-12 w-16 text-sm",
      )}
      style={{ background: club.primaryColor, color: club.secondaryColor }}
    >
      {club.shortName}
    </span>
  );
}

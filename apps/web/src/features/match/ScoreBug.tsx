import type { ReactNode } from "react";
import { MatchdayBadge } from "@/components/ClubBadge";
import { ChangeHighlight } from "@/components/ui/change-highlight";
import { useClubs } from "@/hooks/queries";

/**
 * Yayın skor bandı: skor ve dakika, televizyondaki gibi sahanın sol üst köşesinde.
 * Takım kutuları kulüp renginde, armalar küçük kalkan.
 */
export function ScoreBug({
  homeClubId,
  awayClubId,
  homeName,
  awayName,
  score,
  minute,
  badge,
  compact = false,
}: {
  homeClubId?: string;
  awayClubId?: string;
  homeName: string;
  awayName: string;
  score: { home: number; away: number };
  minute: string;
  badge?: ReactNode;
  /** Dar sahne (telefon yatay): kanal etiketi gizli, kamera düğmelerine yer kalır. */
  compact?: boolean;
}) {
  const clubs = useClubs().data;
  const home = clubs?.find((c) => c.id === homeClubId);
  const away = clubs?.find((c) => c.id === awayClubId);
  const team = (club: typeof home, name: string, goals: number, side: "home" | "away") => (
    <span
      className="flex h-8 items-center gap-1.5 bg-slate-950/95"
      style={{
        [side === "home" ? "borderLeft" : "borderRight"]:
          "4px solid " + (club?.primaryColor ?? (side === "home" ? "#4c9aff" : "#ff9f43")),
        [side === "home" ? "paddingLeft" : "paddingRight"]: compact ? 4 : 8,
      }}
    >
      {side === "away" && (
        <b className="grid h-full min-w-7 place-items-center bg-slate-100 px-1 text-center font-display text-lg text-slate-950 tabular-nums">
          <ChangeHighlight value={goals}>{goals}</ChangeHighlight>
        </b>
      )}
      {club && <MatchdayBadge club={club} size="sm" />}
      <span className="max-w-16 truncate font-display text-sm font-bold tracking-wide">
        {club?.shortName ?? name.slice(0, 3).toUpperCase()}
      </span>
      {side === "home" && (
        <b className="grid h-full min-w-7 place-items-center bg-slate-100 px-1 text-center font-display text-lg text-slate-950 tabular-nums">
          <ChangeHighlight value={goals}>{goals}</ChangeHighlight>
        </b>
      )}
    </span>
  );
  return (
    <div
      aria-live="polite"
      aria-label={`${homeName} ${score.home}, ${awayName} ${score.away}, ${minute}`}
      className="live-strip pointer-events-none absolute top-2 left-2 z-10 flex items-stretch overflow-hidden max-w-[calc(100%-1rem)] rounded-md text-white shadow-lg ring-1 ring-white/15"
    >
      {!compact && (
        <span className="flex items-center bg-emerald-300 px-1.5 font-display text-[11px] font-black tracking-tight text-slate-900">
          KAGZ
        </span>
      )}
      {team(home, homeName, score.home, "home")}
      <span
        aria-hidden="true"
        className="grid place-items-center bg-slate-100 font-bold text-slate-500"
      >
        –
      </span>
      {team(away, awayName, score.away, "away")}
      <span className="flex items-center gap-1 bg-slate-950/90 px-2 font-display text-sm font-bold text-emerald-300 tabular-nums">
        {compact
          ? badge && (
              <span aria-label="Canlı" className="size-2 animate-pulse rounded-full bg-danger" />
            )
          : badge}
        {minute}
      </span>
    </div>
  );
}

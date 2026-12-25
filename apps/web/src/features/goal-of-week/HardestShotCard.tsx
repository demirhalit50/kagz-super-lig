import { formatMatchMinute, type Club, type HardestShot } from "@kagz/shared";
import { Gauge, PlayCircle } from "lucide-react";
import { Link } from "react-router";
import { ClubBadge } from "@/components/ClubBadge";
import { Card } from "@/components/ui/card";
import { goalReplayLink, GoalWatchLinks } from "./GoalOfWeek";

/**
 * Haftanın en sert şutu (GAME_DESIGN › Haftanın golü): haftanın golü sayfasında ve sosyal akışın
 * başında küçük kart. Oylama ve ödül yok. Ölçülebilen şut yoksa kart çıkmaz.
 */
export function HardestShotCard({
  shot,
  clubs,
}: {
  shot: HardestShot | null | undefined;
  clubs: Map<string, Club>;
}) {
  if (!shot) return null;
  const club = clubs.get(shot.clubId);
  const opponent = clubs.get(shot.opponentClubId);
  return (
    <Card role="region" aria-label="Haftanın en sert şutu" className="flex flex-col gap-2 p-3">
      <p className="flex items-center gap-1.5 text-xs font-semibold text-muted">
        <Gauge className="size-4 text-home" aria-hidden />
        <span className="flex-1">Haftanın en sert şutu</span>
        {shot.week}. hafta
      </p>
      <div className="flex items-center gap-3">
        {club && <ClubBadge club={club} size="sm" />}
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{shot.playerName}</p>
          <p className="truncate text-xs text-muted">
            {club?.name}
            {opponent && ` · Rakip: ${opponent.name}`}
          </p>
          <p className="text-xs text-muted">
            {formatMatchMinute(shot)} · {shot.outcome === "goal" ? "Gol" : "Kaleci çıkardı"}
          </p>
        </div>
        <div className="shrink-0 text-right leading-tight">
          <p className="font-display text-2xl font-bold tabular-nums">
            {shot.kmh} <span className="text-xs font-semibold text-muted">km/sa</span>
          </p>
          <p className="text-xs text-muted tabular-nums">{shot.meters} m</p>
        </div>
      </div>
      <div className="-mx-1 -mb-1 flex flex-wrap">
        {shot.outcome === "goal" ? (
          <GoalWatchLinks goal={shot} />
        ) : (
          <Link
            to={goalReplayLink(shot)}
            className="inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-sm text-home hover:bg-surface-2"
          >
            <PlayCircle className="size-4" aria-hidden /> Şutu izle
          </Link>
        )}
      </div>
    </Card>
  );
}

import { PERSONALITY_LABELS, POSITION_LABELS, type PlayerPublic } from "@kagz/shared";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { attributeTone, fullName, keyAttributes } from "./player-utils";

/** Mobil kadro kartı (390 px için tasarlandı). */
export function PlayerCard({ player }: { player: PlayerPublic }) {
  return (
    <article
      className="flex gap-3 rounded-lg border border-border bg-surface p-3"
      aria-label={fullName(player)}
    >
      <div className="flex w-11 shrink-0 flex-col items-center gap-1">
        <span className="font-display text-xl font-bold text-muted tabular-nums">
          {player.shirtNumber ?? "–"}
        </span>
        <Badge variant="outline">{POSITION_LABELS[player.position]}</Badge>
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="truncate font-sans text-sm font-semibold">{fullName(player)}</h3>
          <span className="font-display text-lg font-bold tabular-nums" title="Mevcut yetenek">
            {player.currentAbility}
          </span>
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          <span>{player.age} yaş</span>
          <span>{PERSONALITY_LABELS[player.personality]}</span>
          <span>
            PO{" "}
            <span className="text-foreground tabular-nums">
              {player.potentialRange.min}–{player.potentialRange.max}
            </span>
          </span>
        </div>
        <dl className="mt-2 grid grid-cols-4 gap-1">
          {keyAttributes(player).map((a) => (
            <div key={a.key} className="rounded-md bg-surface-2 px-1.5 py-1 text-center">
              <dt className="truncate text-[10px] text-muted">{a.label}</dt>
              <dd className={cn("text-sm font-semibold tabular-nums", attributeTone(a.value))}>
                {a.value}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </article>
  );
}

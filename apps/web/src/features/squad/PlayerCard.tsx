import { abilityBand } from "@/lib/rating";
import { SquadPortrait } from "./SquadPortrait";
import { AvailabilityTags } from "@/features/squad/Availability";
import { PlayingTimeTag } from "@/features/squad/PlayingTime";
import { LoanTag } from "@/features/squad/LoanTag";
import { NickTag } from "@/features/trolls/effects";
import {
  PERSONALITY_LABELS,
  POSITION_LABELS,
  type PlayerCondition,
  type PlayerPublic,
} from "@kagz/shared";
import { Badge } from "@/components/ui/badge";
import { SeasonRatingBadge } from "@/features/match/RatingBadge";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { fullName, keyAttributes } from "./player-utils";
import { PlayerStatus } from "./PlayerStatus";
import { AbilityBadge, AttributeBar } from "@/components/AbilityBadge";
import { displayAttribute } from "@/lib/attribute-scale";

/**
 * Mobil kadro kartı (390 px için tasarlandı). `onOpen` verilirse kartın tamamı dokunulabilir
 * olur (isimdeki düğme kartı kaplar) ve oyuncu kartı penceresini açar.
 */
export function PlayerCard({
  player,
  note,
  status,
  onOpen,
}: {
  player: PlayerPublic;
  /** Günün formu ve kondisyon (yalnızca kendi kulübünde). */
  status?: PlayerCondition;
  /** İlk 11'deki görev vb. kısa not (ör. "SF · Fırsatçı golcü"). */
  note?: string;
  onOpen?: () => void;
}) {
  return (
    <article
      className={cn(
        "relative flex gap-3 rounded-lg border border-border bg-surface p-3",
        abilityBand(player.currentAbility) === 5 && "star-player",
        onOpen && "has-[button:focus-visible]:ring-2 has-[button:focus-visible]:ring-home",
      )}
      aria-label={fullName(player)}
    >
      <div className="flex w-11 shrink-0 flex-col items-center gap-1">
        <SquadPortrait player={player} />
        <span className="font-display text-sm font-bold text-muted tabular-nums">
          {player.shirtNumber ?? "–"}
        </span>
        <Badge variant="outline">{POSITION_LABELS[player.position]}</Badge>
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="truncate font-sans text-sm font-semibold">
            {onOpen ? (
              <button
                type="button"
                onClick={onOpen}
                className="text-left outline-none after:absolute after:inset-0 after:rounded-lg"
              >
                {fullName(player)}
              </button>
            ) : (
              fullName(player)
            )}
            <NickTag playerId={player.id} />
          </h3>
          <AbilityBadge value={player.currentAbility} label={`MY ${player.currentAbility}`} />
        </div>
        {note && <p className="mt-0.5 truncate text-xs text-home">{note}</p>}
        <AvailabilityTags player={player} className="mt-1" />
        <PlayingTimeTag player={player} className="mt-1" />
        <LoanTag player={player} withOwner className="mt-1" />
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          {status && <PlayerStatus status={status} labels />}
          <span>{player.age} yaş</span>
          <span>{PERSONALITY_LABELS[player.personality]}</span>
          <span>
            PO{" "}
            <span className="text-foreground tabular-nums">
              {player.potentialRange.min}–{player.potentialRange.max}
            </span>
          </span>
          {player.seasonRating && (
            <span className="flex items-center gap-1">
              Puan <SeasonRatingBadge rating={player.seasonRating} />
            </span>
          )}
          {player.marketValue !== undefined && (
            <span>
              Değer{" "}
              <span className="text-foreground tabular-nums">
                {formatMoney(player.marketValue)}
              </span>
            </span>
          )}
        </div>
        {/* Öne çıkan dört özellik: sayı ve ince çubuk (renkli kutu yalnızca MY'de). */}
        <dl className="mt-2 grid grid-cols-4 gap-x-3 gap-y-1">
          {keyAttributes(player).map((a) => (
            <div key={a.key} className="min-w-0">
              <dt className="truncate text-[11px] text-muted">{a.label}</dt>
              <dd className="flex items-center gap-1.5">
                <span className="text-xs font-semibold tabular-nums">
                  {displayAttribute(a.value)}
                </span>
                <AttributeBar raw={a.value} className="min-w-0 flex-1" />
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </article>
  );
}

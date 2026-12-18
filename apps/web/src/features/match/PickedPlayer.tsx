import { POSITION_LABELS, type LineupEntry, type Side } from "@kagz/shared";
import { ChevronRight, X } from "lucide-react";
import { Link } from "react-router";
import { RatingBadge, SeasonRatingBadge } from "@/features/match/RatingBadge";
import { attributeTone, keyAttributes } from "@/features/squad/player-utils";
import { usePlayer } from "@/hooks/queries";
import { displayAttribute } from "@/lib/attribute-scale";
import { cn } from "@/lib/utils";
import { abilityTone } from "@/lib/rating";

/**
 * Sahada dokunulan oyuncunun kısa kartı (canlı maç ve tekrar): forma numarası, adı, mevkisi, MY,
 * kondisyonu, o ana kadarki maç puanı, sezon puanı ve mevkisinin anahtar özellikleri. Sahanın
 * içinde, oyuncunun olmadığı yarıda (`placement`) ince bir şerit olarak durur; telefonda sahne
 * döndürüldüğünde onunla döner. Özellikler oyuncu profilinden (herkese açık) okunur.
 */
export function PickedPlayer({
  entry,
  portrait,
  side,
  condition,
  placement,
  matchRating,
  onClose,
}: {
  entry: LineupEntry;
  portrait?: string;
  side: Side;
  /** O dakikadaki kondisyon (0–100); örnek yoksa gösterilmez. */
  condition?: number;
  /** Kartın sahadaki yeri: oyuncu alt yarıdaysa üstte açılır. */
  placement: "top" | "bottom";
  /** O ana kadarki maç puanı; null: henüz yok (10 dakikadan az oynadı); undefined: gösterilmez. */
  matchRating?: number | null;
  onClose: () => void;
}) {
  const profile = usePlayer(entry.playerId);
  const player = profile.data?.player;
  return (
    <div
      role="dialog"
      aria-label={`${entry.name} özellikleri`}
      className={cn(
        "absolute inset-x-1 z-10 rounded-lg border border-border bg-surface/95 px-2 py-1 shadow-lg backdrop-blur match-wide:inset-x-auto match-wide:right-2 match-wide:w-[27rem] max-w-[calc(100%-0.5rem)]",
        placement === "top" ? "top-1" : "bottom-1",
      )}
    >
      <div className="flex items-center gap-2">
        {portrait && (
          <img src={portrait} alt="" className="size-14 shrink-0 rounded-md match-wide:size-20" />
        )}
        <span
          className={cn(
            "w-6 shrink-0 text-center font-display text-base font-bold tabular-nums",
            side === "home" ? "text-home" : "text-away",
          )}
        >
          {entry.shirtNumber ?? "–"}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm leading-tight font-semibold">{entry.name}</p>
          <p className="flex flex-wrap items-center gap-x-2 text-xs leading-tight text-muted">
            <span>{player ? POSITION_LABELS[player.position] : entry.position}</span>
            {player && (
              <span>
                MY{" "}
                <span className={cn("font-semibold", abilityTone(player.currentAbility))}>
                  {player.currentAbility}
                </span>
              </span>
            )}
            {condition !== undefined && (
              <span>
                Kon.{" "}
                <span className="font-semibold text-foreground tabular-nums">
                  %{Math.round(condition)}
                </span>
              </span>
            )}
            {matchRating !== undefined && (
              <span className="flex items-center gap-1">
                Maç
                {matchRating === null ? (
                  <span className="text-muted" aria-label="Maç puanı henüz yok">
                    –
                  </span>
                ) : (
                  <RatingBadge
                    rating={matchRating}
                    label={`Maç puanı ${matchRating.toFixed(1)}`}
                    className="w-8"
                  />
                )}
              </span>
            )}
            {player?.seasonRating && (
              <span className="flex items-center gap-1">
                Sezon
                <SeasonRatingBadge rating={player.seasonRating} />
              </span>
            )}
          </p>
        </div>
        <Link
          to={`/players/${entry.playerId}`}
          aria-label={`${entry.name} profili`}
          className="flex size-11 shrink-0 items-center justify-center rounded-md text-muted hover:bg-surface-2"
        >
          <ChevronRight className="size-5" />
        </Link>
        <button
          type="button"
          onClick={onClose}
          aria-label="Kapat"
          className="-mr-1 flex size-11 shrink-0 items-center justify-center rounded-md text-muted hover:bg-surface-2"
        >
          <X className="size-5" />
        </button>
      </div>
      {player ? (
        <dl className="flex flex-wrap gap-x-3 pb-0.5 pl-8 text-xs">
          {keyAttributes(player).map((a) => (
            <div key={a.key} className="flex gap-1">
              <dt className="text-muted">{a.label}</dt>
              <dd className={cn("font-semibold tabular-nums", attributeTone(a.value))}>
                {displayAttribute(a.value)}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="pb-0.5 pl-8 text-xs text-muted">
          {profile.error ? "Özellikler yüklenemedi." : "Özellikler yükleniyor…"}
        </p>
      )}
    </div>
  );
}

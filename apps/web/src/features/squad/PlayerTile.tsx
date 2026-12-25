import { POSITION_LABELS, type PlayerCondition, type PlayerPublic } from "@kagz/shared";
import { Star } from "lucide-react";
import { useContext } from "react";
import { LoanTag } from "@/features/squad/LoanTag";
import { NickTag } from "@/features/trolls/effects";
import { abilityBand, BAND_BG } from "@/lib/rating";
import { cn } from "@/lib/utils";
import { AvailabilityTags, isAvailable } from "./Availability";
import { fullName } from "./player-utils";
import { ConditionMeter } from "./PlayerStatus";
import { PortraitClub, portraitKit, usePortrait } from "./SquadPortrait";

/**
 * Telefonda kadro kartı (Burak onayı, 2026-12-25): oyuncunun yüzü, MY'si, mevkii ve kondisyonu.
 * Bütün ayrıntı (özellikler, potansiyel, form, moral, sözleşme) dokununca açılan pencerede. Kartın
 * tamamı dokunulabilir (isimdeki düğme kartı kaplar).
 */
export function PlayerTile({
  player,
  note,
  status,
  onOpen,
}: {
  player: PlayerPublic;
  /** İlk 11'deki görev vb. kısa not. */
  note?: string;
  /** Kondisyon (yalnızca kendi kulübünde). */
  status?: PlayerCondition;
  onOpen?: () => void;
}) {
  const club = useContext(PortraitClub);
  const { ref, url } = usePortrait(player.id, player.position, portraitKit(club));
  const band = abilityBand(player.currentAbility);
  return (
    <article
      aria-label={fullName(player)}
      className={cn(
        "relative flex h-full flex-col overflow-hidden rounded-xl border bg-surface has-[button:focus-visible]:ring-2 has-[button:focus-visible]:ring-home",
        band === 5 ? "border-amber-300/60" : "border-border",
      )}
    >
      <span
        ref={ref}
        aria-hidden
        className="relative flex aspect-[1/0.95] items-end justify-center overflow-hidden bg-linear-to-b from-[color-mix(in_srgb,var(--club-color,var(--color-home))_55%,var(--color-surface-2))] to-surface"
      >
        {url ? (
          <img
            src={url}
            alt=""
            className={cn(
              "h-full w-full object-cover object-top",
              !isAvailable(player) && "opacity-50 grayscale",
            )}
          />
        ) : (
          <span className="pb-3 font-display text-5xl font-bold text-white/20">
            {player.shirtNumber ?? player.lastName[0]}
          </span>
        )}
      </span>
      <span className="absolute top-1.5 left-1.5 flex flex-col items-center gap-0.5">
        <b
          aria-label={`MY ${player.currentAbility}`}
          className={cn(
            "rounded-md px-1.5 font-display text-lg leading-6 font-bold text-background tabular-nums",
            BAND_BG[band],
          )}
        >
          {player.currentAbility}
        </b>
        <span className="scene-text text-xs font-bold text-white">
          {POSITION_LABELS[player.position]}
        </span>
      </span>
      {band === 5 && (
        <Star
          role="img"
          aria-label="Yıldız oyuncu"
          className="absolute top-2 right-2 size-4 fill-current text-amber-300"
        />
      )}
      <div className="flex flex-1 flex-col gap-1 p-2">
        <h3 className="truncate font-sans text-sm leading-tight font-semibold">
          <button
            type="button"
            onClick={onOpen}
            aria-label={fullName(player)}
            className="outline-none after:absolute after:inset-0"
          >
            {player.lastName}
          </button>
          <NickTag playerId={player.id} />
        </h3>
        {note && <p className="line-clamp-2 text-[11px] leading-tight text-muted">{note}</p>}
        <AvailabilityTags player={player} compact />
        <LoanTag player={player} />
        {status && <ConditionMeter value={status.condition} className="mt-auto" wide />}
      </div>
    </article>
  );
}

import type { Club, PlayerPublic } from "@kagz/shared";
import { PlayerPhoto } from "@/features/squad/PlayerPhoto";

export function ProfilePortrait({ player }: { player: PlayerPublic; club: Club | undefined }) {
  return (
    <div aria-hidden className="profile-art">
      <span className="profile-number">{player.shirtNumber}</span>
      <span className="relative block w-full max-w-64 overflow-hidden rounded-xl">
        <PlayerPhoto player={player} />
      </span>
    </div>
  );
}

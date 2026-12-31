import type { PlayerPublic } from "@kagz/shared";
import atlas from "./portraits.png";

// Her kulüpte ardışık 25 forma numarasına farklı portreler ver.
// Numarasız oyuncular ve eski kayıtlarda da seçim sıralamadan bağımsız.
export function photoIndex(player: PlayerPublic) {
  const club = "clubId" in player && typeof player.clubId === "string" ? player.clubId : "";
  const key = player.shirtNumber == null ? player.id : club;
  let seed = 0;
  for (const c of key) seed = (seed * 31 + c.charCodeAt(0)) % 25;
  return (seed + (player.shirtNumber ?? 0) * 7) % 25;
}

export function PlayerPhoto({ player }: { player: PlayerPublic }) {
  const index = photoIndex(player);
  return (
    <span
      aria-hidden
      className="pointer-events-none relative grid aspect-square w-full shrink-0 place-items-center overflow-hidden"
    >
      <span>{player.shirtNumber ?? player.lastName[0]}</span>
      <img
        alt=""
        src={atlas}
        draggable={false}
        className="absolute max-w-none"
        style={{
          width: "510%",
          height: "510%",
          left: `-${1 + (index % 5) * 102}%`,
          top: `-${1 + Math.floor(index / 5) * 102}%`,
        }}
        onError={(event) => {
          event.currentTarget.style.visibility = "hidden";
        }}
      />
    </span>
  );
}

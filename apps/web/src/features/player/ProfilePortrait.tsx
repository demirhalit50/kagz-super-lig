import { RosterPhoto } from "@/features/squad/RosterPhoto";
import type { Club, PlayerPublic } from "@kagz/shared";
import { useEffect, useRef } from "react";
import { Shirt } from "lucide-react";
import type { Kit } from "@/features/goal3d/players";
import { portraitKit } from "@/features/squad/SquadPortrait";

export function ProfilePortrait({
  player,
  club,
}: {
  player: PlayerPublic;
  club: Club | undefined;
}) {
  if (player.portraitSlot === undefined) return <StudioPortrait player={player} club={club} />;
  return (
    <div aria-hidden className="profile-art">
      <div className="relative z-10 w-full">
        <RosterPhoto
          id={player.id}
          slot={player.portraitSlot}
          fallback={player.lastName.slice(0, 1)}
        />
      </div>
    </div>
  );
}

function StudioPortrait({ player, club }: { player: PlayerPublic; club: Club | undefined }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { id, position } = player;
  const kitKey = JSON.stringify(portraitKit(club));
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || typeof WebGL2RenderingContext === "undefined") return;
    const controller = new AbortController();
    void import("@/features/goal3d/squad-studio")
      .then(({ filmPortrait }) =>
        filmPortrait({ id, position, kit: JSON.parse(kitKey) as Kit }, canvas, controller.signal),
      )
      .catch(() => {
        /* Grafik desteği yoksa forma simgesi kalır. */
      });
    return () => controller.abort();
  }, [id, position, kitKey]);
  return (
    <div aria-hidden className="profile-art">
      <span className="profile-number">{player.shirtNumber}</span>
      <canvas key={id} ref={ref} width="400" height="400" />
      <Shirt className="size-16 text-white/40" strokeWidth={1.2} />
    </div>
  );
}

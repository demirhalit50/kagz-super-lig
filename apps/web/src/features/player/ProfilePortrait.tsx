import type { Club, PlayerPublic } from "@kagz/shared";
import { useEffect, useRef } from "react";
import { Shirt } from "lucide-react";

export function ProfilePortrait({
  player,
  club,
}: {
  player: PlayerPublic;
  club: Club | undefined;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { id, position } = player;
  const primary = club?.primaryColor ?? "#2369bc",
    secondary = club?.secondaryColor ?? "#ffffff";
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || typeof WebGL2RenderingContext === "undefined") return;
    const controller = new AbortController();
    void import("@/features/goal3d/squad-studio")
      .then(({ filmPortrait }) =>
        filmPortrait({ id, position, primary, secondary }, canvas, controller.signal),
      )
      .catch(() => {
        /* Grafik desteği yoksa forma simgesi kalır. */
      });
    return () => controller.abort();
  }, [id, position, primary, secondary]);
  return (
    <div aria-hidden className="profile-art">
      <span className="profile-number">{player.shirtNumber}</span>
      <canvas key={id} ref={ref} width="400" height="400" />
      <Shirt className="size-16 text-white/40" strokeWidth={1.2} />
    </div>
  );
}

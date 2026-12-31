import { Star } from "lucide-react";
import { abilityBand } from "@/lib/rating";
import { clubKits, type Club, type PlayerPublic, type Position } from "@kagz/shared";
import { fromDesign, kitCrestOf } from "@/features/goal3d/kit";
import type { Kit } from "@/features/goal3d/players";
import { createContext, useEffect, useRef, useState } from "react";

import { PlayerPhoto } from "./PlayerPhoto";
import { cn } from "@/lib/utils";

export const PortraitClub = createContext<Club | undefined>(undefined);
export function SquadPortrait({ player, hero = false }: { player: PlayerPublic; hero?: boolean }) {
  const pictureNode = (
    <span
      aria-hidden
      className={cn(
        "inline-flex shrink-0 items-start justify-center overflow-hidden align-middle",
        hero
          ? "absolute inset-y-0 right-0 w-[35%]"
          : "size-10 rounded-full border border-white/10 bg-linear-to-br from-home/30 to-surface-2 text-xs font-semibold text-muted",
      )}
    >
      <PlayerPhoto player={player} />
    </span>
  );
  if (hero || abilityBand(player.currentAbility) !== 5) return pictureNode;
  return (
    <span className="relative inline-flex shrink-0 rounded-full ring-1 ring-amber-300/60">
      {pictureNode}
      <span
        role="img"
        aria-label="Yıldız oyuncu"
        title="Mevcut yetenek 80 ve üzeri"
        className="absolute -right-1 -bottom-0.5 rounded-full bg-surface p-0.5 text-amber-300"
      >
        <Star aria-hidden className="size-3 fill-current" />
      </span>
    </span>
  );
}

/**
 * Oyuncunun 3D portresi: öğe ekrana yaklaşınca sıraya girer, hazır olunca resmin adresi döner.
 * WebGL yoksa adres hiç gelmez (yerine baş harfler ya da forma numarası gösterilir).
 */
export function usePortrait(id: string, position: Position, kit: Kit) {
  const kitKey = JSON.stringify(kit);
  const ref = useRef<HTMLSpanElement>(null);
  const [picture, setPicture] = useState<{ id: string; url: string }>();
  useEffect(() => {
    const node = ref.current;
    if (
      !node ||
      typeof WebGL2RenderingContext === "undefined" ||
      typeof IntersectionObserver === "undefined"
    )
      return;
    const ac = new AbortController();
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        observer.disconnect();
        void import("@/features/goal3d/squad-studio")
          .then(({ requestPortrait }) => {
            requestPortrait({ id, position, kit: JSON.parse(kitKey) as Kit }, ac.signal, (url) =>
              setPicture({ id, url }),
            );
          })
          .catch(() => {});
      },
      { rootMargin: "100px" },
    );
    observer.observe(node);
    return () => {
      observer.disconnect();
      ac.abort();
    };
  }, [id, position, kitKey]);
  return { ref, url: picture?.id === id ? picture.url : undefined };
}

/**
 * Portrede giyilen forma: kulübün iç saha forması (yüklenen görsel varsa renkleri ondan) ve göğüste
 * kulübün arması; kulüp yoksa varsayılan mavi.
 */
export function portraitKit(club: Club | undefined): Kit {
  if (!club) return { primary: "#2369bc", secondary: "#ffffff" };
  return { ...fromDesign(clubKits(club).home), crest: kitCrestOf(club) };
}

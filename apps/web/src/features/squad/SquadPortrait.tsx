import { RosterPhoto, RosterPhotos } from "./RosterPhoto";
import { Star } from "lucide-react";
import { abilityBand } from "@/lib/rating";
import { clubKits, type Club, type PlayerPublic, type Position } from "@kagz/shared";
import { fromDesign, kitCrestOf } from "@/features/goal3d/kit";
import type { Kit } from "@/features/goal3d/players";
import { createContext, useContext, useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

export const PortraitClub = createContext<Club | undefined>(undefined);
export function SquadPortrait({ player, hero = false }: { player: PlayerPublic; hero?: boolean }) {
  const club = useContext(PortraitClub);
  const photo = useContext(RosterPhotos).has(player.id) || player.portraitSlot !== undefined;
  const { ref, url } = usePortrait(player.id, player.position, portraitKit(club), !photo);
  const picture = url ? { id: player.id, url } : undefined;
  const { id } = player;
  const pictureNode = (
    <span
      aria-hidden
      ref={ref}
      className={cn(
        "inline-grid shrink-0 place-items-center overflow-hidden align-middle",
        hero
          ? "absolute inset-y-0 right-0 w-[35%]"
          : "size-10 rounded-full border border-white/10 bg-linear-to-br from-home/30 to-surface-2 text-xs font-semibold text-muted",
      )}
    >
      {photo ? (
        <RosterPhoto
          id={id}
          slot={player.portraitSlot}
          fallback={player.lastName.slice(0, 1)}
        />
      ) : picture?.id === id ? (
        <img
          alt=""
          className={
            hero
              ? "absolute bottom-0 h-full w-full object-cover object-top"
              : "size-full scale-125 object-cover object-top"
          }
          src={picture.url}
        />
      ) : hero ? (
        <span className="font-display text-6xl font-bold text-white/25">{player.shirtNumber}</span>
      ) : (
        player.firstName[0]! + player.lastName[0]!
      )}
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
export function usePortrait(id: string, position: Position, kit: Kit, enabled = true) {
  const kitKey = JSON.stringify(kit);
  const ref = useRef<HTMLSpanElement>(null);
  const [picture, setPicture] = useState<{ id: string; url: string }>();
  useEffect(() => {
    const node = ref.current;
    if (
      !enabled ||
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
  }, [id, position, kitKey, enabled]);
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

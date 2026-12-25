import { NEWS_KIND_LABELS, type Club, type NewsItem } from "@kagz/shared";
import { ChevronRight, Sparkles } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { ClubBadge } from "@/components/ClubBadge";
import { ScenePhoto } from "@/features/scene/ScenePhoto";
import { portraitKit, usePortrait } from "@/features/squad/SquadPortrait";
import { useClub } from "@/hooks/queries";
import { cn } from "@/lib/utils";
import { relativeTime } from "./NewsCard";

/** Haberin gazetedeki yeri: manşet, iki sütunlu resimli haber ya da resimsiz satır. */
export type StorySize = "lead" | "photo" | "line";

/** Gazete haberi. Başlığa dokununca metin açılır; açılan haber iki sütunu kaplar. */
export function NewsStory({
  item,
  size,
  clubs,
}: {
  item: NewsItem;
  size: StorySize;
  clubs: Map<string, Club>;
}) {
  const [open, setOpen] = useState(false);
  const club = item.clubIds.map((id) => clubs.get(id)).find((c) => !!c);
  const lead = size === "lead";
  const title = (
    <h3
      className={cn(
        "font-display leading-tight font-bold break-words",
        lead ? "text-3xl leading-[1.05] sm:text-4xl" : size === "photo" ? "text-lg" : "text-base",
        item.fake && "line-through opacity-70",
      )}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="min-h-11 text-left outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-home"
      >
        {item.title}
      </button>
    </h3>
  );
  const kind = (
    <span
      className={cn(
        "text-xs font-bold",
        lead ? "self-start bg-red-600 px-2 py-1 text-white" : "text-red-700",
      )}
    >
      {NEWS_KIND_LABELS[item.kind]}
    </span>
  );
  return (
    <li className={cn(size === "photo" && !open ? "col-span-1" : "col-span-2")}>
      <article
        aria-label={item.title}
        className={cn("flex h-full flex-col gap-2", size === "line" && "rule border-t pt-3")}
      >
        <div className="relative flex flex-col gap-1.5">
          {lead ? (
            <div className="relative isolate flex min-h-80 flex-col justify-between gap-3 overflow-hidden p-4 text-white">
              <ScenePhoto photo="celebration" color={club?.primaryColor ?? "#475569"} />
              {kind}
              <div className="scene-text">{title}</div>
            </div>
          ) : (
            <>
              {size === "photo" && club && <StoryPicture item={item} club={club} />}
              {kind}
              {size === "line" && club ? (
                <div className="flex items-start justify-between gap-3">
                  {title}
                  <ClubBadge club={club} size="md" />
                </div>
              ) : (
                title
              )}
            </>
          )}
        </div>
        {item.fake && (
          <p
            role="note"
            className="-rotate-1 self-start border-2 border-red-700 px-2 py-0.5 font-display text-sm font-bold text-red-700"
          >
            YALAN HABER{item.fake.authorName ? `, ${item.fake.authorName} yaptırdı` : " (anonim)"}
          </p>
        )}
        {open && <p className="text-base leading-relaxed whitespace-pre-line">{item.body}</p>}
        <p className="flex flex-wrap items-center gap-x-2 text-xs text-[var(--ink-soft)]">
          <time dateTime={item.publishedAt}>{relativeTime(item.publishedAt)}</time>
          {open && (
            <span className="inline-flex items-center gap-1">
              {item.source === "ai" && <Sparkles className="size-3.5" aria-hidden />}
              {item.author}
            </span>
          )}
          {open && item.fixtureId && (
            <Link
              to={`/matches/${item.fixtureId}`}
              className="ml-auto inline-flex min-h-11 items-center gap-0.5 text-sm font-semibold text-[var(--ink)] underline"
            >
              Maça git <ChevronRight className="size-4" aria-hidden />
            </Link>
          )}
        </p>
      </article>
    </li>
  );
}

/** Haberin resmi: konu olan oyuncunun yüzü; yoksa kulübün arması, kulübün renginde. */
function StoryPicture({ item, club }: { item: NewsItem; club: Club }) {
  const playerId = item.playerIds[0];
  return (
    <div
      className="flex h-28 items-center justify-center overflow-hidden"
      style={{ backgroundColor: club.primaryColor }}
      aria-hidden
    >
      {playerId ? (
        <PlayerPicture playerId={playerId} club={club} />
      ) : (
        <span className="scale-150">
          <ClubBadge club={club} size="lg" />
        </span>
      )}
    </div>
  );
}

function PlayerPicture({ playerId, club }: { playerId: string; club: Club }) {
  // Mevki portredeki formayı belirler (kaleci forması); oyuncu artık başka kulüpteyse saha oyuncusu.
  const player = useClub(club.id).data?.players.find((p) => p.id === playerId);
  const { ref, url } = usePortrait(playerId, player?.position ?? "CM", portraitKit(club));
  return (
    <span ref={ref} className="flex size-full items-center justify-center">
      {url ? (
        <img src={url} alt="" className="h-full w-36 object-cover object-top" />
      ) : (
        <span className="scale-150">
          <ClubBadge club={club} size="lg" />
        </span>
      )}
    </span>
  );
}

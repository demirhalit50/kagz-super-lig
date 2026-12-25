import type { Club, FeedPost } from "@kagz/shared";
import { Link } from "react-router";
import { ClubBadge } from "@/components/ClubBadge";
import { useFeed } from "@/hooks/queries";
import { cn } from "@/lib/utils";

/** Akıştaki son arkadaş yorumu (kendi yorumun ve bot hesaplar hariç). */
export function latestFriendComment(posts: readonly FeedPost[]) {
  return posts
    .flatMap((p) => p.comments)
    .filter((c) => !c.mine && c.author.type === "user")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
}

/** Ligdeki son arkadaş yorumu tek kutuda; dokununca sosyal akış açılır. Yorum yoksa çıkmaz. */
export function FriendComment({
  clubs,
  className,
}: {
  clubs: Map<string, Club>;
  className?: string;
}) {
  const feed = useFeed();
  const comment = latestFriendComment(feed.data?.pages.flatMap((p) => p.items) ?? []);
  if (!comment || comment.author.type !== "user") return null;
  const club = comment.author.clubId ? clubs.get(comment.author.clubId) : undefined;
  return (
    <Link
      to="/news?sekme=sosyal"
      aria-label={`Sosyal akış: ${comment.author.displayName} yorum yazdı`}
      className={cn(
        "flex min-h-16 items-center gap-3 rounded-2xl border border-border bg-surface p-3 hover:bg-surface-2",
        className,
      )}
    >
      {club && <ClubBadge club={club} size="md" />}
      <span className="min-w-0 flex-1 text-sm">
        <b className="block truncate font-semibold">{comment.author.displayName}</b>
        <span className="line-clamp-2 break-words opacity-75">“{comment.text}”</span>
      </span>
    </Link>
  );
}

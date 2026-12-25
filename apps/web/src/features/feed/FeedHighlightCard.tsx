import { feedPostPath, type Club } from "@kagz/shared";
import { Link } from "react-router";
import { useFeedHighlight } from "@/hooks/queries";
import { cn } from "@/lib/utils";
import { Avatar } from "./FeedPostCard";

/**
 * Ana sayfa ve gazete › Ligde konuşulan (GAME_DESIGN › Sosyal akış): son arkadaş yorumu; yorum yoksa
 * son paylaşım. Dokununca o paylaşım açılır; gösterecek bir şey yoksa kutu çıkmaz.
 */
export function FeedHighlightCard({
  clubs,
  className,
}: {
  clubs: Map<string, Club>;
  className?: string;
}) {
  const { data } = useFeedHighlight(true);
  if (!data?.post) return null;
  const { post, comment } = data;
  const friend = comment?.author.type === "user" ? comment.author : null;
  return (
    <Link
      to={feedPostPath(post.id)}
      aria-label="Ligde konuşulan paylaşımı aç"
      className={cn(
        "flex min-h-16 items-center gap-3 rounded-2xl border border-border bg-surface p-3 hover:bg-surface-2",
        className,
      )}
    >
      <Avatar author={friend ?? post.author} clubs={clubs} />
      <span className="min-w-0 flex-1 text-sm">
        <b className="block truncate font-semibold">
          {friend ? friend.displayName : post.author.name}
        </b>
        <span className="line-clamp-2 break-words opacity-75">
          {friend && comment ? `“${comment.text}”` : post.text}
        </span>
      </span>
    </Link>
  );
}

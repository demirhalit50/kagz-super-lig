import { feedPostPath, type Club } from "@kagz/shared";
import { ChevronRight, MessageCircle } from "lucide-react";
import { Link } from "react-router";
import { Card } from "@/components/ui/card";
import { relativeTime } from "@/features/news/NewsCard";
import { useFeedHighlight } from "@/hooks/queries";
import { Avatar } from "./FeedPostCard";

/**
 * Ana sayfa › Ligde konuşulan (GAME_DESIGN › Sosyal akış): son konuşulan paylaşım ve altındaki son
 * arkadaş yorumu. Dokununca o paylaşım açılır; gösterecek bir şey yoksa kart çıkmaz.
 */
export function FeedHighlightCard({ clubs }: { clubs: Map<string, Club> }) {
  const { data } = useFeedHighlight(true);
  if (!data?.post) return null;
  const { post, comment } = data;
  return (
    <Link to={feedPostPath(post.id)} aria-label="Ligde konuşulan paylaşımı aç">
      <Card className="flex flex-col gap-2 p-4 transition-colors hover:bg-surface-2">
        <span className="flex items-center gap-2">
          <span className="flex-1 font-display font-semibold">Ligde konuşulan</span>
          <span className="inline-flex items-center gap-1 text-xs text-muted tabular-nums">
            <MessageCircle className="size-4" aria-hidden />
            <span className="sr-only">Yorum sayısı: </span>
            {post.commentCount}
          </span>
          <ChevronRight className="size-5 text-muted" aria-hidden />
        </span>
        <span className="line-clamp-2 text-sm break-words text-muted">
          <b className="font-semibold text-foreground">{post.author.name}</b> {post.text}
        </span>
        {comment?.author.type === "user" && (
          <span className="flex items-start gap-2 rounded-lg bg-surface-2 p-2">
            <Avatar author={comment.author} clubs={clubs} small />
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline gap-1.5 text-sm">
                <b className="truncate font-semibold">{comment.author.displayName}</b>
                <time dateTime={comment.createdAt} className="shrink-0 text-xs text-muted">
                  {relativeTime(comment.createdAt)}
                </time>
              </span>
              <span className="line-clamp-2 text-sm break-words">{comment.text}</span>
            </span>
          </span>
        )}
      </Card>
    </Link>
  );
}

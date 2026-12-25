import {
  ADMIN_REASON_MAX,
  ADMIN_REASON_MIN,
  ApiRequestError,
  FEED_POST_KIND_LABELS,
  FEED_TEXT_MAX,
  type Club,
  type FeedAuthor,
  type FeedComment,
  type FeedPost,
  type FeedPostKind,
} from "@kagz/shared";
import { ChevronRight, Heart, MessageCircle, ShieldX, Sparkles, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { ClubBadge } from "@/components/ClubBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ActionSheet, fieldClass } from "@/features/admin/ActionSheet";
import { adminErrorMessage } from "@/features/admin/admin-errors";
import { relativeTime } from "@/features/news/NewsCard";
import { useFeedComment, useFeedLike, useFeedModeration, useFeedPost } from "@/hooks/queries";
import { cn } from "@/lib/utils";

const KIND_TONE: Record<FeedPostKind, string> = {
  match: "border-home/50 text-home",
  derby: "border-danger/50 text-danger",
  brawl: "border-danger/50 text-danger",
  transfer: "border-warning/50 text-warning",
  press: "border-border text-foreground",
  table: "border-away/50 text-away",
  record: "border-success/50 text-success",
  seasonGoal: "border-warning/50 text-warning",
};

type ClubMap = Map<string, Club>;

/** Hesabın ya da üyenin avatarı: kulübü varsa arması, yoksa emoji ya da baş harf. */
export function Avatar({
  author,
  clubs,
  small,
}: {
  author: FeedAuthor;
  clubs: ClubMap;
  small?: boolean;
}) {
  const club = author.clubId ? clubs.get(author.clubId) : undefined;
  const box = small ? "size-8 text-base" : "size-10 text-xl";
  if (club) {
    return (
      <span
        className={cn(
          "inline-flex shrink-0 items-center justify-center",
          small ? "h-8 w-10" : "h-10 w-12",
        )}
        aria-hidden
      >
        <ClubBadge club={club} size={small ? "sm" : "md"} />
      </span>
    );
  }
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full bg-surface-2",
        box,
      )}
    >
      {author.type === "account" ? author.avatar : author.displayName.slice(0, 1).toUpperCase()}
    </span>
  );
}

function AuthorLine({ author, at }: { author: FeedAuthor; at: string }) {
  return (
    <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 text-sm">
      <span className="truncate font-semibold">
        {author.type === "account" ? author.name : author.displayName}
      </span>
      {author.type === "account" ? (
        <span className="inline-flex items-center gap-0.5 truncate text-xs text-muted">
          @{author.handle}
          <Sparkles className="size-3" aria-label="yapay zeka hesabı" />
        </span>
      ) : (
        author.clubName && <span className="truncate text-xs text-muted">{author.clubName}</span>
      )}
      <span className="text-xs text-muted" aria-hidden>
        ·
      </span>
      <time dateTime={at} className="text-xs text-muted">
        {relativeTime(at)}
      </time>
    </div>
  );
}

const errorText = (e: unknown) =>
  e instanceof ApiRequestError
    ? e.code === "comment_too_fast"
      ? "Biraz yavaş kanka: art arda yorum için birkaç saniye bekle."
      : e.message
    : e
      ? "Bir şeyler ters gitti, tekrar dene."
      : null;

/** Admin: yorumu ya da paylaşımı gerekçeyle kaldır (işlem kaydına düşer). */
function RemoveSheet({
  what,
  text,
  pending,
  error,
  onSubmit,
  onClose,
}: {
  what: "yorum" | "paylaşım";
  text: string;
  pending: boolean;
  error: unknown;
  onSubmit: (reason: string) => void;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  return (
    <ActionSheet
      title={what === "yorum" ? "Yorumu kaldır" : "Paylaşımı kaldır"}
      submitLabel="Kaldır"
      submitting={pending}
      canSubmit={reason.trim().length >= ADMIN_REASON_MIN}
      error={adminErrorMessage(error)}
      onSubmit={() => onSubmit(reason.trim())}
      onClose={onClose}
    >
      <blockquote className="rounded-md border border-border bg-surface-2 p-2 text-sm break-words whitespace-pre-wrap">
        {text}
      </blockquote>
      {what === "paylaşım" && (
        <p className="text-xs text-muted">Yorumları ve beğenileriyle silinir, yeniden yazılmaz.</p>
      )}
      <label className="flex flex-col gap-1 text-sm">
        Gerekçe (zorunlu)
        <textarea
          className={cn(fieldClass, "min-h-20")}
          value={reason}
          maxLength={ADMIN_REASON_MAX}
          onChange={(e) => setReason(e.target.value)}
        />
        <span className="text-xs text-muted">
          En az {ADMIN_REASON_MIN} karakter; herkese açık kayda yazılır.
        </span>
      </label>
    </ActionSheet>
  );
}

function CommentItem({
  comment,
  clubs,
  isAdmin,
}: {
  comment: FeedComment;
  clubs: ClubMap;
  isAdmin: boolean;
}) {
  const { remove } = useFeedComment();
  const moderation = useFeedModeration();
  const [removing, setRemoving] = useState(false);
  const name = comment.author.type === "account" ? comment.author.name : comment.author.displayName;
  return (
    <li className="flex gap-2" aria-label={`${name} yorumu`}>
      <Avatar author={comment.author} clubs={clubs} small />
      <div className="min-w-0 flex-1">
        <AuthorLine author={comment.author} at={comment.createdAt} />
        <p className="text-sm break-words whitespace-pre-wrap">{comment.text}</p>
      </div>
      {comment.mine ? (
        <Button
          variant="ghost"
          size="icon"
          aria-label="Yorumumu sil"
          disabled={remove.isPending}
          onClick={() => remove.mutate(comment.id)}
          className="shrink-0 text-muted"
        >
          <Trash2 className="size-4" aria-hidden />
        </Button>
      ) : (
        isAdmin && (
          <Button
            variant="ghost"
            size="icon"
            aria-label={`${name} yorumunu kaldır`}
            onClick={() => setRemoving(true)}
            className="shrink-0 text-muted"
          >
            <ShieldX className="size-4" aria-hidden />
          </Button>
        )
      )}
      {removing && (
        <RemoveSheet
          what="yorum"
          text={comment.text}
          pending={moderation.comment.isPending}
          error={moderation.comment.error}
          onSubmit={(reason) =>
            moderation.comment.mutate(
              { commentId: comment.id, reason },
              { onSuccess: () => setRemoving(false) },
            )
          }
          onClose={() => setRemoving(false)}
        />
      )}
    </li>
  );
}

function Composer({ postId }: { postId: string }) {
  const { create } = useFeedComment();
  const [text, setText] = useState("");
  const trimmed = text.trim();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!trimmed || create.isPending) return;
    create.mutate({ postId, text: trimmed }, { onSuccess: () => setText("") });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-1.5">
      <textarea
        aria-label="Yorum yaz"
        placeholder="Yorumunu yaz…"
        value={text}
        maxLength={FEED_TEXT_MAX}
        rows={2}
        onChange={(e) => setText(e.target.value)}
        className="w-full rounded-md border border-border bg-background px-3 py-2 text-base placeholder:text-muted"
      />
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted tabular-nums" aria-live="polite">
          {text.length}/{FEED_TEXT_MAX}
        </span>
        <Button type="submit" className="h-11" disabled={!trimmed || create.isPending}>
          {create.isPending ? "Gönderiliyor…" : "Gönder"}
        </Button>
      </div>
      {create.error ? (
        <p role="alert" className="text-sm text-danger">
          {errorText(create.error)}
        </p>
      ) : null}
    </form>
  );
}

/** Açılmış yorumlar: bütün yorumlar ve yorum kutusu. */
function Thread({ post, clubs, isAdmin }: { post: FeedPost; clubs: ClubMap; isAdmin: boolean }) {
  const full = useFeedPost(post.id, true);
  const comments = full.data?.comments ?? post.comments;
  return (
    <div className="flex flex-col gap-3 border-t border-border pt-3">
      {full.isLoading && <p className="text-xs text-muted">Yorumlar yükleniyor…</p>}
      {comments.length > 0 && (
        <ul aria-label="Yorumlar" className="flex flex-col gap-3">
          {comments.map((c) => (
            <CommentItem key={c.id} comment={c} clubs={clubs} isAdmin={isAdmin} />
          ))}
        </ul>
      )}
      <Composer postId={post.id} />
    </div>
  );
}

/**
 * Sosyal akışta paylaşım kartı (X benzeri): hesap, metin, beğeni ve yorumlar. Akışta ilk iki yorum
 * görünür; yorum düğmesi bütün yorumları ve yorum kutusunu açar.
 */
export function FeedPostCard({
  post,
  clubs,
  isAdmin,
  defaultOpen = false,
}: {
  post: FeedPost;
  clubs: ClubMap;
  isAdmin: boolean;
  /** Bağlantıyla açılan paylaşımda yorumlar açık gelir. */
  defaultOpen?: boolean;
}) {
  const like = useFeedLike();
  const moderation = useFeedModeration();
  const [open, setOpen] = useState(defaultOpen);
  const [removing, setRemoving] = useState(false);
  return (
    <article
      aria-label={`${post.author.name} paylaşımı`}
      className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3"
    >
      <div className="flex gap-2.5">
        <Avatar author={post.author} clubs={clubs} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex items-start justify-between gap-2">
            <AuthorLine author={post.author} at={post.createdAt} />
            <Badge variant="outline" className={cn("shrink-0", KIND_TONE[post.kind])}>
              {FEED_POST_KIND_LABELS[post.kind]}
            </Badge>
          </div>
          <p className="text-[15px] leading-snug break-words whitespace-pre-wrap">{post.text}</p>
          <div className="-ml-2 flex flex-wrap items-center gap-1 text-sm text-muted">
            <button
              type="button"
              aria-expanded={open}
              aria-label={`Yorumlar (${post.commentCount})`}
              onClick={() => setOpen(!open)}
              className="inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-md px-2 hover:bg-surface-2"
            >
              <MessageCircle className="size-4" aria-hidden />
              <span className="tabular-nums">{post.commentCount}</span>
            </button>
            <button
              type="button"
              aria-pressed={post.likedByMe}
              aria-label={`Beğen (${post.likeCount})`}
              disabled={like.isPending}
              onClick={() => like.mutate({ postId: post.id, like: !post.likedByMe })}
              className={cn(
                "inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-md px-2 hover:bg-surface-2",
                post.likedByMe && "text-danger",
              )}
            >
              <Heart className={cn("size-4", post.likedByMe && "fill-current")} aria-hidden />
              <span className="tabular-nums">{post.likeCount}</span>
            </button>
            {post.fixtureId && (
              <Link
                to={`/matches/${post.fixtureId}`}
                className="inline-flex min-h-11 items-center gap-0.5 px-2 text-home"
              >
                Maça git <ChevronRight className="size-4" aria-hidden />
              </Link>
            )}
            {isAdmin && (
              <Button
                variant="ghost"
                size="icon"
                aria-label="Paylaşımı kaldır"
                onClick={() => setRemoving(true)}
                className="ml-auto text-muted"
              >
                <ShieldX className="size-4" aria-hidden />
              </Button>
            )}
          </div>
        </div>
      </div>

      {open ? (
        <Thread post={post} clubs={clubs} isAdmin={isAdmin} />
      ) : (
        post.comments.length > 0 && (
          <div className="flex flex-col gap-2 border-t border-border pt-2">
            <ul aria-label="İlk yorumlar" className="flex flex-col gap-2">
              {post.comments.map((c) => (
                <CommentItem key={c.id} comment={c} clubs={clubs} isAdmin={isAdmin} />
              ))}
            </ul>
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="min-h-11 self-start px-1 text-sm text-home"
            >
              {post.commentCount > post.comments.length
                ? `Tüm yorumlar (${post.commentCount})`
                : "Yorum yaz"}
            </button>
          </div>
        )
      )}
      {removing && (
        <RemoveSheet
          what="paylaşım"
          text={post.text}
          pending={moderation.post.isPending}
          error={moderation.post.error}
          onSubmit={(reason) =>
            moderation.post.mutate(
              { postId: post.id, reason },
              { onSuccess: () => setRemoving(false) },
            )
          }
          onClose={() => setRemoving(false)}
        />
      )}
    </article>
  );
}

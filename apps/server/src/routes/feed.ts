import {
  FEED_COMMENTS_MAX,
  FEED_PAGE_SIZE,
  FEED_PREVIEW_COMMENTS,
  contract,
  type FeedComment,
  type FeedLike,
  type FeedPost,
  type User,
} from "@kagz/shared";
import {
  and,
  arrayContains,
  asc,
  count,
  desc,
  eq,
  inArray,
  lte,
  max,
  ne,
  gt,
  isNotNull,
  sql,
} from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { fanClubId, resolveAccount, type FeedClub } from "../ai/feed-accounts";
import { writeAudit } from "../audit/audit";
import type { Db } from "../db/client";
import { clubs, feedComments, feedLikes, feedPosts, users } from "../db/schema";
import { HttpError, forbidden, notFound } from "../http/errors";
import { registerRoute } from "../http/route";
import { getSetting } from "../settings/service";
import {
  dropFeedCommentNotices,
  notifyFeedComment,
  refreshFeedCommentNotices,
} from "../social/feed-comment-notices";

type PostRow = typeof feedPosts.$inferSelect;
type CommentRow = Pick<
  typeof feedComments.$inferSelect,
  "id" | "postId" | "accountKey" | "userId" | "text" | "createdAt"
>;

/** Yorumların ve paylaşımların yazarlarını çözmek için gereken kulüp ve üye bilgisi. */
async function authorsOf(db: Db, accountKeys: (string | null)[], userIds: (string | null)[]) {
  const clubIds = [...new Set(accountKeys.map(fanClubId).filter((id): id is string => !!id))];
  const ids = [...new Set(userIds.filter((id): id is string => !!id))];
  const clubRows = clubIds.length
    ? await db
        .select({ id: clubs.id, name: clubs.name, shortName: clubs.shortName })
        .from(clubs)
        .where(inArray(clubs.id, clubIds))
    : [];
  const userRows = ids.length
    ? await db
        .select({
          id: users.id,
          displayName: users.displayName,
          clubId: clubs.id,
          clubName: clubs.name,
        })
        .from(users)
        .leftJoin(clubs, eq(clubs.ownerUserId, users.id))
        .where(inArray(users.id, ids))
    : [];
  return {
    clubs: new Map<string, FeedClub>(clubRows.map((c) => [c.id, c])),
    users: new Map(userRows.map((u) => [u.id, u])),
  };
}

function commentView(
  c: CommentRow,
  authors: Awaited<ReturnType<typeof authorsOf>>,
  me: User,
): FeedComment {
  const u = c.userId ? authors.users.get(c.userId) : undefined;
  return {
    id: c.id,
    postId: c.postId,
    author:
      c.userId !== null
        ? {
            type: "user",
            userId: c.userId,
            displayName: u?.displayName || "Üye",
            clubId: u?.clubId ?? null,
            clubName: u?.clubName ?? null,
          }
        : resolveAccount(c.accountKey ?? "", authors.clubs),
    text: c.text,
    createdAt: c.createdAt.toISOString(),
    mine: c.userId === me.id,
  };
}

/** Paylaşımların görünümü: beğeni ve yorum sayıları, ilk `commentLimit` yorum (en eskiden). */
async function postViews(
  db: Db,
  posts: PostRow[],
  me: User,
  commentLimit: number,
): Promise<FeedPost[]> {
  if (posts.length === 0) return [];
  const ids = posts.map((p) => p.id);
  const likeCounts = await db
    .select({ postId: feedLikes.postId, n: count() })
    .from(feedLikes)
    .where(inArray(feedLikes.postId, ids))
    .groupBy(feedLikes.postId);
  const liked = await db
    .select({ postId: feedLikes.postId })
    .from(feedLikes)
    .where(and(inArray(feedLikes.postId, ids), eq(feedLikes.userId, me.id)));
  const commentCounts = await db
    .select({ postId: feedComments.postId, n: count() })
    .from(feedComments)
    .where(inArray(feedComments.postId, ids))
    .groupBy(feedComments.postId);
  const ranked = db
    .select({
      id: feedComments.id,
      postId: feedComments.postId,
      accountKey: feedComments.accountKey,
      userId: feedComments.userId,
      text: feedComments.text,
      createdAt: feedComments.createdAt,
      rn: sql<number>`row_number() over (partition by ${feedComments.postId} order by ${feedComments.createdAt}, ${feedComments.id})`.as(
        "rn",
      ),
    })
    .from(feedComments)
    .where(inArray(feedComments.postId, ids))
    .as("ranked");
  const comments = await db
    .select()
    .from(ranked)
    .where(lte(ranked.rn, commentLimit))
    .orderBy(asc(ranked.createdAt), asc(ranked.id));
  const authors = await authorsOf(
    db,
    [...posts.map((p) => p.accountKey), ...comments.map((c) => c.accountKey)],
    comments.map((c) => c.userId),
  );
  const likes = new Map(likeCounts.map((l) => [l.postId, l.n]));
  const mine = new Set(liked.map((l) => l.postId));
  const counts = new Map(commentCounts.map((c) => [c.postId, c.n]));
  return posts.map((p) => ({
    id: p.id,
    kind: p.kind,
    author: resolveAccount(p.accountKey, authors.clubs),
    text: p.text,
    createdAt: p.createdAt.toISOString(),
    fixtureId: p.fixtureId,
    clubIds: p.clubIds,
    likeCount: likes.get(p.id) ?? 0,
    likedByMe: mine.has(p.id),
    commentCount: counts.get(p.id) ?? 0,
    comments: comments.filter((c) => c.postId === p.id).map((c) => commentView(c, authors, me)),
  }));
}

async function postOr404(db: Db, postId: string): Promise<PostRow> {
  const [post] = await db.select().from(feedPosts).where(eq(feedPosts.id, postId));
  if (!post) throw notFound("Paylaşım");
  return post;
}

async function likeState(db: Db, postId: string, userId: string): Promise<FeedLike> {
  const [row] = await db
    .select({
      n: count(),
      mine: sql<boolean>`coalesce(bool_or(${feedLikes.userId} = ${userId}), false)`,
    })
    .from(feedLikes)
    .where(eq(feedLikes.postId, postId));
  return { likeCount: row?.n ?? 0, likedByMe: row?.mine ?? false };
}

/**
 * Sosyal akış (GAME_DESIGN › Sosyal akış; shared `feed.ts`). Paylaşımları ve hesap yorumlarını
 * `ai/feed.ts` yazar; burada okuma, üyelerin beğeni ve yorumları, adminin kaldırması.
 */
export function feedRoutes(app: FastifyInstance, { db, now }: AppDeps) {
  const clock = () => now?.() ?? new Date();

  registerRoute(app, contract.listFeed, async ({ query, user }) => {
    const rows = await db
      .select()
      .from(feedPosts)
      .where(
        and(
          query.kind === undefined ? undefined : eq(feedPosts.kind, query.kind),
          query.clubId === undefined ? undefined : arrayContains(feedPosts.clubIds, [query.clubId]),
          // Satır karşılaştırması (haber akışıyla aynı): imleç bulunamazsa sayfa boş gelir.
          query.cursor === undefined
            ? undefined
            : sql`(${feedPosts.createdAt}, ${feedPosts.id}) < (select p.created_at, p.id from feed_posts p where p.id = ${query.cursor})`,
        ),
      )
      .orderBy(desc(feedPosts.createdAt), desc(feedPosts.id))
      .limit(FEED_PAGE_SIZE + 1);
    const page = rows.slice(0, FEED_PAGE_SIZE);
    return {
      items: await postViews(db, page, user!, FEED_PREVIEW_COMMENTS),
      nextCursor: rows.length > FEED_PAGE_SIZE ? page.at(-1)!.id : null,
    };
  });

  registerRoute(app, contract.getFeedHighlight, async ({ user }) => {
    const days = await getSetting(db, "feed.highlightDays");
    const since = new Date(clock().getTime() - days * 86_400_000);
    const [comment] = await db
      .select()
      .from(feedComments)
      .where(
        and(
          isNotNull(feedComments.userId),
          ne(feedComments.userId, user!.id),
          gt(feedComments.createdAt, since),
        ),
      )
      .orderBy(desc(feedComments.createdAt), desc(feedComments.id))
      .limit(1);
    const [post] = await db
      .select()
      .from(feedPosts)
      .where(comment ? eq(feedPosts.id, comment.postId) : gt(feedPosts.createdAt, since))
      .orderBy(desc(feedPosts.createdAt), desc(feedPosts.id))
      .limit(1);
    if (!post) return { post: null, comment: null };
    const [view] = await postViews(db, [post], user!, 0);
    return {
      post: view!,
      comment: comment
        ? commentView(comment, await authorsOf(db, [], [comment.userId]), user!)
        : null,
    };
  });

  registerRoute(app, contract.getFeedPost, async ({ params, user }) => {
    const post = await postOr404(db, params.postId);
    const [view] = await postViews(db, [post], user!, FEED_COMMENTS_MAX);
    return view!;
  });

  registerRoute(app, contract.createFeedComment, async ({ params, body, user }) => {
    const me = user!;
    await postOr404(db, params.postId);
    const t = clock();
    const cooldown = await getSetting(db, "feed.commentCooldownSeconds");
    const [last] = await db
      .select({ at: max(feedComments.createdAt) })
      .from(feedComments)
      .where(eq(feedComments.userId, me.id));
    if (last?.at && t.getTime() - last.at.getTime() < cooldown * 1000) {
      throw new HttpError(
        429,
        "comment_too_fast",
        "Biraz yavaş kanka: art arda yorum için birkaç saniye bekle",
      );
    }
    const row = await db.transaction(async (transaction) => {
      const tx = transaction as unknown as Db;
      // Aynı paylaşımın yorumları sırayla yazılır: bildirimler tek mesajda birleşir.
      const [post] = await tx
        .select()
        .from(feedPosts)
        .where(eq(feedPosts.id, params.postId))
        .for("update");
      if (!post) throw notFound("Paylaşım");
      const [created] = await tx
        .insert(feedComments)
        .values({ postId: post.id, userId: me.id, text: body.text, createdAt: t })
        .returning();
      await notifyFeedComment(tx, post, me.id, t);
      return created!;
    });
    const authors = await authorsOf(db, [], [me.id]);
    return commentView(row, authors, me);
  });

  registerRoute(app, contract.deleteFeedComment, async ({ params, user }) => {
    const [comment] = await db
      .select({ userId: feedComments.userId })
      .from(feedComments)
      .where(eq(feedComments.id, params.commentId));
    if (!comment) throw notFound("Yorum");
    if (comment.userId !== user!.id) throw forbidden("Yalnızca kendi yorumunu silebilirsin");
    await db.transaction(async (transaction) => {
      const tx = transaction as unknown as Db;
      const [gone] = await tx
        .delete(feedComments)
        .where(eq(feedComments.id, params.commentId))
        .returning({ postId: feedComments.postId });
      if (gone) await refreshFeedCommentNotices(tx, gone.postId);
    });
    return { ok: true as const };
  });

  registerRoute(app, contract.likeFeedPost, async ({ params, user }) => {
    await postOr404(db, params.postId);
    await db
      .insert(feedLikes)
      .values({ postId: params.postId, userId: user!.id, createdAt: clock() })
      .onConflictDoNothing();
    return likeState(db, params.postId, user!.id);
  });

  registerRoute(app, contract.unlikeFeedPost, async ({ params, user }) => {
    await postOr404(db, params.postId);
    await db
      .delete(feedLikes)
      .where(and(eq(feedLikes.postId, params.postId), eq(feedLikes.userId, user!.id)));
    return likeState(db, params.postId, user!.id);
  });

  registerRoute(app, contract.removeFeedComment, async ({ params, body, user }) => {
    await db.transaction(async (transaction) => {
      const tx = transaction as unknown as Db;
      const [comment] = await tx
        .delete(feedComments)
        .where(eq(feedComments.id, params.commentId))
        .returning();
      if (!comment) throw notFound("Yorum");
      await refreshFeedCommentNotices(tx, comment.postId);
      await writeAudit(tx, {
        actor: user,
        action: "feed.comment.remove",
        target: comment.id,
        before: {
          postId: comment.postId,
          author: comment.userId ?? comment.accountKey,
          text: comment.text,
        },
        after: { removed: true, reason: body.reason },
      });
    });
    return { ok: true as const };
  });

  registerRoute(app, contract.removeFeedPost, async ({ params, body, user }) => {
    await db.transaction(async (transaction) => {
      const tx = transaction as unknown as Db;
      // Yorumlar ve beğeniler yabancı anahtarla birlikte silinir; iş kaydı (`ai_news`) kalır,
      // paylaşım yeniden yazılmaz.
      const [post] = await tx.delete(feedPosts).where(eq(feedPosts.id, params.postId)).returning();
      if (!post) throw notFound("Paylaşım");
      await dropFeedCommentNotices(tx, post.id);
      await writeAudit(tx, {
        actor: user,
        action: "feed.post.remove",
        target: post.id,
        before: { kind: post.kind, author: post.accountKey, text: post.text },
        after: { removed: true, reason: body.reason },
      });
    });
    return { ok: true as const };
  });
}

import { feedPostPath } from "@kagz/shared";
import { and, asc, eq, inArray, isNotNull, isNull, like } from "drizzle-orm";
import { fanClubId } from "../ai/feed-accounts";
import type { Db } from "../db/client";
import { clubs, feedComments, feedPosts, inboxMessages, users } from "../db/schema";
import { getSetting } from "../settings/service";

/**
 * Sosyal akışta yorum bildirimi (GAME_DESIGN › Sosyal akış › Yorum bildirimi). Mesaj kutusuna
 * yazılır; telefona `push/notify.ts` gönderir (tür tercihi, saatlik sınır ve sessiz saat orada).
 *
 * Kişi başına paylaşım başına en çok bir mesaj durur. `feed.commentNotifyMinutes` içinde gelen
 * yorum aynı mesajı günceller (telefona ikinci bildirim gitmez); sonra gelen yorum eskisinin yerine
 * yeni mesaj yazar (yeniden bildirilir). Anahtar `feedComment:<paylaşım>:<ms>`: sondaki, kişinin
 * henüz görmediği ilk yorumun zamanıdır; o andan beri yazanlar sayılır.
 */

type PostRow = typeof feedPosts.$inferSelect;

export interface MemberComment {
  userId: string;
  name: string;
  text: string;
  createdAt: Date;
}

const prefix = (postId: string) => `feedComment:${postId}:`;
const keyOf = (postId: string, since: Date) => `${prefix(postId)}${since.getTime()}`;
const sinceOf = (key: string) => new Date(Number(key.slice(key.lastIndexOf(":") + 1)));
const ofPost = (postId: string) =>
  and(eq(inboxMessages.topic, "feedComment"), like(inboxMessages.key, `${prefix(postId)}%`));

/** Yorumun kilit ekranında görünen kısa hali (emoji ortadan bölünmez). */
export function previewText(text: string, maxChars: number): string {
  const chars = [...text.replace(/\s+/g, " ").trim()];
  return chars.length > maxChars
    ? `${chars
        .slice(0, maxChars - 1)
        .join("")
        .trimEnd()}…`
    : chars.join("");
}

/**
 * Kişiye yazılacak başlık ve metin: `since`'ten beri yazan başka üyeler (en son yazan önde) ve son
 * yorum. Kimse kalmadıysa null. `comments` eskiden yeniye.
 */
export function commentNotice(
  comments: readonly MemberComment[],
  opts: { userId: string; since: Date; ownClub: boolean; previewChars: number },
): { title: string; body: string } | null {
  const fresh = comments.filter((c) => c.userId !== opts.userId && c.createdAt >= opts.since);
  const last = fresh.at(-1);
  if (!last) return null;
  const others = new Set(fresh.map((c) => c.userId)).size - 1;
  const who = others > 0 ? `${last.name} ve ${others} kişi` : last.name;
  return {
    title: `${opts.ownClub ? "Kulübünle ilgili paylaşıma" : "Yorum yazdığın paylaşıma"} ${who} yazdı`,
    body: `“${previewText(last.text, opts.previewChars)}”`,
  };
}

async function memberComments(tx: Db, postId: string): Promise<MemberComment[]> {
  const rows = await tx
    .select({
      userId: users.id,
      name: users.displayName,
      text: feedComments.text,
      createdAt: feedComments.createdAt,
    })
    .from(feedComments)
    .innerJoin(users, eq(users.id, feedComments.userId))
    .where(eq(feedComments.postId, postId))
    .orderBy(asc(feedComments.createdAt), asc(feedComments.id));
  return rows.map((r) => ({ ...r, name: r.name || "Üye" }));
}

/** Paylaşımın "sahibi" sayılan menajerler: taraftar hesabının kulübü ve ilgili kulüpler. */
async function ownersOf(
  tx: Db,
  post: Pick<PostRow, "accountKey" | "clubIds">,
): Promise<Set<string>> {
  const maxClubs = await getSetting(tx, "feed.commentNotifyMaxClubs");
  const fan = fanClubId(post.accountKey);
  const ids = [
    ...new Set([...(fan ? [fan] : []), ...(post.clubIds.length <= maxClubs ? post.clubIds : [])]),
  ];
  if (ids.length === 0) return new Set();
  const rows = await tx
    .select({ userId: clubs.ownerUserId })
    .from(clubs)
    .where(and(inArray(clubs.id, ids), eq(clubs.isBot, false), isNotNull(clubs.ownerUserId)));
  return new Set(rows.map((r) => r.userId!));
}

/** Yorum yazıldıktan sonra, aynı işlemde (paylaşım satırı kilitliyken) çağrılır. */
export async function notifyFeedComment(
  tx: Db,
  post: PostRow,
  authorId: string,
  at: Date,
): Promise<void> {
  // Yazan paylaşımı zaten gördü: bekleyen mesajı okunmuş olur.
  await tx
    .update(inboxMessages)
    .set({ readAt: at })
    .where(and(eq(inboxMessages.userId, authorId), ofPost(post.id), isNull(inboxMessages.readAt)));
  const comments = await memberComments(tx, post.id);
  const owners = await ownersOf(tx, post);
  const recipients = new Set([...owners, ...comments.map((c) => c.userId)]);
  recipients.delete(authorId);
  if (recipients.size === 0) return;
  const windowMs = (await getSetting(tx, "feed.commentNotifyMinutes")) * 60_000;
  const previewChars = await getSetting(tx, "feed.commentPreviewChars");
  const existing = new Map(
    (await tx.select().from(inboxMessages).where(ofPost(post.id))).map((m) => [m.userId, m]),
  );
  for (const userId of recipients) {
    const old = existing.get(userId);
    const since = old && !old.readAt ? sinceOf(old.key) : at;
    const notice = commentNotice(comments, {
      userId,
      since,
      ownClub: owners.has(userId),
      previewChars,
    });
    if (!notice) continue;
    const key = keyOf(post.id, since);
    if (old && at.getTime() - old.createdAt.getTime() < windowMs) {
      await tx
        .update(inboxMessages)
        .set({ ...notice, key, readAt: null })
        .where(eq(inboxMessages.id, old.id));
      continue;
    }
    if (old) await tx.delete(inboxMessages).where(eq(inboxMessages.id, old.id));
    await tx.insert(inboxMessages).values({
      userId,
      topic: "feedComment",
      key,
      ...notice,
      path: feedPostPath(post.id),
      createdAt: at,
    });
  }
}

/** Yorum silinince ya da kaldırılınca: mesajlar kalan yorumlardan yeniden yazılır, boşalan silinir. */
export async function refreshFeedCommentNotices(tx: Db, postId: string): Promise<void> {
  const [post] = await tx.select().from(feedPosts).where(eq(feedPosts.id, postId)).for("update");
  if (!post) return;
  const messages = await tx.select().from(inboxMessages).where(ofPost(postId));
  if (messages.length === 0) return;
  const comments = await memberComments(tx, postId);
  const owners = await ownersOf(tx, post);
  const previewChars = await getSetting(tx, "feed.commentPreviewChars");
  for (const m of messages) {
    const notice = commentNotice(comments, {
      userId: m.userId,
      since: sinceOf(m.key),
      ownClub: owners.has(m.userId),
      previewChars,
    });
    if (notice) await tx.update(inboxMessages).set(notice).where(eq(inboxMessages.id, m.id));
    else await tx.delete(inboxMessages).where(eq(inboxMessages.id, m.id));
  }
}

/** Paylaşım kaldırılınca bildirimleri de gider. */
export async function dropFeedCommentNotices(tx: Db, postId: string): Promise<void> {
  await tx.delete(inboxMessages).where(ofPost(postId));
}

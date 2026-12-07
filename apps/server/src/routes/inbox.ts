import { contract, INBOX_LIMIT, type Inbox } from "@kagz/shared";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import type { Db } from "../db/client";
import { inboxMessages } from "../db/schema";
import { registerRoute } from "../http/route";

/**
 * Mesaj kutusu (GAME_DESIGN › Teknik notlar › Mesaj kutusu; shared `inbox.ts`). Mesajları
 * `mail/notifications.ts › queueEmails` yazar; burada yalnızca kişinin kendi kutusu okunur ve
 * okundu işaretlenir (kişinin kendi verisi: işlem kaydı yok).
 */

async function unreadOf(db: Db, userId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(inboxMessages)
    .where(and(eq(inboxMessages.userId, userId), isNull(inboxMessages.readAt)));
  return row?.n ?? 0;
}

export async function inboxOf(db: Db, userId: string): Promise<Inbox> {
  const rows = await db
    .select()
    .from(inboxMessages)
    .where(eq(inboxMessages.userId, userId))
    .orderBy(desc(inboxMessages.createdAt), desc(inboxMessages.id))
    .limit(INBOX_LIMIT);
  return {
    messages: rows.map((r) => ({
      id: String(r.id),
      topic: r.topic,
      title: r.title,
      body: r.body,
      path: r.path,
      createdAt: r.createdAt.toISOString(),
      read: r.readAt !== null,
    })),
    unread: await unreadOf(db, userId),
  };
}

export function inboxRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db } = deps;
  const clock = () => deps.now?.() ?? new Date();

  registerRoute(app, contract.getInbox, async ({ user }) => inboxOf(db, user!.id));

  registerRoute(app, contract.getInboxUnread, async ({ user }) => ({
    unread: await unreadOf(db, user!.id),
  }));

  registerRoute(app, contract.markInboxRead, async ({ body, user }) => {
    const mine = and(eq(inboxMessages.userId, user!.id), isNull(inboxMessages.readAt));
    await db
      .update(inboxMessages)
      .set({ readAt: clock() })
      .where(body.ids ? and(mine, inArray(inboxMessages.id, body.ids.map(Number))) : mine);
    return inboxOf(db, user!.id);
  });
}

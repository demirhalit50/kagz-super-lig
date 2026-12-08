import { randomInt } from "node:crypto";
import { contract, INBOX_LIMIT, type Inbox } from "@kagz/shared";
import { and, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import type { Db } from "../db/client";
import { clubs, inboxMessages } from "../db/schema";
import { trollReplies } from "../db/schema-social";
import { badRequest, notFound } from "../http/errors";
import { registerRoute } from "../http/route";
import { getSetting } from "../settings/service";

/**
 * Mesaj kutusu (GAME_DESIGN › Teknik notlar › Mesaj kutusu; shared `inbox.ts`). Mesajları
 * `mail/notifications.ts › queueEmails` yazar; burada yalnızca kişinin kendi kutusu okunur ve
 * okundu işaretlenir (kişinin kendi verisi: işlem kaydı yok).
 *
 * Troll botun mesajlarına (`topic: "troll"`) `trollBot.rules.replyDays` gün içinde bir kez cevap
 * yazılır; cevabın haber olup olmayacağı yazılırken `replyPublishChance` ile belirlenir ve kişiye
 * söylenmez (haberi `ai/troll-bot.ts` yazar).
 */

async function unreadOf(db: Db, userId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(inboxMessages)
    .where(and(eq(inboxMessages.userId, userId), isNull(inboxMessages.readAt)));
  return row?.n ?? 0;
}

export async function inboxOf(db: Db, userId: string, now: Date): Promise<Inbox> {
  const rows = await db
    .select({ message: inboxMessages, reply: trollReplies.text })
    .from(inboxMessages)
    .leftJoin(trollReplies, eq(trollReplies.inboxMessageId, inboxMessages.id))
    .where(eq(inboxMessages.userId, userId))
    .orderBy(desc(inboxMessages.createdAt), desc(inboxMessages.id))
    .limit(INBOX_LIMIT);
  const { replyDays } = await getSetting(db, "trollBot.rules");
  const replySince = now.getTime() - replyDays * 86_400_000;
  return {
    messages: rows.map(({ message: r, reply }) => ({
      id: String(r.id),
      topic: r.topic,
      title: r.title,
      body: r.body,
      path: r.path,
      createdAt: r.createdAt.toISOString(),
      read: r.readAt !== null,
      ...(r.topic === "troll"
        ? { replyable: reply === null && r.createdAt.getTime() >= replySince, reply }
        : {}),
    })),
    unread: await unreadOf(db, userId),
  };
}

export function inboxRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db } = deps;
  const clock = () => deps.now?.() ?? new Date();

  registerRoute(app, contract.getInbox, async ({ user }) => inboxOf(db, user!.id, clock()));

  registerRoute(app, contract.getInboxUnread, async ({ user }) => ({
    unread: await unreadOf(db, user!.id),
  }));

  registerRoute(app, contract.markInboxRead, async ({ body, user }) => {
    const mine = and(eq(inboxMessages.userId, user!.id), isNull(inboxMessages.readAt));
    await db
      .update(inboxMessages)
      .set({ readAt: clock() })
      .where(body.ids ? and(mine, inArray(inboxMessages.id, body.ids.map(Number))) : mine);
    return inboxOf(db, user!.id, clock());
  });

  // Mesaj sil (kişinin kendi verisi: işlem kaydı yok). Troll cevabı mesajla birlikte silinir.
  registerRoute(app, contract.deleteInbox, async ({ body, user }) => {
    const mine = eq(inboxMessages.userId, user!.id);
    await db
      .delete(inboxMessages)
      .where(
        body.ids
          ? and(mine, inArray(inboxMessages.id, body.ids.map(Number)))
          : and(mine, isNotNull(inboxMessages.readAt)),
      );
    return inboxOf(db, user!.id, clock());
  });

  registerRoute(app, contract.replyInbox, async ({ params, body, user }) => {
    const now = clock();
    const rules = await getSetting(db, "trollBot.rules");
    await db.transaction(async (tx) => {
      const [message] = await tx
        .select()
        .from(inboxMessages)
        .where(
          and(
            eq(inboxMessages.id, Number(params.id)),
            eq(inboxMessages.userId, user!.id),
            eq(inboxMessages.topic, "troll"),
          ),
        );
      if (!message) throw notFound("Mesaj");
      if (message.createdAt.getTime() < now.getTime() - rules.replyDays * 86_400_000) {
        throw badRequest("Bu mesaja cevap yazma süresi geçti");
      }
      const [club] = await tx
        .select({ id: clubs.id })
        .from(clubs)
        .where(eq(clubs.ownerUserId, user!.id))
        .limit(1);
      const inserted = await tx
        .insert(trollReplies)
        .values({
          inboxMessageId: message.id,
          userId: user!.id,
          clubId: club?.id ?? null,
          text: body.text,
          publish: randomInt(1_000_000) < rules.replyPublishChance * 1_000_000,
          createdAt: now,
        })
        .onConflictDoNothing()
        .returning({ id: trollReplies.inboxMessageId });
      if (inserted.length === 0) throw badRequest("Bu mesaja zaten cevap yazdın");
      await tx
        .update(inboxMessages)
        .set({ readAt: now })
        .where(and(eq(inboxMessages.id, message.id), isNull(inboxMessages.readAt)));
    });
    return inboxOf(db, user!.id, now);
  });
}

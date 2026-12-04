import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { writeAudit } from "../audit/audit";
import { news } from "../db/schema";
import type { Db } from "../db/client";
import { registerRoute } from "../http/route";
import { queueAnnouncement } from "../mail/notifications";

/**
 * Admin duyurusu (GAME_DESIGN › Duyurular): haber akışında herkese "Duyuru" olarak, "Lig yönetimi"
 * imzasıyla görünür, e-postayla da gider (GAME_DESIGN › Teknik notlar › E-posta). İşlem kaydı
 * `news.announce` (başlık; metin haberin kendisinde).
 */
export function announcementRoutes(app: FastifyInstance, { db, now }: AppDeps) {
  registerRoute(app, contract.adminCreateAnnouncement, async ({ body, user }) =>
    db.transaction(async (tx) => {
      const [row] = await tx
        .insert(news)
        .values({
          kind: "announcement",
          title: body.title,
          body: body.body,
          author: "Lig yönetimi",
          source: "system",
          createdAt: now?.() ?? new Date(),
        })
        .returning();
      // E-postayla da gider (tercihi açık olanlara; maç günü işi gönderir).
      await queueAnnouncement(tx as unknown as Db, {
        newsId: row!.id,
        title: row!.title,
        body: row!.body,
      });
      await writeAudit(tx, {
        actor: user,
        action: "news.announce",
        target: row!.id,
        after: { title: row!.title },
      });
      return {
        id: row!.id,
        kind: row!.kind,
        title: row!.title,
        body: row!.body,
        publishedAt: row!.createdAt.toISOString(),
        author: row!.author,
        source: row!.source,
        fixtureId: row!.fixtureId,
        clubIds: row!.clubIds,
        playerIds: row!.playerIds,
      };
    }),
  );
}

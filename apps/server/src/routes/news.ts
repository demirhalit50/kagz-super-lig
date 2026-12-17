import { NEWS_PAGE_SIZE, contract } from "@kagz/shared";
import { and, arrayContains, desc, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { news } from "../db/schema";
import { registerRoute } from "../http/route";
import { withFakeNewsStamps } from "../social/trolls";

export function newsRoutes(app: FastifyInstance, { db, now }: AppDeps) {
  /**
   * Lig haber akışı (lig üyelerine açık): en yeniden eskiye, imleçli sayfalama. `cursor` bir önceki
   * sayfanın son haberidir; `clubId` ("Kulübüm"), `kind` ve `fixtureId` (maç sayfası) ile süzülür. Sistem haberleri (büyük
   * anlar) ve yapay zeka spikerin yazdıkları (`source: "ai"`, bkz. `ai/news.ts`) aynı tablodadır.
   */
  registerRoute(app, contract.listNews, async ({ query }) => {
    const rows = await db
      .select()
      .from(news)
      .where(
        and(
          query.kind === undefined ? undefined : eq(news.kind, query.kind),
          query.clubId === undefined ? undefined : arrayContains(news.clubIds, [query.clubId]),
          query.fixtureId === undefined ? undefined : eq(news.fixtureId, query.fixtureId),
          // Satır karşılaştırması: aynı anda düşen haberlerde sıra id ile kesinleşir. İmleç
          // bulunamazsa alt sorgu boş döner ve sayfa boş gelir.
          query.cursor === undefined
            ? undefined
            : sql`(${news.createdAt}, ${news.id}) < (select n.created_at, n.id from news n where n.id = ${query.cursor})`,
        ),
      )
      .orderBy(desc(news.createdAt), desc(news.id))
      .limit(NEWS_PAGE_SIZE + 1);
    const page = rows.slice(0, NEWS_PAGE_SIZE);
    return {
      // Yalan haber (kara market trolü) açıklanınca damgası eklenir (Halit'in sunucu işi).
      items: await withFakeNewsStamps(
        db,
        page.map((r) => ({
          id: r.id,
          kind: r.kind,
          title: r.title,
          body: r.body,
          publishedAt: r.createdAt.toISOString(),
          author: r.author,
          source: r.source,
          fixtureId: r.fixtureId,
          clubIds: r.clubIds,
          playerIds: r.playerIds,
        })),
        now?.() ?? new Date(),
      ),
      nextCursor: rows.length > NEWS_PAGE_SIZE ? page.at(-1)!.id : null,
    };
  });
}

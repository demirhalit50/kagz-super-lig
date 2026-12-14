import { IdSchema, contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { HttpError, badRequest, notFound, unauthorized } from "../http/errors";
import { API_PREFIX, registerRoute } from "../http/route";
import type { LiveRooms } from "../live/rooms";
import { getLiveRound } from "../live/round";
import { getLiveScout } from "../live/scout";
import { getLiveTactic, submitLiveTactic } from "../live/tactic";

/**
 * Canlı maç (sözleşme: shared `live.ts`).
 * - Akış: `GET /api/matches/:fixtureId/live` (SSE; her mesaj `data:` satırında bir `LiveMessage`).
 *   Lig üyelerine açık; maçın menajeri olmayan seyircidir.
 * - Hız: `POST /api/matches/:fixtureId/live/speed` (yalnızca maçın iki menajeri).
 * - Canlı taktik: `GET` / `POST /api/matches/:fixtureId/live/tactic` (yalnızca maçın iki menajeri;
 *   `live/tactic.ts`).
 * - Maç içi danışman: `GET /api/matches/:fixtureId/live/scout` (yalnızca maçın iki menajeri;
 *   `live/scout.ts`).
 * - Diğer maçlar ve canlı puan durumu: `GET /api/matches/:fixtureId/live/round` (lig üyelerine
 *   açık; `live/round.ts`).
 */
export function liveRoutes(app: FastifyInstance, { db, now: clock }: AppDeps, rooms: LiveRooms) {
  const now = clock ?? (() => new Date());
  // Yol shared `liveStreamPath` ile aynıdır (o fonksiyon id'yi kodladığı için burada elle yazılır).
  app.get(`${API_PREFIX}/matches/:fixtureId/live`, async (req, reply) => {
    if (!req.user) throw unauthorized();
    const id = IdSchema.safeParse((req.params as { fixtureId?: unknown }).fixtureId);
    if (!id.success) throw badRequest("Geçersiz maç");
    const room = await rooms.open(id.data);
    if (room === "not_found") throw notFound("Maç");
    if (room === "not_live") throw new HttpError(409, "match_not_live", "Maç canlı değil");

    // Bağlantı açık kalır: Fastify yanıtı bırakır, satırlar doğrudan yazılır. CORS başlıkları
    // (onRequest kancasında eklenenler) elle taşınır.
    reply.hijack();
    const raw = reply.raw;
    const headers: Record<string, string | number | string[]> = {};
    for (const [name, value] of Object.entries(reply.getHeaders())) {
      if (value !== undefined) headers[name] = value;
    }
    raw.writeHead(200, {
      ...headers,
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      // nginx yanıtı biriktirmesin.
      "X-Accel-Buffering": "no",
    });
    const unsubscribe = rooms.subscribe(room, rooms.roleOf(room, req.user), {
      send: (chunk) => {
        if (!raw.writableEnded) raw.write(chunk);
      },
      close: () => {
        if (!raw.writableEnded) raw.end();
      },
    });
    req.raw.on("close", unsubscribe);
  });

  registerRoute(app, contract.liveSpeed, async ({ params, body, user }) => {
    if (!user) throw unauthorized();
    return rooms.speed(params.fixtureId, user, body.action);
  });

  registerRoute(app, contract.getLiveTactic, async ({ params, user }) => {
    if (!user) throw unauthorized();
    return getLiveTactic(rooms, db, params.fixtureId, user);
  });

  registerRoute(app, contract.liveTactic, async ({ params, body, user }) => {
    if (!user) throw unauthorized();
    return submitLiveTactic(rooms, db, params.fixtureId, user, body);
  });

  registerRoute(app, contract.getLiveScout, async ({ params, user }) => {
    if (!user) throw unauthorized();
    return getLiveScout(rooms, db, params.fixtureId, user);
  });

  registerRoute(app, contract.getLiveRound, async ({ params, user }) => {
    if (!user) throw unauthorized();
    return getLiveRound(db, params.fixtureId, now());
  });
}

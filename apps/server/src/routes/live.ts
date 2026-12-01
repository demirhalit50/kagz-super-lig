import { IdSchema, contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { HttpError, badRequest, notFound, unauthorized } from "../http/errors";
import { API_PREFIX, registerRoute } from "../http/route";
import type { LiveRooms } from "../live/rooms";

/**
 * Canlı maç (sözleşme: shared `live.ts`).
 * - Akış: `GET /api/matches/:fixtureId/live` (SSE; her mesaj `data:` satırında bir `LiveMessage`).
 *   Lig üyelerine açık; maçın menajeri olmayan seyircidir.
 * - Hız: `POST /api/matches/:fixtureId/live/speed` (yalnızca maçın iki menajeri).
 */
export function liveRoutes(app: FastifyInstance, _deps: AppDeps, rooms: LiveRooms) {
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
}

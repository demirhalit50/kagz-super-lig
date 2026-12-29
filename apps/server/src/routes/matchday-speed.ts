import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { registerRoute } from "../http/route";
import { listMatchdaySpeeds, setMatchdaySpeed, setTournamentSpeed } from "../live/matchday-speed";
import type { LiveRooms } from "../live/rooms";

/**
 * Adminin maç günü hızı (GAME_DESIGN › Maç izleme kuralları › Admin'in maç günü hızı). Kurallar
 * `live/matchday-speed.ts`'te; işlem kaydı orada aynı transaction'da yazılır, yayındaki maçlar
 * canlı odalarda hemen yeni hıza geçer.
 */
export function matchdaySpeedRoutes(app: FastifyInstance, { db, now }: AppDeps, rooms: LiveRooms) {
  registerRoute(app, contract.adminGetMatchdaySpeeds, async () => listMatchdaySpeeds(db));

  registerRoute(app, contract.adminSetMatchdaySpeed, async ({ params, body, user }) =>
    setMatchdaySpeed(db, rooms, user, params.day, body.speed, now?.() ?? new Date()),
  );

  registerRoute(app, contract.adminSetTournamentSpeed, async ({ params, body, user }) =>
    setTournamentSpeed(db, rooms, user, params.tournamentId, body.speed),
  );
}

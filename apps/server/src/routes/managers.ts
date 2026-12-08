import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { registerRoute } from "../http/route";
import { headToHead, listManagers, managerProfile, matchHeadToHead } from "../league/managers";

/**
 * Menajer sayfası ve ikili geçmiş (GAME_DESIGN › Menajer sayfası ve ikili geçmiş): bütün lig
 * üyelerine açık; hesap `league/managers.ts`'te.
 */
export function managerRoutes(app: FastifyInstance, { db }: AppDeps) {
  registerRoute(app, contract.listManagers, async () => listManagers(db));
  registerRoute(app, contract.getManager, async ({ params }) => managerProfile(db, params.userId));
  registerRoute(app, contract.getHeadToHead, async ({ params }) =>
    headToHead(db, params.userId, params.opponentUserId),
  );
  registerRoute(app, contract.getMatchHeadToHead, async ({ params }) =>
    matchHeadToHead(db, params.fixtureId),
  );
}

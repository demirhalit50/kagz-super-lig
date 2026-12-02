import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { registerRoute } from "../http/route";
import { cupState } from "../league/cup";

/** Lig kupası (GAME_DESIGN › Lig kupası): girişli herkese açık. */
export function cupRoutes(app: FastifyInstance, { db }: AppDeps) {
  registerRoute(app, contract.getCup, async ({ query }) => cupState(db, query.season));
}

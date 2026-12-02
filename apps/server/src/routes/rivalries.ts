import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { registerRoute } from "../http/route";
import { rivalries } from "../league/derby";

/** Derbiler ve gerginlikler (GAME_DESIGN › Derbiler): girişli herkese açık. */
export function rivalryRoutes(app: FastifyInstance, { db }: AppDeps) {
  registerRoute(app, contract.listRivalries, async () => rivalries(db));
}

import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { registerRoute } from "../http/route";
import { leagueRecordsOverview } from "../social/league-records";

/** Lig rekorları (GAME_DESIGN › Lig rekorları). */
export function leagueRecordsRoutes(app: FastifyInstance, { db }: AppDeps) {
  registerRoute(app, contract.getLeagueRecords, async () => leagueRecordsOverview(db));
}

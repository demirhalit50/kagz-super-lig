import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { registerRoute } from "../http/route";
import { playerTeamOfWeekCount, teamOfWeekOverview } from "../social/team-of-week";

/** Haftanın 11'i (GAME_DESIGN › Haftanın 11'i ve ayın menajeri). */
export function teamOfWeekRoutes(app: FastifyInstance, { db }: AppDeps) {
  registerRoute(app, contract.getTeamOfWeek, async () => teamOfWeekOverview(db));
  registerRoute(app, contract.getPlayerTeamOfWeekCount, async ({ params }) => ({
    playerId: params.playerId,
    count: await playerTeamOfWeekCount(db, params.playerId),
  }));
}

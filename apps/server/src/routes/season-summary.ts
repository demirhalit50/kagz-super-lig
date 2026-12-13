import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { registerRoute } from "../http/route";
import { seasonSummaries } from "../social/season-summary";

/** Sezon özeti kartları (GAME_DESIGN › Sezon özeti kartı); hesap `social/season-summary.ts`. */
export function seasonSummaryRoutes(app: FastifyInstance, { db, now }: AppDeps) {
  registerRoute(app, contract.getSeasonSummaries, async ({ params }) =>
    seasonSummaries(db, params.userId, now?.() ?? new Date()),
  );
}

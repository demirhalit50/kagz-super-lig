import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { registerRoute } from "../http/route";
import { seasonAwards, voteAward } from "../league/awards";

/** Sezon sonu ödülleri (GAME_DESIGN › Sezon sonu ödülleri): girişli herkes görür ve oy verir. */
export function awardRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db } = deps;
  const clock = () => deps.now?.() ?? new Date();

  registerRoute(app, contract.getSeasonAwards, async ({ query, user }) =>
    seasonAwards(db, user, query.season),
  );

  registerRoute(app, contract.voteAward, async ({ body, user }) => {
    await voteAward(db, user!, body, clock());
    return seasonAwards(db, user, body.season);
  });
}

import { contract } from "@kagz/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { clubs } from "../db/schema";
import { forbidden, notFound } from "../http/errors";
import { registerRoute } from "../http/route";
import { seasonGoalsOf, setSeasonGoal } from "../league/season-goals";

/**
 * Sezon hedefi (GAME_DESIGN › Sezon hedefi): hedefler ve ilerleme bütün lig üyelerine açık; hedefi
 * yalnızca kulübün sahibi seçer. Hesap `league/season-goals.ts`'te.
 */
export function seasonGoalRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db } = deps;
  const clock = () => deps.now?.() ?? new Date();

  registerRoute(app, contract.getSeasonGoals, async ({ query, user }) =>
    seasonGoalsOf(db, user, query.season, clock()),
  );

  registerRoute(app, contract.setSeasonGoal, async ({ params, body, user }) => {
    const [club] = await db.select({ id: clubs.id }).from(clubs).where(eq(clubs.id, params.clubId));
    if (!club) throw notFound("Kulüp");
    if (!user || user.clubId !== params.clubId) {
      throw forbidden("Sezon hedefini yalnızca kulübün sahibi seçer");
    }
    return setSeasonGoal(db, user, params.clubId, body, clock());
  });
}

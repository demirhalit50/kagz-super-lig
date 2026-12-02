import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { registerRoute } from "../http/route";
import { goalOfWeekOverview, voteGoalOfWeek } from "../social/goal-of-week";

/** Haftanın golü uçları (GAME_DESIGN › Haftanın golü). Oy sayıları kapanışa kadar gizli. */
export function goalOfWeekRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db } = deps;
  const clock = () => deps.now?.() ?? new Date();

  /** Maçları bitmiş son hafta (açık ya da kapanmış) ve sezonun kazananları. */
  registerRoute(app, contract.getGoalOfWeek, async ({ user }) => goalOfWeekOverview(db, user));

  /** Oy ver ya da değiştir (misafir dahil her üye; kendi takımının golüne değil). */
  registerRoute(app, contract.voteGoalOfWeek, async ({ body, user }) =>
    voteGoalOfWeek(db, user!, body, clock()),
  );
}

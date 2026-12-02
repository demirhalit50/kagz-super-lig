import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { forbidden } from "../http/errors";
import { registerRoute } from "../http/route";
import { answerPress, pressConference } from "../league/press";

/** Basın toplantısı uçları (GAME_DESIGN › Basın toplantısı); yalnızca kulübün sahibi. */
export function pressRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db } = deps;
  const clock = () => deps.now?.() ?? new Date();
  const ownerOnly = (clubId: string, userClubId: string | null | undefined) => {
    if (userClubId !== clubId) throw forbidden("Basın toplantısı yalnızca kulübün sahibine açık");
  };

  registerRoute(app, contract.getPressConference, async ({ params, user }) => {
    ownerOnly(params.clubId, user?.clubId);
    return pressConference(db, params.clubId, clock());
  });

  registerRoute(app, contract.answerPressQuestion, async ({ params, body, user }) => {
    ownerOnly(params.clubId, user?.clubId);
    return answerPress(db, params.clubId, body, clock());
  });
}

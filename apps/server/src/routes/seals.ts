import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { registerRoute } from "../http/route";
import { listSeals, sealOf } from "../league/seal";

/**
 * Zincirleme kayıt: günlerin mühürleri ve kayıt özetleri (lig üyelerine açık; GAME_DESIGN › Admin
 * paneli ve güven › Zincirleme kayıt). Yalnızca özetler döner; kayıtların kendisi gönderilmez.
 */
export function sealRoutes(app: FastifyInstance, { db }: AppDeps) {
  registerRoute(app, contract.listSeals, async () => listSeals(db));
  registerRoute(app, contract.getSeal, async ({ params }) => sealOf(db, params.day));
}

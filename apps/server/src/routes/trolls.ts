import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { registerRoute } from "../http/route";
import {
  activeTrollEffects,
  adminListTrolls,
  adminRemoveTroll,
  buyDefense,
  placeTroll,
  trollShop,
} from "../social/trolls";

/** Kara market: trol ve savunma (GAME_DESIGN › İddia ve kara market). Yalnızca görünüş. */
export function trollsRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db } = deps;
  const clock = () => deps.now?.() ?? new Date();

  registerRoute(app, contract.getTrollShop, async ({ user }) => trollShop(db, user!, clock()));
  registerRoute(app, contract.placeTroll, async ({ body, user }) =>
    placeTroll(db, user!, body, clock()),
  );
  registerRoute(app, contract.buyDefense, async ({ params, user }) =>
    buyDefense(db, user!, params.kind, clock()),
  );
  registerRoute(app, contract.listActiveTrolls, async () => activeTrollEffects(db, clock()));
  registerRoute(app, contract.adminListTrolls, async ({ user }) =>
    adminListTrolls(db, user!, clock()),
  );
  registerRoute(app, contract.adminRemoveTroll, async ({ params, body, user }) => {
    await adminRemoveTroll(db, user!, params.trollId, body.reason, clock());
    return { ok: true as const };
  });
}

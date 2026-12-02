import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { registerRoute } from "../http/route";
import {
  adminClearBanner,
  buyCosmetic,
  cosmeticShop,
  listClubLooks,
  saveLook,
} from "../social/cosmetics";

/** Kara market: kozmetik (GAME_DESIGN › İddia ve kara market). Jetonla alınır, oyuna etkisi yok. */
export function cosmeticsRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db } = deps;
  const clock = () => deps.now?.() ?? new Date();

  registerRoute(app, contract.getCosmeticShop, async ({ user }) =>
    cosmeticShop(db, user!, clock()),
  );
  registerRoute(app, contract.buyCosmetic, async ({ params, user }) =>
    buyCosmetic(db, user!, params.itemId, clock()),
  );
  registerRoute(app, contract.saveLook, async ({ body, user }) =>
    saveLook(db, user!, body, clock()),
  );
  registerRoute(app, contract.listClubLooks, async () => listClubLooks(db));
  registerRoute(app, contract.adminClearBanner, async ({ params, body, user }) => {
    await adminClearBanner(db, user!, params.userId, body.reason, clock());
    return { ok: true as const };
  });
}

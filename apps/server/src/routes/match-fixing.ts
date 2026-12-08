import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { registerRoute } from "../http/route";
import { matchFixingCases } from "../social/match-fixing";
import { matchFixingDetail } from "../social/match-fixing-detail";
import { clearMatchFixing, penalizeMatchFixing } from "../social/match-fixing-penalty";

/**
 * Şike tespiti uçları (GAME_DESIGN › Admin paneli ve güven › Şike tespiti; kurallar
 * `social/match-fixing.ts`). Puanlar ve bültenler yalnızca admin uçlarından döner.
 */
export function matchFixingRoutes(app: FastifyInstance, { db, now }: AppDeps) {
  const clock = () => now?.() ?? new Date();

  registerRoute(app, contract.adminListMatchFixing, async ({ user }) =>
    matchFixingCases(db, user!),
  );

  registerRoute(app, contract.adminGetMatchFixing, async ({ params, user }) =>
    matchFixingDetail(db, params.fixtureId, user!),
  );

  registerRoute(app, contract.adminPenalizeMatchFixing, async ({ params, body, user }) =>
    penalizeMatchFixing(db, params.fixtureId, body, user!, clock()),
  );

  registerRoute(app, contract.adminClearMatchFixing, async ({ params, body, user }) => {
    await clearMatchFixing(db, params.fixtureId, body, user!);
    return matchFixingDetail(db, params.fixtureId, user!);
  });
}

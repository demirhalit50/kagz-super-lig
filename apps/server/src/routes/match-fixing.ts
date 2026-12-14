import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { registerRoute } from "../http/route";
import { matchFixingCases } from "../social/match-fixing";
import {
  claimedFixtures,
  createMatchFixingClaim,
  decideMatchFixingClaim,
  fixtureClaims,
  myMatchFixingClaims,
} from "../social/match-fixing-claims";
import { matchFixingDetail } from "../social/match-fixing-detail";
import { clearMatchFixing, penalizeMatchFixing } from "../social/match-fixing-penalty";
import { fixtureSimulation, requestMatchFixingSimulation } from "../social/match-fixing-simulation";

/**
 * Şike tespiti uçları (GAME_DESIGN › Admin paneli ve güven › Şike tespiti; kurallar
 * `social/match-fixing.ts`). Puanlar ve bültenler yalnızca admin uçlarından döner.
 */
export function matchFixingRoutes(app: FastifyInstance, { db, now }: AppDeps) {
  const clock = () => now?.() ?? new Date();

  registerRoute(app, contract.adminListMatchFixing, async ({ user }) =>
    matchFixingCases(db, user!, await claimedFixtures(db)),
  );

  const detail = async (fixtureId: string, user: { id: string }) =>
    matchFixingDetail(db, fixtureId, user, {
      claims: await fixtureClaims(db, fixtureId),
      simulation: await fixtureSimulation(db, fixtureId),
    });

  registerRoute(app, contract.adminGetMatchFixing, async ({ params, user }) =>
    detail(params.fixtureId, user!),
  );

  registerRoute(app, contract.adminSimulateMatchFixing, async ({ params, user }) =>
    requestMatchFixingSimulation(db, params.fixtureId, user!, clock()),
  );

  registerRoute(app, contract.getMyMatchFixingClaims, async ({ user }) =>
    myMatchFixingClaims(db, user!),
  );

  registerRoute(app, contract.createMatchFixingClaim, async ({ params, body, user }) =>
    createMatchFixingClaim(db, params.fixtureId, body, user!, clock()),
  );

  registerRoute(app, contract.adminDecideMatchFixingClaim, async ({ params, body, user }) =>
    decideMatchFixingClaim(db, params.claimId, body, user!, clock()),
  );

  registerRoute(app, contract.adminPenalizeMatchFixing, async ({ params, body, user }) =>
    penalizeMatchFixing(db, params.fixtureId, body, user!, clock()),
  );

  registerRoute(app, contract.adminClearMatchFixing, async ({ params, body, user }) => {
    await clearMatchFixing(db, params.fixtureId, body, user!, clock());
    return detail(params.fixtureId, user!);
  });
}

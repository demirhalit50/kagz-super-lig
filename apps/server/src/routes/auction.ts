import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { registerRoute } from "../http/route";
import { auctionState } from "../league/auction";
import { viewerPotentialView } from "../league/scouting";

export function auctionRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db } = deps;
  /**
   * Transfer dönemi (lig üyelerine açık): açık olan, yoksa sıradaki ya da son biten dönem; havuz ve
   * soran kulübün para / kadro durumu. Teklif verme ayrı uçtadır (`placeBid`).
   */
  registerRoute(app, contract.getAuction, async ({ user }) => {
    const clubId = user?.clubId ?? null;
    return auctionState(
      db,
      clubId,
      await viewerPotentialView(db, clubId),
      deps.now?.() ?? new Date(),
    );
  });
}

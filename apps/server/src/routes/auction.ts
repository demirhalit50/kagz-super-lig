import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { forbidden } from "../http/errors";
import { registerRoute } from "../http/route";
import { auctionState, placeBid } from "../league/auction";
import { viewerPotentialView } from "../league/scouting";

export function auctionRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db } = deps;
  const clock = () => deps.now?.() ?? new Date();

  /**
   * Transfer dönemi (lig üyelerine açık): açık olan, yoksa sıradaki ya da son biten dönem; havuz ve
   * soran kulübün para / kadro durumu.
   */
  registerRoute(app, contract.getAuction, async ({ user }) => {
    const clubId = user?.clubId ?? null;
    return auctionState(db, clubId, await viewerPotentialView(db, clubId), clock());
  });

  /** Teklif ver (yalnızca kulübü olan kullanıcı). Hatalar 409 `BID_ERROR_CODES`. */
  registerRoute(app, contract.placeBid, async ({ params, body, user }) => {
    const clubId = user?.clubId;
    if (!clubId) throw forbidden("Teklif vermek için bir kulübün olmalı");
    return placeBid(db, {
      clubId,
      lotId: params.lotId,
      amount: body.amount,
      view: await viewerPotentialView(db, clubId),
      now: clock(),
    });
  });
}

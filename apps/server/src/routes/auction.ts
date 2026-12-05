import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { forbidden } from "../http/errors";
import { registerRoute } from "../http/route";
import { auctionState, listPlayer, placeBid, unlistPlayer } from "../league/auction";
import { releasePlayer, renewContract, sellPlayer } from "../league/contracts";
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

  const assertOwner = (userClubId: string | null | undefined, clubId: string) => {
    if (userClubId !== clubId) throw forbidden("Bu işlemi yalnızca kulübün sahibi yapabilir");
  };

  /** Kendi oyuncunu sıradaki / açık transfer dönemine koy. Hatalar 409 `LISTING_ERROR_CODES`. */
  registerRoute(app, contract.listPlayer, async ({ params, user }) => {
    assertOwner(user?.clubId, params.clubId);
    return {
      lot: await listPlayer(db, {
        clubId: params.clubId,
        playerId: params.playerId,
        view: await viewerPotentialView(db, params.clubId),
        now: clock(),
      }),
    };
  });

  /** Havuza konan oyuncuyu geri al (yalnızca dönem açılmadan önce). */
  registerRoute(app, contract.unlistPlayer, async ({ params, user }) => {
    assertOwner(user?.clubId, params.clubId);
    await unlistPlayer(db, params.clubId, params.playerId);
    return { ok: true as const };
  });

  /** Sözleşme yenile (son sezonunda). Hatalar 409 `SQUAD_CONTRACT_ERROR_CODES`. */
  registerRoute(app, contract.renewContract, async ({ params, user }) => {
    assertOwner(user?.clubId, params.clubId);
    return renewContract(db, params.clubId, params.playerId);
  });

  /** Oyuncuyu serbest bırak (tazminat: kalan sözleşmenin yarısı). */
  registerRoute(app, contract.releasePlayer, async ({ params, user }) => {
    assertOwner(user?.clubId, params.clubId);
    return releasePlayer(db, params.clubId, params.playerId, clock());
  });

  /** Oyuncuyu lige direkt sat (taban fiyatın %75'i). Hatalar 409 `SQUAD_CONTRACT_ERROR_CODES`. */
  registerRoute(app, contract.sellPlayer, async ({ params, user }) => {
    assertOwner(user?.clubId, params.clubId);
    return sellPlayer(db, params.clubId, params.playerId, clock());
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

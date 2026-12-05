import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { forbidden } from "../http/errors";
import { registerRoute } from "../http/route";
import { viewerPotentialView } from "../league/scouting";
import { acceptTrade, closeTrade, clubTrades, proposeTrade, tradeBoard } from "../league/trades";

/** Takas ve doğrudan satış uçları (GAME_DESIGN › Takas ve doğrudan satış; shared `trade.ts`). */
export function tradeRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db } = deps;
  const clock = () => deps.now?.() ?? new Date();

  const assertOwner = (userClubId: string | null | undefined, clubId: string) => {
    if (userClubId !== clubId)
      throw forbidden("Takas tekliflerini yalnızca kulübün sahibi yönetir");
  };

  /** Kulübün gelen ve giden teklifleri (yalnızca sahibine). */
  registerRoute(app, contract.listClubTrades, async ({ params, user }) => {
    assertOwner(user?.clubId, params.clubId);
    return clubTrades(db, params.clubId, await viewerPotentialView(db, params.clubId), clock());
  });

  /** Teklif hazırlama ekranı: iki A takımı ve taban fiyatlar. */
  registerRoute(app, contract.getTradeBoard, async ({ params, user }) => {
    assertOwner(user?.clubId, params.clubId);
    return tradeBoard(db, {
      clubId: params.clubId,
      partnerClubId: params.partnerClubId,
      view: await viewerPotentialView(db, params.clubId),
      now: clock(),
    });
  });

  /** Teklif gönder. 409 `TRADE_ERROR_CODES`. */
  registerRoute(app, contract.proposeTrade, async ({ params, body, user }) => {
    assertOwner(user?.clubId, params.clubId);
    return proposeTrade(db, {
      clubId: params.clubId,
      body,
      view: await viewerPotentialView(db, params.clubId),
      now: clock(),
    });
  });

  /** Gelen teklifi kabul et: takas hemen gerçekleşir. */
  registerRoute(app, contract.acceptTrade, async ({ params, user }) => {
    assertOwner(user?.clubId, params.clubId);
    return acceptTrade(db, {
      clubId: params.clubId,
      tradeId: params.tradeId,
      view: await viewerPotentialView(db, params.clubId),
      now: clock(),
    });
  });

  for (const [ep, action] of [
    [contract.rejectTrade, "reject"],
    [contract.withdrawTrade, "withdraw"],
  ] as const) {
    registerRoute(app, ep, async ({ params, user }) => {
      assertOwner(user?.clubId, params.clubId);
      return closeTrade(db, {
        clubId: params.clubId,
        tradeId: params.tradeId,
        action,
        view: await viewerPotentialView(db, params.clubId),
        now: clock(),
      });
    });
  }
}

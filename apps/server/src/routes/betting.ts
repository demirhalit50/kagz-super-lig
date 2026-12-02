import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { registerRoute } from "../http/route";
import { bettingBoard, getWallet, listCoupons, placeCoupon } from "../social/betting";
import { listLiveBets, liveBoard, placeLiveBet } from "../social/live-betting";

/**
 * Jeton cüzdanı ve maç öncesi iddia (GAME_DESIGN › İddia ve kara market). Jeton hiçbir uçtan
 * satın alınamaz ve kulüp bütçesine aktarılamaz.
 */
export function bettingRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db } = deps;
  const clock = () => deps.now?.() ?? new Date();

  registerRoute(app, contract.getWallet, async ({ user }) => getWallet(db, user!, clock()));
  registerRoute(app, contract.getBettingBoard, async ({ user }) =>
    bettingBoard(db, user!, clock()),
  );
  registerRoute(app, contract.listCoupons, async ({ user }) => listCoupons(db, user!));
  registerRoute(app, contract.placeCoupon, async ({ body, user }) =>
    placeCoupon(db, user!, body, clock()),
  );

  // Canlı iddia (tekli, maç sırasında).
  registerRoute(app, contract.getLiveBoard, async ({ user }) => liveBoard(db, user!, clock()));
  registerRoute(app, contract.listLiveBets, async ({ user }) => listLiveBets(db, user!));
  registerRoute(app, contract.placeLiveBet, async ({ body, user }) =>
    placeLiveBet(db, user!, body, clock()),
  );
}

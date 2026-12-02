import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { forbidden } from "../http/errors";
import { registerRoute } from "../http/route";
import {
  clubCoach,
  coachAuctionState,
  fireCoach,
  listCoaches,
  placeCoachBid,
} from "../league/coaches";

/** Antrenör uçları (GAME_DESIGN › Antrenör). */
export function coachRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db } = deps;
  const clock = () => deps.now?.() ?? new Date();

  const assertOwner = (userClubId: string | null | undefined, clubId: string) => {
    if (userClubId !== clubId) throw forbidden("Bu işlemi yalnızca kulübün sahibi yapabilir");
  };

  /** Bütün kulüplerin antrenörleri: ad, yaş, özellikler (maaş ve sözleşme yok). */
  registerRoute(app, contract.listCoaches, async () => listCoaches(db));

  /** Kulübün antrenörü ve sözleşmesi (yalnızca sahibine). */
  registerRoute(app, contract.getClubCoach, async ({ params, user }) => {
    assertOwner(user?.clubId, params.clubId);
    return clubCoach(db, params.clubId);
  });

  /** Antrenörü kov (tazminat: kalan sözleşmenin yarısı). Hatalar 409 `FIRE_COACH_ERROR_CODES`. */
  registerRoute(app, contract.fireCoach, async ({ params, user }) => {
    assertOwner(user?.clubId, params.clubId);
    return fireCoach(db, { clubId: params.clubId, actor: user!, now: clock() });
  });

  /** Antrenör havuzu: yaz dönemiyle açılır; para durumu oyuncu açık artırmasıyla ortaktır. */
  registerRoute(app, contract.getCoachAuction, async ({ user }) =>
    coachAuctionState(db, user?.clubId ?? null, clock()),
  );

  /** Antrenöre teklif (yalnızca kulübü olan kullanıcı). Hatalar 409 `BID_ERROR_CODES`. */
  registerRoute(app, contract.placeCoachBid, async ({ params, body, user }) => {
    const clubId = user?.clubId;
    if (!clubId) throw forbidden("Teklif vermek için bir kulübün olmalı");
    return placeCoachBid(db, { clubId, lotId: params.lotId, amount: body.amount, now: clock() });
  });
}

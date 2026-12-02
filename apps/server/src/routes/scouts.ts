import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { forbidden } from "../http/errors";
import { registerRoute } from "../http/route";
import {
  clubScout,
  scoutAuctionState,
  fireScout,
  listScouts,
  placeScoutBid,
} from "../league/scouts";

/** Genç yetenek avcısı uçları (GAME_DESIGN › PAF takım ve altyapı). */
export function scoutRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db } = deps;
  const clock = () => deps.now?.() ?? new Date();

  const assertOwner = (userClubId: string | null | undefined, clubId: string) => {
    if (userClubId !== clubId) throw forbidden("Bu işlemi yalnızca kulübün sahibi yapabilir");
  };

  /** Bütün kulüplerin avcıları: ad, yaş, yetenek (maaş ve sözleşme yok). */
  registerRoute(app, contract.listScouts, async () => listScouts(db));

  /** Kulübün avcısı, sözleşmesi ve gelecek gençlerin beklenen kalitesi (yalnızca sahibine). */
  registerRoute(app, contract.getClubScout, async ({ params, user }) => {
    assertOwner(user?.clubId, params.clubId);
    return clubScout(db, params.clubId);
  });

  /** Avcıyı gönder (tazminat: kalan sözleşmenin yarısı). Hatalar 409 `FIRE_SCOUT_ERROR_CODES`. */
  registerRoute(app, contract.fireScout, async ({ params, user }) => {
    assertOwner(user?.clubId, params.clubId);
    return fireScout(db, { clubId: params.clubId, actor: user!, now: clock() });
  });

  /** Avcı havuzu: yaz dönemiyle açılır; para durumu oyuncu açık artırmasıyla ortaktır. */
  registerRoute(app, contract.getScoutAuction, async ({ user }) =>
    scoutAuctionState(db, user?.clubId ?? null, clock()),
  );

  /** Avcıya teklif (yalnızca kulübü olan kullanıcı). Hatalar 409 `BID_ERROR_CODES`. */
  registerRoute(app, contract.placeScoutBid, async ({ params, body, user }) => {
    const clubId = user?.clubId;
    if (!clubId) throw forbidden("Teklif vermek için bir kulübün olmalı");
    return placeScoutBid(db, { clubId, lotId: params.lotId, amount: body.amount, now: clock() });
  });
}

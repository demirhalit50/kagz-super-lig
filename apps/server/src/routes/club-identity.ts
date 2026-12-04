import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { HttpError } from "../http/errors";
import { registerRoute } from "../http/route";
import { clubIdentity, updateClubIdentity } from "../league/club-identity";

/** Kulüp kimliği uçları: ara dönemde ad, kısaltma, stadyum, renkler ve forma (GAME_DESIGN › Ligi iptal et). */
export function clubIdentityRoutes(app: FastifyInstance, { db }: AppDeps) {
  const ownClub = (clubId: string | null | undefined) => {
    if (!clubId) throw new HttpError(409, "no_club", "Kulübün yok");
    return clubId;
  };

  registerRoute(app, contract.getClubIdentity, async ({ user }) =>
    clubIdentity(db, ownClub(user?.clubId)),
  );

  registerRoute(app, contract.updateClubIdentity, async ({ body, user }) =>
    updateClubIdentity(db, { clubId: ownClub(user?.clubId), actor: user!, body }),
  );
}

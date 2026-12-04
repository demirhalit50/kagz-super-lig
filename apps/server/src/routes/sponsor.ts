import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { forbidden } from "../http/errors";
import { registerRoute } from "../http/route";
import { chooseSponsor, clubSponsorState, listSponsors } from "../league/sponsor";

/** Sponsor uçları (GAME_DESIGN › Stadyum ve ekonomi › Sponsor; shared `sponsor.ts`). */
export function sponsorRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db } = deps;
  const clock = () => deps.now?.() ?? new Date();

  /** Bu sezon sponsoru olan kulüpler: kulüp sayfasında ve maç ekranında (herkese açık). */
  registerRoute(app, contract.listSponsors, async () => listSponsors(db));

  /** Kulübün bu sezonki teklifleri ve seçimi (yalnızca sahibine). */
  registerRoute(app, contract.getClubSponsor, async ({ params, user }) => {
    if (user?.clubId !== params.clubId) {
      throw forbidden("Sponsor tekliflerini yalnızca kulübün sahibi görür");
    }
    return clubSponsorState(db, params.clubId);
  });

  /** Teklif seç; peşin tutar hemen bütçeye girer. 409 `SPONSOR_ERROR_CODES`. */
  registerRoute(app, contract.chooseSponsor, async ({ params, body, user }) => {
    if (user?.clubId !== params.clubId) throw forbidden("Sponsoru yalnızca kulübün sahibi seçer");
    return chooseSponsor(db, { clubId: params.clubId, kind: body.kind, now: clock() });
  });
}

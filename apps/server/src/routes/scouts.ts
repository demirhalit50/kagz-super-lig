import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { forbidden } from "../http/errors";
import { registerRoute } from "../http/route";
import { scoutShortlist, signScout } from "../league/scout-shortlist";
import { clubScout, fireScout, listScouts } from "../league/scouts";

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

  /** Kulübün haftalık avcı aday listesi (doğrudan anlaşma; yalnızca sahibine). */
  registerRoute(app, contract.getScoutShortlist, async ({ params, user }) => {
    assertOwner(user?.clubId, params.clubId);
    return scoutShortlist(db, params.clubId, clock());
  });

  /** Listeden bir avcıyla anlaş. Hatalar 404 `candidate_not_found`, 409 `SIGN_SCOUT_ERROR_CODES`. */
  registerRoute(app, contract.signScout, async ({ params, body, user }) => {
    assertOwner(user?.clubId, params.clubId);
    return signScout(db, {
      clubId: params.clubId,
      candidateId: params.candidateId,
      contractSeasons: body.contractSeasons,
      now: clock(),
    });
  });
}

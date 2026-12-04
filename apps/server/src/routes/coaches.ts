import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { forbidden } from "../http/errors";
import { registerRoute } from "../http/route";
import { coachShortlist, signCoach } from "../league/coach-shortlist";
import { clubCoach, fireCoach, listCoaches } from "../league/coaches";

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

  /** Kulübün haftalık antrenör aday listesi (doğrudan anlaşma; yalnızca sahibine). */
  registerRoute(app, contract.getCoachShortlist, async ({ params, user }) => {
    assertOwner(user?.clubId, params.clubId);
    return coachShortlist(db, params.clubId, clock());
  });

  /** Listeden bir adayla anlaş. Hatalar 404 `candidate_not_found`, 409 `SIGN_COACH_ERROR_CODES`. */
  registerRoute(app, contract.signCoach, async ({ params, body, user }) => {
    assertOwner(user?.clubId, params.clubId);
    return signCoach(db, {
      clubId: params.clubId,
      candidateId: params.candidateId,
      contractSeasons: body.contractSeasons,
      now: clock(),
    });
  });
}

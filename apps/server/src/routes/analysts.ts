import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { forbidden } from "../http/errors";
import { registerRoute } from "../http/route";
import { analystMatchReport, analystOpponentReport } from "../league/analyst-reports";
import { analystShortlist, signAnalyst } from "../league/analyst-shortlist";
import { clubAnalyst, fireAnalyst, listAnalysts } from "../league/analysts";
import { clubPlanReview } from "../league/plan-review";

/** Analist uçları (Halit kararı, 2026-12-06; GAME_DESIGN › Analist). */
export function analystRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db } = deps;
  const clock = () => deps.now?.() ?? new Date();

  const assertOwner = (userClubId: string | null | undefined, clubId: string) => {
    if (userClubId !== clubId) throw forbidden("Bu işlemi yalnızca kulübün sahibi yapabilir");
  };

  /** Bütün kulüplerin analistleri: ad, yaş, özellikler (maaş ve sözleşme yok). */
  registerRoute(app, contract.listAnalysts, async () => listAnalysts(db));

  /** Kulübün analisti ve sözleşmesi (yalnızca sahibine). */
  registerRoute(app, contract.getClubAnalyst, async ({ params, user }) => {
    assertOwner(user?.clubId, params.clubId);
    return clubAnalyst(db, params.clubId);
  });

  /** Analisti kov (tazminat: kalan sözleşmenin yarısı). Hatalar 409 `FIRE_ANALYST_ERROR_CODES`. */
  registerRoute(app, contract.fireAnalyst, async ({ params, user }) => {
    assertOwner(user?.clubId, params.clubId);
    return fireAnalyst(db, { clubId: params.clubId, actor: user!, now: clock() });
  });

  /** Kulübün haftalık analist aday listesi (doğrudan anlaşma; yalnızca sahibine). */
  registerRoute(app, contract.getAnalystShortlist, async ({ params, user }) => {
    assertOwner(user?.clubId, params.clubId);
    return analystShortlist(db, params.clubId, clock());
  });

  /** Listeden bir analistle anlaş. Hatalar 404 `candidate_not_found`, 409 `SIGN_ANALYST_ERROR_CODES`. */
  registerRoute(app, contract.signAnalyst, async ({ params, body, user }) => {
    assertOwner(user?.clubId, params.clubId);
    return signAnalyst(db, {
      clubId: params.clubId,
      candidateId: params.candidateId,
      contractSeasons: body.contractSeasons,
      now: clock(),
    });
  });

  /** Maç sonu raporu (yalnızca sahibine; analist yoksa ya da maç bitmediyse null). */
  registerRoute(app, contract.getAnalystMatchReport, async ({ params, user }) => {
    assertOwner(user?.clubId, params.clubId);
    return analystMatchReport(db, params.clubId, params.fixtureId);
  });

  /** "Planın tuttu mu?" kartı (yalnızca sahibine; analistsiz kulübe kısa hâli). */
  registerRoute(app, contract.getPlanReview, async ({ params, user }) => {
    assertOwner(user?.clubId, params.clubId);
    return clubPlanReview(db, params.clubId, params.fixtureId);
  });

  /** Sıradaki rakibin raporu (yalnızca sahibine; analist ya da sıradaki maç yoksa null). */
  registerRoute(app, contract.getAnalystOpponentReport, async ({ params, user }) => {
    assertOwner(user?.clubId, params.clubId);
    return analystOpponentReport(db, params.clubId);
  });
}

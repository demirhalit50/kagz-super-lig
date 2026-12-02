import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { forbidden } from "../http/errors";
import { registerRoute } from "../http/route";
import { viewerPotentialView } from "../league/scouting";
import { moveSquadPlayer, saveAgeOutDecision, saveYouthLineup, youthSquad } from "../league/youth";

/** PAF takım uçları (GAME_DESIGN › PAF takım ve altyapı). */
export function youthRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db } = deps;
  const clock = () => deps.now?.() ?? new Date();

  const assertOwner = (userClubId: string | null | undefined, clubId: string) => {
    if (userClubId !== clubId) throw forbidden("Bu işlemi yalnızca kulübün sahibi yapabilir");
  };
  /** Sahibinin gördüğü kadro: işlemlerin yanıtı. */
  const ownSquad = async (clubId: string) =>
    youthSquad(db, clubId, {
      isOwner: true,
      view: await viewerPotentialView(db, clubId),
      now: clock(),
    });

  /** PAF kadrosu (herkese açık); maç kadrosu ve kararlar yalnızca sahibine. */
  registerRoute(app, contract.getYouthSquad, async ({ params, user }) =>
    youthSquad(db, params.clubId, {
      isOwner: user?.clubId === params.clubId,
      view: await viewerPotentialView(db, user?.clubId),
      now: clock(),
    }),
  );

  /** PAF maç kadrosu: 11 + en fazla 7 yedek; null otomatik seçime döner. */
  registerRoute(app, contract.saveYouthLineup, async ({ params, body, user }) => {
    assertOwner(user?.clubId, params.clubId);
    await saveYouthLineup(db, params.clubId, body.lineup);
    return ownSquad(params.clubId);
  });

  /** Oyuncuyu A takıma al ya da PAF'a gönder. Hatalar 409 `MOVE_SQUAD_ERROR_CODES`. */
  registerRoute(app, contract.moveSquadPlayer, async ({ params, body, user }) => {
    assertOwner(user?.clubId, params.clubId);
    await moveSquadPlayer(db, {
      clubId: params.clubId,
      playerId: params.playerId,
      to: body.to,
      now: clock(),
    });
    return ownSquad(params.clubId);
  });

  /** 21'i geçecek genç için sezon sonu kararı (null: kararı geri al). */
  registerRoute(app, contract.saveAgeOutDecision, async ({ params, body, user }) => {
    assertOwner(user?.clubId, params.clubId);
    await saveAgeOutDecision(db, params.clubId, params.playerId, body.decision);
    return ownSquad(params.clubId);
  });
}

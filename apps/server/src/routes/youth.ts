import { contract, type ClubTraining } from "@kagz/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { clubs } from "../db/schema";
import { forbidden, notFound } from "../http/errors";
import { registerRoute } from "../http/route";
import { viewerPotentialView } from "../league/scouting";
import { moveSquadPlayer, saveAgeOutDecision, saveYouthLineup, youthSquad } from "../league/youth";
import { acceptProspect, listProspects } from "../league/youth-weekly";
import { trainingRates } from "../league/development";
import { youthLeague } from "../league/youth-league";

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

  /** Avcının genç önerileri (yalnızca sahibine). */
  registerRoute(app, contract.getYouthProspects, async ({ params, user }) => {
    assertOwner(user?.clubId, params.clubId);
    return listProspects(db, params.clubId, await viewerPotentialView(db, params.clubId), clock());
  });

  /** Öneriyi PAF'a al. Hatalar 404 `prospect_not_found`, 409 `ACCEPT_PROSPECT_ERROR_CODES`. */
  registerRoute(app, contract.acceptYouthProspect, async ({ params, body, user }) => {
    assertOwner(user?.clubId, params.clubId);
    await acceptProspect(db, {
      clubId: params.clubId,
      prospectId: params.prospectId,
      releasePlayerId: body.releasePlayerId,
      now: clock(),
    });
    return ownSquad(params.clubId);
  });

  /** PAF ligi: puan tablosu ve son haftanın sonuçları (herkese açık). */
  registerRoute(app, contract.getYouthLeague, async () => youthLeague(db));

  /** PAF'ın ayrı antrenman odağı (yalnızca sahibine); seçenekler ve çarpanlar A takımla aynı. */
  const youthTraining = async (clubId: string): Promise<ClubTraining> => {
    const [row] = await db
      .select({ focus: clubs.youthTrainingFocus, updatedAt: clubs.youthTrainingUpdatedAt })
      .from(clubs)
      .where(eq(clubs.id, clubId));
    if (!row) throw notFound("Kulüp");
    return {
      clubId,
      focus: row.focus,
      updatedAt: row.updatedAt?.toISOString() ?? null,
      rates: await trainingRates(db),
    };
  };
  registerRoute(app, contract.getYouthTraining, async ({ params, user }) => {
    assertOwner(user?.clubId, params.clubId);
    return youthTraining(params.clubId);
  });
  registerRoute(app, contract.saveYouthTraining, async ({ params, body, user }) => {
    assertOwner(user?.clubId, params.clubId);
    await db
      .update(clubs)
      .set({ youthTrainingFocus: body.focus, youthTrainingUpdatedAt: clock() })
      .where(eq(clubs.id, params.clubId));
    return youthTraining(params.clubId);
  });

  /** 21'i geçecek genç için sezon sonu kararı (null: kararı geri al). */
  registerRoute(app, contract.saveAgeOutDecision, async ({ params, body, user }) => {
    assertOwner(user?.clubId, params.clubId);
    await saveAgeOutDecision(db, params.clubId, params.playerId, body.decision);
    return ownSquad(params.clubId);
  });
}

import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { matchCommentary } from "../ai/commentary";
import { aiClientsFromConfig, commentatorState, updateCommentator } from "../ai/commentator";
import { registerRoute } from "../http/route";

/**
 * Yapay zeka spiker uçları: maç anlatımı (herkese açık, maç ekranıyla aynı) ve admin panelinde
 * spiker ayarları. API anahtarı hiçbir yanıtta yoktur ve buradan girilmez; yanıt yalnızca
 * anahtarın sunucuda tanımlı olup olmadığını söyler.
 */
export function commentatorRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db } = deps;
  const clients = deps.ai ?? aiClientsFromConfig(deps.config);
  const now = deps.now ?? (() => new Date());

  registerRoute(app, contract.getMatchCommentary, async ({ params }) =>
    matchCommentary(db, clients, params.fixtureId, now()),
  );

  registerRoute(app, contract.adminGetCommentator, async () =>
    commentatorState(db, clients, now()),
  );

  registerRoute(app, contract.adminUpdateCommentator, async ({ body, user }) =>
    updateCommentator(db, clients, {
      settings: body.settings,
      reason: body.reason,
      actor: user,
      now: now(),
    }),
  );
}

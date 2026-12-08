import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { registerRoute } from "../http/route";
import { matchFixingCases } from "../social/match-fixing";

/**
 * Şike tespiti uçları (GAME_DESIGN › Admin paneli ve güven › Şike tespiti; kurallar
 * `social/match-fixing.ts`). Puanlar ve bültenler yalnızca admin uçlarından döner.
 */
export function matchFixingRoutes(app: FastifyInstance, { db }: AppDeps) {
  registerRoute(app, contract.adminListMatchFixing, async ({ user }) =>
    matchFixingCases(db, user!),
  );
}

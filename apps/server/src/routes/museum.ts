import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { registerRoute } from "../http/route";
import { clubMuseum } from "../social/museum";

/** Kulüp müzesi (GAME_DESIGN › Kulüp müzesi): bütün lig üyeleri her kulübün müzesine bakar. */
export function museumRoutes(app: FastifyInstance, { db }: AppDeps) {
  registerRoute(app, contract.getClubMuseum, async ({ params }) => clubMuseum(db, params.clubId));
}

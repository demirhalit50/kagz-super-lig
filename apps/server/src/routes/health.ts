import { contract } from "@kagz/shared";
import { sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { registerRoute } from "../http/route";

export function healthRoutes(app: FastifyInstance, { db }: AppDeps) {
  const check = async () => {
    let dbOk = false;
    try {
      await db.execute(sql`select 1`);
      dbOk = true;
    } catch {
      dbOk = false;
    }
    return {
      status: "ok" as const,
      db: dbOk ? ("ok" as const) : ("down" as const),
      time: new Date().toISOString(),
    };
  };
  registerRoute(app, contract.health, check);
  // Kök /health (yük dengeleyici vb. için), /api/health ile aynı.
  app.get("/health", async () => check());
}

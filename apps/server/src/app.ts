import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import Fastify, { type FastifyServerOptions } from "fastify";
import { registerSessionHook } from "./auth/sessions";
import type { AppConfig } from "./config";
import type { Db } from "./db/client";
import { registerErrorHandler } from "./http/errors";
import type { MatchdayJobs } from "./jobs/queue";
import { adminRoutes } from "./routes/admin";
import { authRoutes } from "./routes/auth";
import { clubRoutes } from "./routes/clubs";
import { healthRoutes } from "./routes/health";
import { matchRoutes } from "./routes/matches";

export interface AppDeps {
  db: Db;
  config: AppConfig;
  /** Zamanlayıcı kapalıysa (ENABLE_SCHEDULER=false) yoktur. */
  jobs?: Pick<MatchdayJobs, "enqueueNow">;
}

export async function buildApp(deps: AppDeps, options: FastifyServerOptions = {}) {
  const app = Fastify({
    logger: deps.config.NODE_ENV === "test" ? false : { level: "info", transport: undefined },
    ...options,
  });

  await app.register(cookie, { secret: deps.config.SESSION_SECRET });
  await app.register(cors, { origin: deps.config.WEB_ORIGIN.split(","), credentials: true });
  registerErrorHandler(app);
  registerSessionHook(app, deps.db);

  healthRoutes(app, deps);
  authRoutes(app, deps);
  clubRoutes(app, deps);
  matchRoutes(app, deps);
  adminRoutes(app, deps);

  return app;
}

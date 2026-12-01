import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import Fastify, { type FastifyServerOptions } from "fastify";
import type { LoginLimiter } from "./auth/login-limiter";
import { registerSessionHook } from "./auth/sessions";
import type { AppConfig } from "./config";
import type { Db } from "./db/client";
import { registerErrorHandler } from "./http/errors";
import type { MatchdayJobs } from "./jobs/queue";
import { adminRoutes } from "./routes/admin";
import { auditRoutes } from "./routes/audit";
import { authRoutes } from "./routes/auth";
import { clubRoutes } from "./routes/clubs";
import { healthRoutes } from "./routes/health";
import { leagueRoutes } from "./routes/league";
import { matchRoutes } from "./routes/matches";
import { playerRoutes } from "./routes/players";

export interface AppDeps {
  db: Db;
  config: AppConfig;
  /** Zamanlayıcı kapalıysa (ENABLE_SCHEDULER=false) yoktur. */
  jobs?: Pick<MatchdayJobs, "enqueueNow">;
  /** Hatalı giriş sınırı (testlerde saat ve sınırlar verilebilir). Yoksa varsayılan. */
  loginLimiter?: LoginLimiter;
}

export async function buildApp(deps: AppDeps, options: FastifyServerOptions = {}) {
  const app = Fastify({
    logger: deps.config.NODE_ENV === "test" ? false : { level: "info", transport: undefined },
    // Ters vekil (proxy) arkasında gerçek istemci IP'si (giriş sınırı IP'ye göre de sayar).
    trustProxy: deps.config.TRUST_PROXY,
    ...options,
  });

  await app.register(cookie, { secret: deps.config.SESSION_SECRET });
  await app.register(cors, { origin: deps.config.WEB_ORIGIN.split(","), credentials: true });
  registerErrorHandler(app);
  registerSessionHook(app, deps.db);

  healthRoutes(app, deps);
  authRoutes(app, deps);
  clubRoutes(app, deps);
  playerRoutes(app, deps);
  matchRoutes(app, deps);
  leagueRoutes(app, deps);
  adminRoutes(app, deps);
  auditRoutes(app, deps);

  return app;
}

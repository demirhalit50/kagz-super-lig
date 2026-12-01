import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import Fastify, { type FastifyServerOptions } from "fastify";
import type { LoginLimiter } from "./auth/login-limiter";
import { registerSessionHook, type AdminPolicy } from "./auth/sessions";
import type { AppConfig } from "./config";
import type { Db } from "./db/client";
import { registerErrorHandler } from "./http/errors";
import type { MatchdayJobs } from "./jobs/queue";
import { adminRoutes } from "./routes/admin";
import { adminCorrectionRoutes } from "./routes/admin-corrections";
import { auditRoutes } from "./routes/audit";
import { authRoutes } from "./routes/auth";
import { clubRoutes } from "./routes/clubs";
import { healthRoutes } from "./routes/health";
import { inviteRoutes } from "./routes/invites";
import { leagueRoutes } from "./routes/league";
import { matchRoutes } from "./routes/matches";
import { playerRoutes } from "./routes/players";
import { totpRoutes } from "./routes/totp";

export interface AppDeps {
  db: Db;
  config: AppConfig;
  /** Zamanlayıcı kapalıysa (ENABLE_SCHEDULER=false) yoktur. */
  jobs?: Pick<MatchdayJobs, "enqueueNow">;
  /** Hatalı giriş sınırı (testlerde saat ve sınırlar verilebilir). Yoksa varsayılan. */
  loginLimiter?: LoginLimiter;
  /** Saat (testlerde ilerletilebilir); yoksa sistem saati. TOTP ve doğrulama süresi kullanır. */
  now?: () => Date;
}

/** Admin iki faktör politikası (oturum kancası ve giriş uçları aynısını kullanır). */
export const adminPolicy = (deps: Pick<AppDeps, "config" | "now">): AdminPolicy => ({
  totpRequired: deps.config.ADMIN_TOTP_REQUIRED,
  now: deps.now ?? (() => new Date()),
});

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
  registerSessionHook(app, deps.db, adminPolicy(deps));

  healthRoutes(app, deps);
  authRoutes(app, deps);
  totpRoutes(app, deps);
  inviteRoutes(app, deps);
  clubRoutes(app, deps);
  playerRoutes(app, deps);
  matchRoutes(app, deps);
  leagueRoutes(app, deps);
  adminRoutes(app, deps);
  adminCorrectionRoutes(app, deps);
  auditRoutes(app, deps);

  return app;
}

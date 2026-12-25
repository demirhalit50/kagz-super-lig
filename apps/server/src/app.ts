import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import Fastify, { type FastifyServerOptions } from "fastify";
import type { AiClients } from "./ai/provider";
import type { VoiceBackend } from "./voice/livekit";
import type { PreRiskyBackup } from "./backup/pre-risky";
import type { Mailer } from "./mail/mailer";
import type { PushSender } from "./push/sender";
import type { LoginLimiter } from "./auth/login-limiter";
import { registerSessionHook, type AdminPolicy } from "./auth/sessions";
import type { AppConfig } from "./config";
import type { Db } from "./db/client";
import { requestLogSerializer } from "./http/log-redact";
import { registerErrorHandler } from "./http/errors";
import { LiveRooms } from "./live/rooms";
import type { MatchdayJobs } from "./jobs/queue";
import { adminRoutes } from "./routes/admin";
import { adminCorrectionRoutes } from "./routes/admin-corrections";
import { announcementRoutes } from "./routes/announcements";
import { bugReportRoutes } from "./routes/bug-reports";
import { auctionRoutes } from "./routes/auction";
import { auditRoutes } from "./routes/audit";
import { awardRoutes } from "./routes/awards";
import { authRoutes } from "./routes/auth";
import { bettingRoutes } from "./routes/betting";
import { cosmeticsRoutes } from "./routes/cosmetics";
import { stadiumDecorRoutes } from "./routes/stadium-decor";
import { clubRoutes } from "./routes/clubs";
import { clubTrashRoutes } from "./routes/club-trash";
import { coachRoutes } from "./routes/coaches";
import { sponsorRoutes } from "./routes/sponsor";
import { tradeRoutes } from "./routes/trades";
import { friendlyRoutes } from "./routes/friendlies";
import { emailRoutes } from "./routes/email";
import { pushRoutes } from "./routes/push";
import { inboxRoutes } from "./routes/inbox";
import { commentatorRoutes } from "./routes/commentator";
import { clubIdentityRoutes } from "./routes/club-identity";
import { clubSongRoutes } from "./routes/club-songs";
import { crestRoutes } from "./routes/crest";
import { kitRoutes } from "./routes/kits";
import { mascotRoutes } from "./routes/mascot";
import { cupRoutes } from "./routes/cup";
import { tournamentRoutes } from "./routes/tournament";
import { facilityRoutes } from "./routes/facilities";
import { financeRoutes } from "./routes/finance";
import { loanRoutes } from "./routes/loans";
import { goalOfWeekRoutes } from "./routes/goal-of-week";
import { groupInviteRoutes } from "./routes/group-invites";
import { healthRoutes } from "./routes/health";
import { inviteRoutes } from "./routes/invites";
import { leagueRoutes } from "./routes/league";
import { liveRoutes } from "./routes/live";
import { matchControlRoutes } from "./routes/match-controls";
import { matchdaySpeedRoutes } from "./routes/matchday-speed";
import { passwordResetRoutes } from "./routes/password-reset";
import { matchRoutes } from "./routes/matches";
import { managerRoutes } from "./routes/managers";
import { museumRoutes } from "./routes/museum";
import { teamOfWeekRoutes } from "./routes/team-of-week";
import { leagueRecordsRoutes } from "./routes/league-records";
import { seasonSummaryRoutes } from "./routes/season-summary";
import { matchFixingRoutes } from "./routes/match-fixing";
import { newsRoutes } from "./routes/news";
import { sealRoutes } from "./routes/seals";
import { seasonGoalRoutes } from "./routes/season-goals";
import { feedRoutes } from "./routes/feed";
import { playerRoutes } from "./routes/players";
import { pressRoutes } from "./routes/press";
import { rivalryRoutes } from "./routes/rivalries";
import { scoutRoutes } from "./routes/scouts";
import { analystRoutes } from "./routes/analysts";
import { totpRoutes } from "./routes/totp";
import { voiceRoutes } from "./routes/voice";
import { trollsRoutes } from "./routes/trolls";
import { youthRoutes } from "./routes/youth";

declare module "fastify" {
  interface FastifyInstance {
    liveRooms: LiveRooms;
  }
}

export interface AppDeps {
  db: Db;
  config: AppConfig;
  /** Zamanlayıcı kapalıysa (ENABLE_SCHEDULER=false) yoktur. */
  jobs?: Pick<MatchdayJobs, "enqueueNow">;
  /** Hatalı giriş sınırı (testlerde saat ve sınırlar verilebilir). Yoksa varsayılan. */
  loginLimiter?: LoginLimiter;
  /** Grup bağlantısıyla katılma denemelerinin sınırı (testlerde verilebilir). Yoksa varsayılan. */
  joinLimiter?: LoginLimiter;
  /** Saat (testlerde ilerletilebilir); yoksa sistem saati. TOTP, davet ve canlı yayın kullanır. */
  now?: () => Date;
  /** Canlı oda zamanlayıcısı (ms); 0: zamanlayıcı yok, testler `app.liveRooms.tick()` çağırır. */
  liveTickMs?: number;
  /** Menajerin izleme durumu motora yazılsın mı (varsayılan evet; yalnızca bazı testler kapatır). */
  liveWatchPresence?: boolean;
  /**
   * Dil modeli istemcileri (yapay zeka spiker). Yoksa ortam değişkenlerindeki anahtarlardan
   * kurulur; testler sahte istemci verir.
   */
  ai?: AiClients;
  /**
   * Ses sunucusu (LiveKit). Verilmezse ortam değişkenlerinden kurulur; null: ses kapalı. Testler
   * sahte sunucu verir.
   */
  voice?: VoiceBackend | null;
  /**
   * E-posta göndericisi (SMTP). Verilmezse ortam değişkenlerinden kurulur; null: e-posta kapalı.
   * Testler sahte gönderici verir.
   */
  mailer?: Mailer | null;
  /**
   * Telefon bildirimi göndericisi (Web Push). Verilmezse ortam değişkenlerinden kurulur; null:
   * bildirim kapalı. Testler sahte gönderici verir.
   */
  push?: PushSender | null;
  /**
   * Riskli admin işlemlerinden önce veritabanı yedeği. Verilmezse `BACKUP_DIR`'den kurulur; null ya
   * da `BACKUP_DIR` yoksa yedek alınmaz. Testler sahtesini verir.
   */
  backup?: PreRiskyBackup | null;
  /** "Şifremi unuttum" istek sınırı (testlerde saat verilebilir). Yoksa varsayılan. */
  resetLimiter?: LoginLimiter;
}

/** Admin iki faktör politikası (oturum kancası ve giriş uçları aynısını kullanır). */
export const adminPolicy = (deps: Pick<AppDeps, "config" | "now">): AdminPolicy => ({
  totpRequired: deps.config.ADMIN_TOTP_REQUIRED,
  now: deps.now ?? (() => new Date()),
});

export async function buildApp(deps: AppDeps, options: FastifyServerOptions = {}) {
  const app = Fastify({
    logger:
      deps.config.NODE_ENV === "test"
        ? false
        : {
            level: "info",
            transport: undefined,
            // Davet ve şifre sıfırlama kodları istek kaydına düşmesin.
            serializers: { req: requestLogSerializer },
          },
    // Ters vekil (proxy) arkasında gerçek istemci IP'si (giriş sınırı IP'ye göre de sayar).
    trustProxy: deps.config.TRUST_PROXY,
    ...options,
  });

  await app.register(cookie, { secret: deps.config.SESSION_SECRET });
  await app.register(cors, { origin: deps.config.WEB_ORIGIN.split(","), credentials: true });
  registerErrorHandler(app);
  registerSessionHook(app, deps.db, adminPolicy(deps));

  // Canlı maç odaları: bağlantılar ve bekleyen hız istekleri bu süreçte tutulur.
  const liveRooms = new LiveRooms({
    db: deps.db,
    now: deps.now ?? (() => new Date()),
    log: app.log,
    ...(deps.liveTickMs !== undefined ? { tickMs: deps.liveTickMs } : {}),
    ...(deps.liveWatchPresence !== undefined ? { watchPresence: deps.liveWatchPresence } : {}),
  });
  app.decorate("liveRooms", liveRooms);
  app.addHook("onClose", async () => liveRooms.close());

  healthRoutes(app, deps);
  authRoutes(app, deps);
  totpRoutes(app, deps);
  inviteRoutes(app, deps);
  passwordResetRoutes(app, deps);
  groupInviteRoutes(app, deps);
  clubRoutes(app, deps);
  playerRoutes(app, deps);
  matchRoutes(app, deps);
  liveRoutes(app, deps, liveRooms);
  leagueRoutes(app, deps);
  adminRoutes(app, deps);
  adminCorrectionRoutes(app, deps);
  clubTrashRoutes(app, deps);
  announcementRoutes(app, deps);
  bugReportRoutes(app, deps);
  matchControlRoutes(app, deps);
  matchdaySpeedRoutes(app, deps, liveRooms);
  commentatorRoutes(app, deps);
  auditRoutes(app, deps);
  newsRoutes(app, deps);
  sealRoutes(app, deps);
  feedRoutes(app, deps);
  auctionRoutes(app, deps);
  coachRoutes(app, deps);
  crestRoutes(app, deps);
  clubSongRoutes(app, deps);
  kitRoutes(app, deps);
  clubIdentityRoutes(app, deps);
  mascotRoutes(app, deps);
  youthRoutes(app, deps);
  scoutRoutes(app, deps);
  analystRoutes(app, deps);
  facilityRoutes(app, deps);
  sponsorRoutes(app, deps);
  tradeRoutes(app, deps);
  friendlyRoutes(app, deps);
  emailRoutes(app, deps);
  pushRoutes(app, deps);
  inboxRoutes(app, deps);
  pressRoutes(app, deps);
  rivalryRoutes(app, deps);
  cupRoutes(app, deps);
  tournamentRoutes(app, deps);
  awardRoutes(app, deps);
  voiceRoutes(app, deps);
  financeRoutes(app, deps);
  loanRoutes(app, deps);
  goalOfWeekRoutes(app, deps);
  museumRoutes(app, deps);
  teamOfWeekRoutes(app, deps);
  leagueRecordsRoutes(app, deps);
  seasonSummaryRoutes(app, deps);
  matchFixingRoutes(app, deps);
  managerRoutes(app, deps);
  seasonGoalRoutes(app, deps);
  bettingRoutes(app, deps);
  cosmeticsRoutes(app, deps);
  stadiumDecorRoutes(app, deps);
  trollsRoutes(app, deps);

  return app;
}

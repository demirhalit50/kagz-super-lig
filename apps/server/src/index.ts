import { aiClientsFromConfig } from "./ai/commentator";
import { buildApp } from "./app";
import { loadConfig } from "./config";
import { createDb } from "./db/client";
import { startMatchdayJobs, type MatchdayJobs } from "./jobs/queue";
import { mailerFromConfig, siteOrigin } from "./mail/mailer";
import { pushSenderFromConfig } from "./push/sender";
import { liveKitFromConfig } from "./voice/livekit";

const config = loadConfig();
const { db, close: closeDb } = createDb(config.DATABASE_URL);
// Dil modeli istemcileri (anahtar ortam değişkeninden); API ve spiker işi aynısını kullanır.
const ai = aiClientsFromConfig(config);
// E-posta göndericisi (SMTP ortam değişkenlerinden; eksikse null: e-posta kapalı).
const mailer = mailerFromConfig(config);
// Telefon bildirimi göndericisi (VAPID anahtarlarından; eksikse null: bildirim kapalı).
const push = pushSenderFromConfig(config);
// Ses sunucusu (LiveKit ortam değişkenlerinden; eksikse null: ses odaları kapalı). Uçlar ve
// kapanan maç odalarını silen dakikalık iş aynısını kullanır.
const voice = liveKitFromConfig(config);

let jobs: MatchdayJobs | undefined;
const app = await buildApp({
  db,
  config,
  ai,
  mailer,
  push,
  voice,
  jobs: { enqueueNow: () => (jobs ? jobs.enqueueNow() : Promise.reject(new Error("no jobs"))) },
});

if (config.ENABLE_SCHEDULER) {
  try {
    jobs = await startMatchdayJobs(
      db,
      config.REDIS_URL,
      app.log,
      ai,
      { mailer, siteUrl: siteOrigin(config.WEB_ORIGIN) },
      voice,
      push,
    );
  } catch (err) {
    app.log.error({ err }, "Zamanlayıcı başlatılamadı (Redis çalışıyor mu?)");
  }
} else {
  app.log.warn("ENABLE_SCHEDULER=false: maç günü işi çalışmayacak");
}

const shutdown = async () => {
  await app.close();
  await jobs?.close();
  await closeDb();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

await app.listen({ port: config.PORT, host: config.HOST });

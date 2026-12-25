import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import { runMatchCommentaries } from "../ai/commentary";
import { runFeed } from "../ai/feed";
import { runNews } from "../ai/news";
import { runTrollBot } from "../ai/troll-bot";
import { sealDueDays } from "../league/seal";
import type { AiClients } from "../ai/provider";
import type { Db } from "../db/client";
import type { Mailer } from "../mail/mailer";
import { runEmailJobs } from "../mail/notifications";
import { runPushJobs } from "../push/notify";
import type { PushSender } from "../push/sender";
import type { VoiceBackend } from "../voice/livekit";
import { runMatchday } from "./matchday";

export const MATCHDAY_QUEUE = "matchday";
const SCHEDULER_ID = "matchday-cron";
/**
 * Yapay zeka spikerin işi ayrı bir kuyruktadır: dil modeli isteği dakikalar sürebilir, maçları
 * kilitleyip oynatan işi bekletmemeli.
 */
export const COMMENTATOR_QUEUE = "commentator";
const COMMENTATOR_SCHEDULER_ID = "commentator-cron";
const COMMENTATOR_TICK_MS = 2 * 60_000;
/** E-posta da ayrı kuyrukta: SMTP yavaşlarsa maç günü işi beklemesin. */
export const EMAIL_QUEUE = "email";
const EMAIL_SCHEDULER_ID = "email-cron";
const EMAIL_TICK_MS = 60_000;
/**
 * İş her dakika çalışır: kilit anı gelen maçı kilitler, saati gelen maçı simüle edip yayına alır,
 * yayını biten maçı kesinleştirir.
 */
const TICK_MS = 60_000;

export interface MatchdayJobs {
  queue: Queue;
  enqueueNow: () => Promise<string>;
  close: () => Promise<void>;
}

/**
 * BullMQ kuyruğu ve işçisi. İş her dakika çalışır; hangi maçın kilitleneceği ve oynanacağı
 * fikstür saatlerinden okunur (ertelenen maç hangi saate alınırsa alınsın oynanır, sunucu kapalı
 * kaldıysa gecikenler ilk çalışmada telafi edilir). Maç günleri (`league.matchdayCron`) yalnızca
 * fikstür üretilirken kullanılır. Sunucu birden fazla kopya çalışsa bile BullMQ zamanlayıcıyı tek
 * kez tetikler. `voice` verilirse aynı iş kapanmış maç ses odalarını ses sunucusunda siler.
 */
export async function startMatchdayJobs(
  db: Db,
  redisUrl: string,
  log: { info: (o: unknown, m?: string) => void; error: (o: unknown, m?: string) => void },
  ai: AiClients = {},
  email: { mailer: Mailer | null; siteUrl: string } = { mailer: null, siteUrl: "" },
  voice: VoiceBackend | null = null,
  push: PushSender | null = null,
): Promise<MatchdayJobs> {
  const connection = new Redis(redisUrl, { maxRetriesPerRequest: null, lazyConnect: true });
  // Redis yoksa sonsuza dek beklemek yerine hızlıca hata ver; sunucu zamanlayıcısız açılır.
  try {
    await Promise.race([
      connection.connect(),
      new Promise((_, reject) => setTimeout(() => reject(new Error("zaman aşımı")), 3000)),
    ]);
  } catch (err) {
    connection.disconnect();
    throw new Error(`Redis'e bağlanılamadı (${redisUrl}): ${(err as Error).message}`);
  }
  const queue = new Queue(MATCHDAY_QUEUE, { connection });

  const worker = new Worker(
    MATCHDAY_QUEUE,
    async () => {
      const summary = await runMatchday(db, { broadcast: true, voice });
      // Zincirleme kayıt: geçmiş günlerin mührü (gece, `seal.rules.hour`'dan sonra bir kez).
      try {
        const sealed = await sealDueDays(db, new Date());
        if (sealed.length) log.info({ sealed }, "Günün mührü yazıldı");
      } catch (err) {
        log.error({ err }, "Günün mührü yazılamadı");
      }
      // Her dakika çalıştığı için yalnızca bir şey olduğunda yazılır.
      if (summary.failed.length) log.error({ summary }, "Maç günü işinde hata veren maç var");
      else if (
        summary.locked.length ||
        summary.started.length ||
        summary.played.length ||
        summary.developed.length ||
        summary.auctionsOpened.length ||
        summary.auctionsClosed.length ||
        summary.auctionPoolsToppedUp.length ||
        summary.sponsorsAssigned ||
        summary.youthWeekly ||
        summary.tournaments.opened !== null ||
        summary.tournaments.drawn.length ||
        summary.tournaments.cancelled.length ||
        summary.voiceRoomsClosed.length ||
        summary.seasonEnded !== null
      ) {
        log.info({ summary }, "Maç günü işi tamamlandı");
      }
      return summary;
    },
    { connection, concurrency: 1 },
  );
  worker.on("failed", (job, err) => log.error({ jobId: job?.id, err }, "Maç günü işi başarısız"));

  await queue.upsertJobScheduler(
    SCHEDULER_ID,
    { every: TICK_MS },
    { name: "run", opts: { removeOnComplete: 60, removeOnFail: 200 } },
  );
  log.info({ everyMs: TICK_MS }, "Maç günü zamanlayıcısı kuruldu");

  // Spiker: kesinleşen maçların anlatımı, haberler ve sosyal akış. Spiker kapalıyken ya da anahtar yokken iş hiçbir şey
  // yapmadan biter (veritabanına iki küçük sorgu).
  const commentatorQueue = new Queue(COMMENTATOR_QUEUE, { connection });
  const commentatorWorker = new Worker(
    COMMENTATOR_QUEUE,
    async () => {
      const commentary = await runMatchCommentaries(db, ai, new Date());
      const news = await runNews(db, ai, new Date());
      const feed = await runFeed(db, ai, new Date());
      const troll = await runTrollBot(db, ai, new Date());
      const summary = { commentary, news, feed, troll };
      if (
        commentary.failed.length ||
        news.failed.length ||
        feed.failed.length ||
        troll.failed.length
      ) {
        log.error({ summary }, "Spiker bazı metinleri yazamadı");
      } else if (
        commentary.written.length ||
        news.written.length ||
        feed.written.length ||
        troll.written.length
      ) {
        log.info({ summary }, "Spiker yazdı");
      }
      return summary;
    },
    { connection, concurrency: 1 },
  );
  commentatorWorker.on("failed", (job, err) =>
    log.error({ jobId: job?.id, err }, "Spiker işi başarısız"),
  );
  await commentatorQueue.upsertJobScheduler(
    COMMENTATOR_SCHEDULER_ID,
    { every: COMMENTATOR_TICK_MS },
    { name: "run", opts: { removeOnComplete: 30, removeOnFail: 100 } },
  );

  // E-posta: hatırlatmalar ve bekleyen e-postalar; ardından telefon bildirimleri. SMTP ayarlı değilse bekleyenleri silip biter.
  // Kayda adres yazılmaz, yalnızca sayılar.
  const emailQueue = new Queue(EMAIL_QUEUE, { connection });
  const emailWorker = new Worker(
    EMAIL_QUEUE,
    async () => {
      const summary = await runEmailJobs(db, email.mailer, email.siteUrl, new Date());
      if (summary.failed) log.error({ summary }, "Bazı e-postalar gönderilemedi");
      else if (summary.sent) log.info({ summary }, "E-postalar gönderildi");
      // Telefon bildirimi (anahtarlar yoksa hiçbir şey yapmaz). Kayda yalnızca sayılar yazılır.
      try {
        const pushed = await runPushJobs(db, push, new Date());
        if (pushed.sent || pushed.removedDevices) log.info({ pushed }, "Bildirimler gönderildi");
      } catch (err) {
        log.error({ err }, "Bildirim işi başarısız");
      }
      return summary;
    },
    { connection, concurrency: 1 },
  );
  emailWorker.on("failed", (job, err) =>
    log.error({ jobId: job?.id, err }, "E-posta işi başarısız"),
  );
  await emailQueue.upsertJobScheduler(
    EMAIL_SCHEDULER_ID,
    { every: EMAIL_TICK_MS },
    { name: "run", opts: { removeOnComplete: 30, removeOnFail: 100 } },
  );

  return {
    queue,
    enqueueNow: async () => {
      const job = await queue.add("run", {}, { removeOnComplete: 100, removeOnFail: 100 });
      return job.id ?? "unknown";
    },
    close: async () => {
      await emailWorker.close();
      await emailQueue.close();
      await commentatorWorker.close();
      await commentatorQueue.close();
      await worker.close();
      await queue.close();
      connection.disconnect();
    },
  };
}

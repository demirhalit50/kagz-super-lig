import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import type { Db } from "../db/client";
import { getSetting } from "../settings/service";
import { runMatchday } from "./matchday";

export const MATCHDAY_QUEUE = "matchday";
const SCHEDULER_ID = "matchday-cron";

export interface MatchdayJobs {
  queue: Queue;
  enqueueNow: () => Promise<string>;
  close: () => Promise<void>;
}

/**
 * BullMQ kuyruğu ve işçisi. Zamanlama `settings` tablosundaki cron'dan okunur.
 * Sunucu birden fazla kopya çalışsa bile BullMQ zamanlayıcıyı tek kez tetikler.
 */
export async function startMatchdayJobs(
  db: Db,
  redisUrl: string,
  log: { info: (o: unknown, m?: string) => void; error: (o: unknown, m?: string) => void },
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
      const summary = await runMatchday(db);
      log.info({ summary }, "Maç günü işi tamamlandı");
      return summary;
    },
    { connection, concurrency: 1 },
  );
  worker.on("failed", (job, err) => log.error({ jobId: job?.id, err }, "Maç günü işi başarısız"));

  const pattern = await getSetting(db, "league.matchdayCron");
  const tz = await getSetting(db, "league.timezone");
  await queue.upsertJobScheduler(SCHEDULER_ID, { pattern, tz }, { name: "run" });
  log.info({ pattern, tz }, "Maç günü zamanlayıcısı kuruldu");

  return {
    queue,
    enqueueNow: async () => {
      const job = await queue.add("run", {}, { removeOnComplete: 100, removeOnFail: 100 });
      return job.id ?? "unknown";
    },
    close: async () => {
      await worker.close();
      await queue.close();
      connection.disconnect();
    },
  };
}

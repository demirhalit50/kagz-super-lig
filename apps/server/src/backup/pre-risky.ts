import { execFile } from "node:child_process";
import { rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import type { AppDeps } from "../app";
import { HttpError } from "../http/errors";
import { getSetting } from "../settings/service";

/**
 * Riskli admin işleminden önce veritabanı yedeği (Halit kararı, 2026-12-09: lig yanlışlıkla
 * sıfırlandı ve yedek yoktu). Lig sıfırlama, sezon başlatma, ligi iptal etme ve yeniden başlatma
 * işlemden hemen önce `pg_dump -Fc` ile `BACKUP_DIR` klasörüne yazar. Yedek alınamazsa işlem
 * yapılmaz (503 `backup_failed`). `BACKUP_DIR` tanımlı değilse (yerel geliştirme, testler) yedek
 * alınmaz. Klasörün temizliği ve geri yükleme repo dışındaki scriptlerdedir.
 */
export interface PreRiskyBackup {
  /** Yedeği alır, dosya yolunu döner. `label` dosya adına girer (ör. `lig-sifirla`). */
  run(label: string): Promise<string>;
}

/** `pg_dump`'ı çalıştırır; testler sahtesini verir. */
export type DumpRunner = (args: string[], env: NodeJS.ProcessEnv) => Promise<void>;

const execFileAsync = promisify(execFile);
const defaultRunner: DumpRunner = async (args, env) => {
  await execFileAsync("pg_dump", args, { env, timeout: 5 * 60_000, maxBuffer: 1024 * 1024 });
};

/** Dosya adındaki zaman: `YYYYMMDD-HHMMSS`, ligin saat diliminde. */
export function backupStamp(at: Date, timeZone: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}${parts.month}${parts.day}-${parts.hour}${parts.minute}${parts.second}`;
}

/**
 * Bağlantı bilgisi ortam değişkeniyle verilir: şifre komut satırına (süreç listesine) düşmez.
 */
export function pgEnv(databaseUrl: string): Record<string, string> {
  const url = new URL(databaseUrl);
  return {
    PGHOST: url.hostname,
    PGPORT: url.port || "5432",
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: decodeURIComponent(url.pathname.replace(/^\//, "")),
  };
}

export function createPreRiskyBackup(options: {
  dir: string;
  databaseUrl: string;
  timeZone: () => Promise<string>;
  now?: () => Date;
  runner?: DumpRunner;
  log?: (message: string, err?: unknown) => void;
}): PreRiskyBackup {
  const runner = options.runner ?? defaultRunner;
  return {
    async run(label) {
      if (!/^[a-z0-9-]+$/.test(label)) throw new Error(`Geçersiz yedek etiketi: ${label}`);
      const stamp = backupStamp(options.now?.() ?? new Date(), await options.timeZone());
      const file = join(options.dir, `islem-${label}-${stamp}.dump`);
      const tmp = `${file}.yaziliyor`;
      try {
        await runner(["-Fc", "-f", tmp], { ...process.env, ...pgEnv(options.databaseUrl) });
        await rename(tmp, file);
        return file;
      } catch (err) {
        await rm(tmp, { force: true }).catch(() => undefined);
        options.log?.(`İşlem öncesi yedek alınamadı (${label})`, err);
        throw new HttpError(
          503,
          "backup_failed",
          "İşlem öncesi yedek alınamadı; güvenlik için işlem yapılmadı. Sunucu yöneticisine haber ver.",
        );
      }
    },
  };
}

/**
 * Uygulamanın yedekleyicisi: `deps.backup` verildiyse o (null: kapalı), yoksa `BACKUP_DIR`
 * tanımlıysa `pg_dump` ile, değilse yok.
 */
export function backupFromDeps(
  deps: Pick<AppDeps, "backup" | "config" | "db" | "now">,
  log?: (message: string, err?: unknown) => void,
): PreRiskyBackup | null {
  if (deps.backup !== undefined) return deps.backup;
  const dir = deps.config.BACKUP_DIR;
  if (!dir) return null;
  return createPreRiskyBackup({
    dir,
    databaseUrl: deps.config.DATABASE_URL,
    timeZone: () => getSetting(deps.db, "league.timezone"),
    ...(deps.now ? { now: deps.now } : {}),
    ...(log ? { log } : {}),
  });
}

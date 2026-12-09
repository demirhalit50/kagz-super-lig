import { existsSync } from "node:fs";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HttpError } from "../http/errors";
import { testConfig } from "../test/league";
import {
  backupFromDeps,
  backupStamp,
  createPreRiskyBackup,
  pgEnv,
  type DumpRunner,
} from "./pre-risky";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "kagz-yedek-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const AT = new Date("2026-12-09T20:12:05Z");
const URL_ = "postgres://kagz:gizli%40sifre@postgres:5432/kagz";

describe("işlem öncesi yedek", () => {
  it("dosya adındaki zaman ligin saat dilimindedir", () => {
    expect(backupStamp(AT, "Europe/Istanbul")).toBe("20261209-231205");
    expect(backupStamp(AT, "UTC")).toBe("20261209-201205");
  });

  it("şifre komut satırına değil ortam değişkenine gider", () => {
    expect(pgEnv(URL_)).toEqual({
      PGHOST: "postgres",
      PGPORT: "5432",
      PGUSER: "kagz",
      PGPASSWORD: "gizli@sifre",
      PGDATABASE: "kagz",
    });
  });

  it("pg_dump'ı çalıştırır, dosyayı etiketli adla bırakır", async () => {
    const calls: { args: string[]; env: NodeJS.ProcessEnv }[] = [];
    const runner: DumpRunner = async (args, env) => {
      calls.push({ args, env });
      await writeFile(args[2]!, "yedek");
    };
    const backup = createPreRiskyBackup({
      dir,
      databaseUrl: URL_,
      timeZone: async () => "Europe/Istanbul",
      now: () => AT,
      runner,
    });
    const file = await backup.run("lig-sifirla");
    expect(file).toBe(join(dir, "islem-lig-sifirla-20261209-231205.dump"));
    expect(await readdir(dir)).toEqual(["islem-lig-sifirla-20261209-231205.dump"]);
    expect(calls[0]!.args.slice(0, 2)).toEqual(["-Fc", "-f"]);
    expect(calls[0]!.args.join(" ")).not.toContain("gizli");
    expect(calls[0]!.env.PGPASSWORD).toBe("gizli@sifre");
  });

  it("yedek alınamazsa 503 backup_failed ve yarım dosya kalmaz", async () => {
    const logged: string[] = [];
    const backup = createPreRiskyBackup({
      dir,
      databaseUrl: URL_,
      timeZone: async () => "Europe/Istanbul",
      now: () => AT,
      runner: async (args) => {
        await writeFile(args[2]!, "yarım");
        throw new Error("pg_dump: bağlanamadı");
      },
      log: (msg) => logged.push(msg),
    });
    const err = await backup.run("sezon-baslat").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HttpError);
    expect((err as HttpError).status).toBe(503);
    expect((err as HttpError).code).toBe("backup_failed");
    expect(await readdir(dir)).toEqual([]);
    expect(logged).toHaveLength(1);
  });

  it("geçersiz etiket reddedilir", async () => {
    const backup = createPreRiskyBackup({
      dir,
      databaseUrl: URL_,
      timeZone: async () => "UTC",
      runner: async () => undefined,
    });
    await expect(backup.run("../kaç")).rejects.toThrow("Geçersiz yedek etiketi");
    expect(existsSync(join(dir, "..", "kaç"))).toBe(false);
  });

  it("BACKUP_DIR yoksa yedek alınmaz; verilen yedekleyici önceliklidir", () => {
    const db = {} as never;
    expect(backupFromDeps({ config: testConfig, db })).toBeNull();
    expect(backupFromDeps({ config: { ...testConfig, BACKUP_DIR: dir }, db })).not.toBeNull();
    expect(
      backupFromDeps({ config: { ...testConfig, BACKUP_DIR: dir }, db, backup: null }),
    ).toBeNull();
  });
});

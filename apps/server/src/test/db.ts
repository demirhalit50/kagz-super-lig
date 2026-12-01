import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
// Kök dizindeki .env de okunur (TEST_DATABASE_URL oradan da verilebilir).
import "../config";
import { createDb, type Db } from "../db/client";

/**
 * Gerçek veritabanı testleri. `TEST_DATABASE_URL` bir Postgres sunucusundaki herhangi bir
 * veritabanını gösterir (ör. docker compose: postgres://kagz:kagz@localhost:5432/kagz); her test
 * dosyası kendi geçici veritabanını açar, migration'ları uygular ve sonunda siler.
 * Tanımlı değilse bu testler atlanır; CI'da tanımlı olmak zorundadır.
 */
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
if (process.env.CI && !TEST_DATABASE_URL) {
  throw new Error("CI'da TEST_DATABASE_URL tanımlı olmalı (gerçek veritabanı testleri)");
}

/** Gerçek veritabanı var mı: `describe.runIf(HAS_TEST_DB)(...)`. */
export const HAS_TEST_DB = Boolean(TEST_DATABASE_URL);

const migrationsFolder = fileURLToPath(new URL("../../drizzle", import.meta.url));

const adminClient = () => postgres(TEST_DATABASE_URL!, { max: 1, onnotice: () => {} });

/** Geçici veritabanı: oluşturur, migration'ları uygular; `close` bağlantıyı kapatıp siler. */
export async function createTestDb(): Promise<{ db: Db; close: () => Promise<void> }> {
  const name = `kagz_test_${randomBytes(6).toString("hex")}`;
  const admin = adminClient();
  await admin.unsafe(`create database ${name}`);
  await admin.end();
  const url = new URL(TEST_DATABASE_URL!);
  url.pathname = `/${name}`;
  const { db, close } = createDb(url.toString());
  await migrate(db, { migrationsFolder });
  return {
    db,
    close: async () => {
      await close();
      const a = adminClient();
      await a.unsafe(`drop database if exists ${name} with (force)`);
      await a.end();
    },
  };
}

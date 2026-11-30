import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { loadConfig } from "../config";
import { createDb } from "./client";

const config = loadConfig();
const { db, close } = createDb(config.DATABASE_URL);
const migrationsFolder = fileURLToPath(new URL("../../drizzle", import.meta.url));

try {
  await migrate(db, { migrationsFolder });
  console.log("Migration'lar uygulandı.");
} catch (err) {
  console.error("Migration başarısız:", err);
  process.exitCode = 1;
} finally {
  await close();
}

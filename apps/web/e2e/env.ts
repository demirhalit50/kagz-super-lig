import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** Repo kökü: seed komutları ve .env buradan. */
export const ROOT = fileURLToPath(new URL("../../../", import.meta.url));

/** Kökteki .env (admin e-postası ve şifresi seed ile aynı olsun diye). */
export function loadRootEnv() {
  try {
    process.loadEnvFile(`${ROOT}.env`);
  } catch {
    // .env yoksa ortam değişkenleri kullanılır.
  }
}

/** Sunucu seed komutu: `--reset` veritabanını sıfırlar, `--play N` ilk N haftayı oynatır. */
export function seed(args: string) {
  execSync(`pnpm --filter @kagz/server seed ${args}`, { cwd: ROOT, stdio: "inherit" });
}

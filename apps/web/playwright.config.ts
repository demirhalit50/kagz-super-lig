import { defineConfig, devices } from "@playwright/test";

/**
 * Uçtan uca duman testleri (yalnızca yerelde; CI'de koşmaz).
 * Önkoşul: Postgres ve Redis açık, `pnpm db:migrate` yapılmış. Testler veritabanını
 * `pnpm seed --reset` ile sıfırlar. Çalıştırma: `pnpm --filter @kagz/web e2e`.
 */
const testEnv = {
  // Testte admin iki adımlı kodu kapalı (üretimde sunucu bunu reddeder).
  ADMIN_TOTP_REQUIRED: "false",
  VITE_API_MODE: "real",
};

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.e2e.ts",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:5173",
    ...devices["Pixel 7"],
    locale: "tr-TR",
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: "pnpm --filter @kagz/server start",
      url: "http://localhost:3000/health",
      env: testEnv,
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: "pnpm --filter @kagz/web dev --port 5173 --strictPort",
      url: "http://localhost:5173",
      env: testEnv,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});

import { describe, expect, it } from "vitest";
import { buildApp } from "./app";
import type { AppConfig } from "./config";
import type { Db } from "./db/client";
import { DEV_GAME_SEED_SECRET } from "./domain/secret-seed";

const config: AppConfig = {
  NODE_ENV: "test",
  PORT: 0,
  HOST: "127.0.0.1",
  DATABASE_URL: "postgres://x:y@localhost:5432/z",
  REDIS_URL: "redis://localhost:6379",
  SESSION_SECRET: "test-secret-test-secret",
  GAME_SEED_SECRET: DEV_GAME_SEED_SECRET,
  WEB_ORIGIN: "http://localhost:5173",
  ENABLE_SCHEDULER: false,
  TRUST_PROXY: false,
  ADMIN_TOTP_REQUIRED: false,
  SMTP_PORT: 465,
  SEED_ADMIN_EMAIL: "admin@kagz.local",
  SEED_ADMIN_PASSWORD: "admin12345",
};

const fakeDb = (healthy: boolean) =>
  ({
    execute: async () => {
      if (!healthy) throw new Error("db down");
      return [];
    },
  }) as unknown as Db;

describe("/health", () => {
  it("veritabanı çalışırken ok", async () => {
    const app = await buildApp({ db: fakeDb(true), config });
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: "ok", db: "ok" });
    const api = await app.inject({ method: "GET", url: "/api/health" });
    expect(api.json().db).toBe("ok");
  });

  it("veritabanı yokken db: down", async () => {
    const app = await buildApp({ db: fakeDb(false), config });
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.json().db).toBe("down");
  });

  it("bilinmeyen uç → 404 JSON", async () => {
    const app = await buildApp({ db: fakeDb(true), config });
    const res = await app.inject({ method: "GET", url: "/api/yok" });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe("not_found");
  });
});

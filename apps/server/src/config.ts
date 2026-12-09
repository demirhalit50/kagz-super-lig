import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { config as loadDotenv } from "dotenv";
import { z } from "zod";
import { DEV_GAME_SEED_SECRET } from "./domain/secret-seed";
import { DEV_SEED_ADMIN_PASSWORD } from "./seed-options";

// .env kök dizinde durur; pnpm --filter komutları paket dizininde çalışır.
for (const candidate of [resolve(process.cwd(), ".env"), resolve(process.cwd(), "../../.env")]) {
  if (existsSync(candidate)) {
    loadDotenv({ path: candidate });
    break;
  }
}

const bool = z.enum(["true", "false", "1", "0"]).transform((v) => v === "true" || v === "1");

/** Boş bırakılan ortam değişkeni tanımsız sayılır. */
const optionalText = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
  z.string().trim().min(1).optional(),
);

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().default(3000),
  HOST: z.string().default("0.0.0.0"),
  DATABASE_URL: z.string().url().default("postgres://kagz:kagz@localhost:5432/kagz"),
  REDIS_URL: z.string().url().default("redis://localhost:6379"),
  SESSION_SECRET: z.string().min(16).default("dev-only-session-secret-change-me"),
  /** Gizli değer üreten RNG tohumlarının anahtarı (bkz. `domain/secret-seed.ts`). */
  GAME_SEED_SECRET: z.string().min(16).default(DEV_GAME_SEED_SECRET),
  WEB_ORIGIN: z.string().default("http://localhost:5173"),
  ENABLE_SCHEDULER: bool.default("true"),
  /**
   * Adminler iki faktörlü doğrulamayı kurmak zorunda mı. Üretimde her zaman true olmalı; yalnızca
   * yerel geliştirmede false yapılır (kurulum yapmış admin için kod her durumda istenir).
   */
  ADMIN_TOTP_REQUIRED: bool.default("true"),
  /** Sunucu ters vekil (nginx vb.) arkasındaysa true: istemci IP'si X-Forwarded-For'dan okunur. */
  TRUST_PROXY: bool.default("false"),
  /**
   * Yapay zeka spikerin OpenRouter anahtarı. Yalnızca burada (ortam değişkeni) durur: veritabanına,
   * yanıta, kayıtlara ve işlem kaydına yazılmaz. Tanımlı değilse spiker açılamaz, oyun etkilenmez.
   */
  OPENROUTER_API_KEY: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.string().trim().min(1).optional(),
  ),
  /**
   * Sesli lobiler (LiveKit, repo dışında kurulur). Adres istemciye gider (wss://…); anahtar ve
   * gizli anahtar yalnızca sunucuda kalır. Üçü de tanımlı değilse ses odaları kapalı görünür.
   */
  LIVEKIT_URL: optionalText,
  LIVEKIT_API_KEY: optionalText,
  LIVEKIT_API_SECRET: optionalText,
  /**
   * E-posta (GAME_DESIGN › Teknik notlar › E-posta): ligin Gmail hesabından SMTP. Hesap ve uygulama
   * şifresi yalnızca burada (ortam değişkeni) durur: veritabanına, yanıta, kayıtlara yazılmaz.
   * Sunucu, kullanıcı ve şifreden biri ya da gönderen adresi eksikse e-posta kapalıdır.
   */
  SMTP_HOST: optionalText,
  SMTP_PORT: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.coerce.number().int().min(1).max(65535).default(465),
  ),
  SMTP_USER: optionalText,
  SMTP_PASS: optionalText,
  /** Gönderen, ör. `KAGZ Süper Lig <lig@gmail.com>`. */
  MAIL_FROM: optionalText,
  /**
   * Telefon bildirimi (Web Push; GAME_DESIGN › Teknik notlar › Telefon bildirimi). Anahtar çifti
   * yalnızca burada (ortam değişkeni) durur; genel anahtar tarayıcıya gider, özel anahtar hiçbir
   * yere yazılmaz. İkisinden biri eksikse bildirim kapalıdır, oyun etkilenmez.
   */
  VAPID_PUBLIC_KEY: optionalText,
  VAPID_PRIVATE_KEY: optionalText,
  /**
   * Riskli admin işlemlerinden (lig sıfırlama, sezon başlatma, iptal, yeniden başlatma) önce
   * `pg_dump` yedeğinin yazılacağı klasör (bkz. `backup/pre-risky.ts`). Tanımlı değilse yedek
   * alınmaz; tanımlıysa ve yedek alınamazsa işlem yapılmaz.
   */
  BACKUP_DIR: optionalText,
  SEED_ADMIN_EMAIL: z.string().email().default("admin@kagz.local"),
  SEED_ADMIN_PASSWORD: z.string().min(8).default(DEV_SEED_ADMIN_PASSWORD),
});

export type AppConfig = z.infer<typeof EnvSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    console.error("Geçersiz ortam değişkenleri:", parsed.error.flatten().fieldErrors);
    process.exit(1);
  }
  if (parsed.data.NODE_ENV === "production" && parsed.data.SESSION_SECRET.startsWith("dev-only")) {
    console.error("Üretimde SESSION_SECRET ayarlanmalı.");
    process.exit(1);
  }
  if (
    parsed.data.NODE_ENV === "production" &&
    parsed.data.GAME_SEED_SECRET === DEV_GAME_SEED_SECRET
  ) {
    console.error(
      "Üretimde GAME_SEED_SECRET ayarlanmalı: oyuncuların gizli değerlerini koruyan anahtar.",
    );
    process.exit(1);
  }
  if (parsed.data.NODE_ENV === "production" && !parsed.data.ADMIN_TOTP_REQUIRED) {
    console.error("Üretimde ADMIN_TOTP_REQUIRED kapatılamaz (admin girişi iki faktörlü olmalı).");
    process.exit(1);
  }
  return parsed.data;
}

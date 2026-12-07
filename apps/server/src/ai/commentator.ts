import {
  CommentatorSettingsSchema,
  type CommentatorFeature,
  type CommentatorSettings,
  type CommentatorState,
  type User,
} from "@kagz/shared";
import { desc, eq, sql } from "drizzle-orm";
import { writeAudit } from "../audit/audit";
import type { AppConfig } from "../config";
import type { Db } from "../db/client";
import { aiRequests, settings } from "../db/schema";
import { HttpError } from "../http/errors";
import { COMMENTATOR_DEFAULTS } from "../settings/defaults";
import { getSetting } from "../settings/service";
import { openRouterClient } from "./openrouter";
import { AiProviderError, type AiClients } from "./provider";

/**
 * Yapay zeka spikerin ayarları, aylık harcaması ve dil modeline giden tek kapı (`generate`).
 *
 * - Ayarlar `settings` tablosunda `commentator` anahtarında durur; denge ayarları listesinde
 *   görünmez, yalnızca buradaki uçla ve gerekçeyle değişir (`commentator.update` işlem kaydı).
 * - Her istek `ai_requests` tablosuna yazılır; aylık harcama oradan toplanır. Sınır dolunca yeni
 *   istek gönderilmez (oyun etkilenmez), ay değişince kendiliğinden yeniden başlar.
 * - Dil modeline gizli oyuncu değerleri (PO, GK, yaşlanma profili) gönderilmez: istemi kuran kod
 *   yalnızca herkese açık veriyi kullanmalıdır.
 */
const SETTINGS_KEY = "commentator";
const ERROR_MAX = 300;

/** Ortam değişkenlerinden istemciler: anahtarı tanımlı olmayan sağlayıcı listede yoktur. */
export function aiClientsFromConfig(config: Pick<AppConfig, "OPENROUTER_API_KEY">): AiClients {
  return config.OPENROUTER_API_KEY
    ? { openrouter: openRouterClient(config.OPENROUTER_API_KEY) }
    : {};
}

/**
 * 2026-12-02'den önce kaydedilmiş ayar: kaldırılan `features.discord` atılır, eski `claude` / `gpt`
 * sağlayıcısı OpenRouter olur (bkz. shared `commentator.ts`). Böylece eski kayıt şemadan geçer ve
 * yöneticinin ayarları (açık/kapalı, bütçe, spiker) varsayılana dönmez.
 */
function upgradeStored(value: unknown): unknown {
  if (typeof value !== "object" || value === null) return value;
  const v = value as Record<string, unknown>;
  const features =
    typeof v.features === "object" && v.features !== null
      ? (({ discord: _discord, ...rest }) => rest)(v.features as Record<string, unknown>)
      : v.features;
  return {
    ...v,
    ...(v.provider === "claude" || v.provider === "gpt" ? { provider: "openrouter" } : {}),
    features,
  };
}

export async function commentatorSettings(db: Db): Promise<CommentatorSettings> {
  const [row] = await db.select().from(settings).where(eq(settings.key, SETTINGS_KEY));
  const parsed = row ? CommentatorSettingsSchema.safeParse(upgradeStored(row.value)) : null;
  return parsed?.success ? parsed.data : COMMENTATOR_DEFAULTS;
}

/** Harcama ayı: lig saat dilimindeki "YYYY-AA". */
export function usageMonth(now: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit" })
    .format(now)
    .slice(0, 7);
}

async function monthlyUsage(db: Db, now: Date) {
  const month = usageMonth(now, await getSetting(db, "league.timezone"));
  const [sum] = await db
    .select({
      spentUsd: sql<number>`coalesce(sum(${aiRequests.costUsd}), 0)::float8`,
      requests: sql<number>`count(*)::int`,
    })
    .from(aiRequests)
    .where(eq(aiRequests.month, month));
  return { month, spentUsd: sum?.spentUsd ?? 0, requests: sum?.requests ?? 0 };
}

export async function commentatorState(
  db: Db,
  clients: AiClients,
  now: Date,
): Promise<CommentatorState> {
  const usage = await monthlyUsage(db, now);
  // Son üretim: ay değişse de en son isteğin zamanı ve (varsa) hatası gösterilir.
  const [last] = await db.select().from(aiRequests).orderBy(desc(aiRequests.id)).limit(1);
  return {
    settings: await commentatorSettings(db),
    usage: {
      ...usage,
      lastRunAt: last ? last.createdAt.toISOString() : null,
      lastError: last?.error ?? null,
    },
    keys: { openrouter: Boolean(clients.openrouter) },
  };
}

/**
 * Spiker ayarlarını değiştirir. 400 `no_changes`; spiker açıkken seçili sağlayıcının anahtarı
 * sunucuda yoksa 409 `provider_key_missing`. İşlem kaydına yalnızca değişen üst düzey alanlar
 * yazılır (`after` ayrıca gerekçeyi taşır).
 */
export async function updateCommentator(
  db: Db,
  clients: AiClients,
  input: {
    settings: CommentatorSettings;
    reason: string;
    actor: Pick<User, "id" | "email"> | null;
    now: Date;
  },
): Promise<CommentatorState> {
  const next = input.settings;
  await db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    // Eşzamanlı iki güncelleme aynı "önceki" değeri görmesin.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"settings:" + SETTINGS_KEY}))`);
    const before = await commentatorSettings(tx);
    const changed = (Object.keys(next) as (keyof CommentatorSettings)[]).filter(
      (k) => !sameJson(next[k], before[k]),
    );
    if (changed.length === 0) throw new HttpError(400, "no_changes", "Hiçbir alan değişmedi");
    if (next.enabled && !clients[next.provider]) {
      throw new HttpError(
        409,
        "provider_key_missing",
        "Bu sağlayıcının anahtarı sunucuda tanımlı değil",
      );
    }
    await tx
      .insert(settings)
      .values({ key: SETTINGS_KEY, value: next, updatedBy: input.actor?.id ?? null })
      .onConflictDoUpdate({
        target: settings.key,
        set: { value: next, updatedBy: input.actor?.id ?? null, updatedAt: input.now },
      });
    const pick = (s: CommentatorSettings) => Object.fromEntries(changed.map((k) => [k, s[k]]));
    await writeAudit(tx, {
      actor: input.actor,
      action: "commentator.update",
      target: "spiker",
      before: pick(before),
      after: { ...pick(next), reason: input.reason },
    });
  });
  return commentatorState(db, clients, input.now);
}

/** Anahtar sırasından bağımsız karşılaştırma (jsonb anahtarları yeniden sıralayabilir). */
function sameJson(a: unknown, b: unknown): boolean {
  const stable = (v: unknown): unknown =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v as Record<string, unknown>)
            .sort(([x], [y]) => x.localeCompare(y))
            .map(([k, x]) => [k, stable(x)]),
        )
      : v;
  return JSON.stringify(stable(a)) === JSON.stringify(stable(b));
}

export type AiFeature = CommentatorFeature | "comparison";

export interface GenerateInput {
  /** Hangi özellik için (kapalıysa üretilmez). `comparison`: elle çalıştırılan model karşılaştırması. */
  feature: AiFeature;
  /** `routine`: ucuz model (anlatım, kısa haber); `featured`: kaliteli model (manşet, röportaj). */
  tier: "routine" | "featured";
  system: string;
  prompt: string;
  maxOutputTokens: number;
  temperature?: number;
  json?: boolean;
  /** İsteğin konusu (ör. maç kimliği); kayıtta görünür. */
  subject?: string | null;
  /** Ayardaki model yerine bu modelle yaz (model karşılaştırması). */
  model?: string;
  now: Date;
}

export type GenerateOutcome =
  | {
      ok: true;
      text: string;
      model: string;
      costUsd: number;
      inputTokens: number;
      outputTokens: number;
      durationMs: number;
      /**
       * Yanıt, daha geniş sınırla yeniden istendiği halde belirteç sınırında kesildi: metin
       * eksiktir (çağıran yarım metni tam diye kaydetmemeli).
       */
      truncated: boolean;
    }
  | {
      ok: false;
      /**
       * `disabled`: spiker kapalı; `feature_off`: bu özellik kapalı; `key_missing`: sağlayıcının
       * anahtarı yok; `budget_exhausted`: aylık sınır doldu; `provider_error`: istek gönderildi,
       * başarısız oldu (kayda hata olarak geçti).
       */
      reason: "disabled" | "feature_off" | "key_missing" | "budget_exhausted" | "provider_error";
      message: string;
    };

type BlockedReason = Exclude<Extract<GenerateOutcome, { ok: false }>["reason"], "provider_error">;

/**
 * Şu an bu özellik için üretim yapılamıyorsa nedeni (spiker kapalı, özellik kapalı, anahtar yok,
 * aylık sınır doldu); yapılabiliyorsa null. Model karşılaştırması elle çalıştırılır: spiker
 * kapalıyken de denenebilir, aylık sınır ona da uygulanır.
 */
export async function blockedReason(
  db: Db,
  clients: AiClients,
  feature: AiFeature,
  now: Date,
  config?: CommentatorSettings,
): Promise<{ reason: BlockedReason; message: string } | null> {
  const s = config ?? (await commentatorSettings(db));
  if (feature !== "comparison") {
    if (!s.enabled) return { reason: "disabled", message: "Spiker kapalı" };
    if (!s.features[feature]) return { reason: "feature_off", message: "Bu özellik kapalı" };
  }
  if (!clients[s.provider]) {
    return { reason: "key_missing", message: "Sağlayıcının anahtarı sunucuda yok" };
  }
  const usage = await monthlyUsage(db, now);
  if (usage.spentUsd >= s.monthlyBudgetUsd) {
    return { reason: "budget_exhausted", message: "Aylık harcama sınırı doldu" };
  }
  return null;
}

/** Belirteç sınırında kesilen yanıt bir kez, sınırın bu katıyla yeniden istenir. */
export const TRUNCATED_RETRY_FACTOR = 2;
const TRUNCATED = "Yanıt belirteç sınırında kesildi";

/**
 * Dil modelinden bir metin ister. Göndermeden önce spikerin açık, özelliğin açık, anahtarın
 * tanımlı ve aylık sınırın dolmamış olduğuna bakar; gönderilen her isteği (hata dahil) kaydeder.
 * Yanıt belirteç sınırında kesildiyse (uzun yazan ya da akıl yürüten model) bir kez daha, iki kat
 * sınırla ister; kesilen isteğin ücreti de kayda ve toplam ücrete yazılır. Hata fırlatmaz: çağıran,
 * üretim olmadığında oyunun kalanını etkilemeden devam eder.
 */
export async function generate(
  db: Db,
  clients: AiClients,
  input: GenerateInput,
): Promise<GenerateOutcome> {
  const config = await commentatorSettings(db);
  const blocked = await blockedReason(db, clients, input.feature, input.now, config);
  if (blocked) return { ok: false, ...blocked };
  const client = clients[config.provider]!;
  const month = usageMonth(input.now, await getSetting(db, "league.timezone"));

  const model =
    input.model ?? (input.tier === "featured" ? config.featuredModel : config.routineModel);
  const row = {
    month,
    feature: input.feature,
    subject: input.subject ?? null,
    provider: client.provider,
    model,
    createdAt: input.now,
  };

  /** Tek istek: kaydeder; sağlayıcı hatasında `provider_error` sonucunu döner. */
  const attempt = async (maxOutputTokens: number, retried: boolean) => {
    const started = Date.now();
    try {
      const completion = await client.complete({
        model,
        system: input.system,
        prompt: input.prompt,
        maxOutputTokens,
        ...(input.temperature === undefined ? {} : { temperature: input.temperature }),
        ...(input.json === undefined ? {} : { json: input.json }),
      });
      const durationMs = Date.now() - started;
      let costUsd = completion.costUsd;
      if (costUsd === null) {
        const price = await getSetting(db, "commentator.fallbackPrice");
        costUsd =
          (completion.inputTokens * price.inputPerMTok +
            completion.outputTokens * price.outputPerMTok) /
          1_000_000;
      }
      const truncated = completion.truncated === true;
      await db.insert(aiRequests).values({
        ...row,
        inputTokens: completion.inputTokens,
        outputTokens: completion.outputTokens,
        costUsd,
        durationMs,
        ...(truncated
          ? { error: retried ? TRUNCATED : `${TRUNCATED}; daha geniş sınırla yeniden istendi` }
          : {}),
      });
      return { ok: true as const, completion, costUsd, durationMs, truncated };
    } catch (err) {
      // Sağlayıcının iletisi istemcide temizlenir; beklenmeyen hatanın ayrıntısı kayda yazılmaz.
      const message = (
        err instanceof AiProviderError ? err.message : "Beklenmeyen hata (üretim yapılamadı)"
      ).slice(0, ERROR_MAX);
      await db
        .insert(aiRequests)
        .values({ ...row, durationMs: Date.now() - started, error: message });
      return { ok: false as const, reason: "provider_error" as const, message };
    }
  };

  const first = await attempt(input.maxOutputTokens, false);
  if (!first.ok) return first;
  const spent = [first];
  let last = first;
  if (first.truncated) {
    const second = await attempt(input.maxOutputTokens * TRUNCATED_RETRY_FACTOR, true);
    if (!second.ok) return second;
    spent.push(second);
    last = second;
  }
  // Sınırın tamamı düşünmeye gitti: yazılmış metin yok.
  if (!last.completion.text) return { ok: false, reason: "provider_error", message: TRUNCATED };
  const sum = (pick: (a: (typeof spent)[number]) => number) =>
    spent.reduce((total, a) => total + pick(a), 0);
  return {
    ok: true,
    text: last.completion.text,
    model: last.completion.model,
    costUsd: sum((a) => a.costUsd),
    inputTokens: sum((a) => a.completion.inputTokens),
    outputTokens: sum((a) => a.completion.outputTokens),
    durationMs: sum((a) => a.durationMs),
    truncated: last.truncated,
  };
}

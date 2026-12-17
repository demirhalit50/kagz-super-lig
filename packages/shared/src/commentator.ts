import { z } from "zod";
import { ADMIN_REASON_MAX, ADMIN_REASON_MIN } from "./admin";
import { IsoDateTimeSchema } from "./common";

/**
 * Admin panelinde spiker ayarları (GAME_DESIGN › Yapay zeka spiker, Admin paneli). Sağlayıcı tek
 * arayüzün arkasındadır; rutin metinler ucuz modelle, öne çıkan içerikler kaliteli modelle
 * yazılır. Aylık harcama izlenir.
 *
 * - **API anahtarları asla istemciye gitmez** ve panelden girilmez; sunucunun ortam
 *   değişkenlerindedir. Yanıt yalnızca anahtarın tanımlı olup olmadığını söyler (`keys`).
 * - Her değişiklik gerekçeyle `audit_log`'a yazılır (`commentator.update`, önceki/sonraki değer).
 *
 * Halit kararları (öneri, 2026-12-01):
 * - Aylık bütçe dolunca yeni üretim durur (`usage.spentUsd >= monthlyBudgetUsd`); maçlar ve oyun
 *   etkilenmez, anlatım "kısa anlatım"a, haberler sistem haberlerine düşer. Ay başında sıfırlanır.
 * - Anahtarı tanımlı olmayan sağlayıcıyla spiker açılamaz: 409 `provider_key_missing`.
 * - Harcama gerçek para olduğu için ABD doları (sağlayıcıların faturası).
 *
 * Hamıbıra kararları (2026-12-02):
 * - **Tek sağlayıcı OpenRouter'dır:** tek anahtarla Claude, GPT ve diğer modeller. Hangi modelin
 *   yazacağını `routineModel` / `featuredModel` belirler; değerler OpenRouter model kimliğidir
 *   (ör. `anthropic/claude-haiku-5.5`).
 * - **Discord botu yok:** sonuçlar, anlatım ve haberler yalnızca sitededir.
 *
 * Eski `claude` / `gpt` sağlayıcıları ve `features.discord` kaldırıldı (2026-12-02).
 */

export const AI_PROVIDERS = ["openrouter"] as const;
export const AiProviderSchema = z.enum(AI_PROVIDERS);
export type AiProvider = z.infer<typeof AiProviderSchema>;
export const AI_PROVIDER_LABELS: Record<AiProvider, string> = {
  openrouter: "OpenRouter",
};

export const COMMENTATOR_FEATURES = ["matchCommentary", "news", "social"] as const;
export type CommentatorFeature = (typeof COMMENTATOR_FEATURES)[number];
export const COMMENTATOR_FEATURE_LABELS: Record<CommentatorFeature, string> = {
  matchCommentary: "Maç anlatımı",
  news: "Haberler ve dedikodular",
  social: "Sosyal akış",
};

const ModelSchema = z.string().trim().min(1).max(100);

export const CommentatorSettingsSchema = z
  .object({
    enabled: z.boolean(),
    provider: AiProviderSchema,
    /** Rutin metinler (maç anlatımı, kısa haberler) için ucuz model. */
    routineModel: ModelSchema,
    /** Öne çıkan içerikler (manşet, haftanın golü, röportaj) için kaliteli model. */
    featuredModel: ModelSchema,
    persona: z
      .object({
        name: z.string().trim().min(1).max(40),
        /** Spikerin karakteri, dil modeline verilen kısa tarif. */
        style: z.string().trim().max(500),
      })
      .strict(),
    monthlyBudgetUsd: z.number().min(0).max(10_000),
    features: z
      .object({
        matchCommentary: z.boolean(),
        news: z.boolean(),
        /** Sosyal akış (feed.ts); sonradan eklendi, kayıtlı eski ayarlarda yoksa açık. */
        social: z.boolean().default(true),
      })
      .strict(),
  })
  .strict();
export type CommentatorSettings = z.infer<typeof CommentatorSettingsSchema>;

export const CommentatorStateSchema = z
  .object({
    settings: CommentatorSettingsSchema,
    usage: z
      .object({
        /** "YYYY-MM" (İstanbul). */
        month: z.string().regex(/^\d{4}-\d{2}$/),
        spentUsd: z.number().min(0),
        requests: z.number().int().min(0),
        lastRunAt: IsoDateTimeSchema.nullable(),
        /** Son üretimdeki hata (kısa, anahtar içermez); yoksa null. */
        lastError: z.string().max(300).nullable(),
      })
      .strict(),
    /**
     * Sağlayıcı anahtarı sunucuda tanımlı mı (anahtarın kendisi asla). Listede olmayan sağlayıcının
     * anahtarı yoktur.
     */
    keys: z.partialRecord(AiProviderSchema, z.boolean()),
  })
  .strict();
export type CommentatorState = z.infer<typeof CommentatorStateSchema>;

export const UpdateCommentatorBodySchema = z
  .object({
    settings: CommentatorSettingsSchema,
    reason: z.string().trim().min(ADMIN_REASON_MIN).max(ADMIN_REASON_MAX),
  })
  .strict();

/** Güncelleme hataları: 409 `provider_key_missing`, 400 `no_changes`. */
export const UPDATE_COMMENTATOR_ERROR_CODES = ["provider_key_missing", "no_changes"] as const;

/**
 * Mock spiker ayarları. Kullanım rakamları SAHTE. Sunucu gibi: tek sağlayıcı OpenRouter (anahtarı
 * tanımlı); Claude ve GPT seçilip açılırsa 409 `provider_key_missing`. Model adları OpenRouter kimliği.
 */
import type { CommentatorSettings, CommentatorState } from "@kagz/shared";

const DEFAULTS: CommentatorSettings = {
  enabled: true,
  provider: "openrouter",
  routineModel: "anthropic/claude-haiku-5.5",
  featuredModel: "anthropic/claude-sonnet-5.5",
  persona: {
    name: "Spiker Rıza",
    style:
      "Trol, esprili ama kırıcı olmayan bir futbol spikeri. Kısa cümleler, abartılı benzetmeler.",
  },
  monthlyBudgetUsd: 20,
  features: { matchCommentary: true, news: true, social: true },
};

let settings: CommentatorSettings = structuredClone(DEFAULTS);
export const resetCommentator = () => {
  settings = structuredClone(DEFAULTS);
};

export function commentatorState(now = Date.now()): CommentatorState {
  const d = new Date(now);
  return {
    settings,
    usage: {
      month: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`,
      spentUsd: 7.42,
      requests: 312,
      lastRunAt: new Date(now - 20 * 3_600_000).toISOString(),
      lastError: null,
    },
    keys: { openrouter: true },
  };
}

export type CommentatorOutcome =
  | { ok: true; before: Partial<CommentatorSettings>; after: Partial<CommentatorSettings> }
  | { ok: false; status: 400 | 409; code: string; message: string };

/** Değişen üst düzey alanları döndürür (işlem kaydı için). */
export function updateCommentator(next: CommentatorSettings): CommentatorOutcome {
  const keys = (Object.keys(next) as (keyof CommentatorSettings)[]).filter(
    (k) => JSON.stringify(next[k]) !== JSON.stringify(settings[k]),
  );
  if (keys.length === 0) {
    return { ok: false, status: 400, code: "no_changes", message: "Hiçbir alan değişmedi" };
  }
  if (next.enabled && !commentatorState().keys[next.provider]) {
    return {
      ok: false,
      status: 409,
      code: "provider_key_missing",
      message: "Bu sağlayıcının anahtarı sunucuda tanımlı değil",
    };
  }
  const pick = (s: CommentatorSettings) => Object.fromEntries(keys.map((k) => [k, s[k]]));
  const before = pick(settings);
  settings = structuredClone(next);
  return { ok: true, before, after: pick(settings) };
}

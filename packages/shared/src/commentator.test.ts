import { describe, expect, it } from "vitest";
import {
  AI_PROVIDERS,
  AI_PROVIDER_LABELS,
  COMMENTATOR_FEATURES,
  CommentatorSettingsSchema,
  CommentatorStateSchema,
  type CommentatorSettings,
} from "./commentator";

const SETTINGS: CommentatorSettings = {
  enabled: true,
  provider: "openrouter",
  routineModel: "anthropic/claude-haiku-5.5",
  featuredModel: "anthropic/claude-haiku-5.5",
  persona: { name: "Spiker Rıza", style: "Trol ama kırıcı değil." },
  monthlyBudgetUsd: 2,
  features: { matchCommentary: true, news: true, social: true },
};
const USAGE = { month: "2026-12", spentUsd: 0.12, requests: 54, lastRunAt: null, lastError: null };

describe("spiker ayarları sözleşmesi", () => {
  it("OpenRouter ilk ve asıl sağlayıcıdır; Discord bir özellik değildir", () => {
    expect(AI_PROVIDERS[0]).toBe("openrouter");
    expect(AI_PROVIDER_LABELS.openrouter).toBe("OpenRouter");
    expect(COMMENTATOR_FEATURES).toEqual(["matchCommentary", "news", "social"]);
    expect(CommentatorSettingsSchema.parse(SETTINGS)).toEqual(SETTINGS);
    // Sosyal akış sonradan eklendi: kayıtlı eski ayarda yoksa açık sayılır.
    const old = { ...SETTINGS, features: { matchCommentary: true, news: false } };
    expect(CommentatorSettingsSchema.parse(old).features).toEqual({
      matchCommentary: true,
      news: false,
      social: true,
    });
  });

  it("sunucunun yanıtı: yalnızca tanımlı sağlayıcının anahtar durumu", () => {
    const state = { settings: SETTINGS, usage: USAGE, keys: { openrouter: true } };
    expect(CommentatorStateSchema.parse(state)).toEqual(state);
    // Anahtarın kendisi ya da bilinmeyen bir sağlayıcı yanıta giremez.
    expect(
      CommentatorStateSchema.safeParse({ ...state, keys: { openrouter: "sk-or-gizli" } }).success,
    ).toBe(false);
    expect(CommentatorStateSchema.safeParse({ ...state, keys: { baska: true } }).success).toBe(
      false,
    );
    expect(CommentatorStateSchema.safeParse({ ...state, apiKey: "sk-or-gizli" }).success).toBe(
      false,
    );
  });

  it("eski sağlayıcılar ve Discord kaldırıldı", () => {
    const bad = (settings: object) =>
      CommentatorStateSchema.safeParse({ settings, usage: USAGE, keys: {} }).success;
    expect(bad({ ...SETTINGS, provider: "claude" })).toBe(false);
    expect(
      bad({ ...SETTINGS, features: { matchCommentary: true, news: true, discord: true } }),
    ).toBe(false);
    expect(bad(SETTINGS)).toBe(true);
  });

  it("ayar sınırları: bütçe eksi olamaz, model boş olamaz, fazladan alan reddedilir", () => {
    const bad = (over: object) => CommentatorSettingsSchema.safeParse({ ...SETTINGS, ...over });
    expect(bad({ monthlyBudgetUsd: -1 }).success).toBe(false);
    expect(bad({ routineModel: " " }).success).toBe(false);
    expect(bad({ provider: "baska" }).success).toBe(false);
    expect(bad({ apiKey: "sk-or-gizli" }).success).toBe(false);
  });
});

import {
  CommentatorStateSchema,
  type CommentatorSettings,
  type CommentatorState,
} from "@kagz/shared";
import { desc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { aiClientsFromConfig, generate, type GenerateInput } from "../ai/commentator";
import { AiProviderError } from "../ai/provider";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { aiRequests, auditLog, settings } from "../db/schema";
import { COMMENTATOR_DEFAULTS } from "../settings/defaults";
import { fakeAiClient } from "../test/ai";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, login, seedTestLeague, testConfig, type TestClub } from "../test/league";

const KEY = "sk-or-test-cok-gizli-anahtar";
const REASON = "Spiker ayarı denemesi";
// İstanbul'da 15 Aralık 2026 öğlen.
const NOW = new Date("2026-12-15T09:00:00Z");

describe.runIf(HAS_TEST_DB)("spiker ayarları ve harcama takibi (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  /** Anahtarı olmayan sunucu. */
  let bare: FastifyInstance;
  /** Sahte istemcili (anahtarı tanımlı gibi davranan) sunucu. */
  let app: FastifyInstance;
  let A: TestClub;
  let adminCookie: string;
  let userCookie: string;
  let clock = NOW;
  const ai = fakeAiClient();
  const clients = { openrouter: ai };

  const state = async (server = app): Promise<CommentatorState> => {
    const res = await server.inject({
      method: "GET",
      url: "/api/admin/commentator",
      headers: { cookie: adminCookie },
    });
    expect(res.statusCode).toBe(200);
    return CommentatorStateSchema.parse(res.json());
  };
  const put = (next: CommentatorSettings, server = app, reason = REASON) =>
    server.inject({
      method: "PUT",
      url: "/api/admin/commentator",
      headers: { cookie: adminCookie },
      payload: { settings: next, reason },
    });
  const errorCode = (res: { json: () => unknown }) =>
    (res.json() as { error: { code: string } }).error.code;
  const ASK = {
    feature: "matchCommentary",
    tier: "routine",
    system: "Sen bir spikersin.",
    prompt: "Maçı anlat.",
    maxOutputTokens: 400,
  } satisfies Omit<GenerateInput, "now">;
  const ask = (over: Partial<GenerateInput> = {}) =>
    generate(db, clients, { ...ASK, now: clock, ...over });
  const save = (value: CommentatorSettings) =>
    db
      .insert(settings)
      .values({ key: "commentator", value })
      .onConflictDoUpdate({ target: settings.key, set: { value } });
  const ON: CommentatorSettings = { ...COMMENTATOR_DEFAULTS, enabled: true };

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    const admin = await addAdmin(db);
    bare = await buildApp({ db, config: testConfig });
    app = await buildApp({ db, config: testConfig, ai: clients, now: () => clock });
    adminCookie = await login(app, admin);
    userCookie = await login(app, A.email);
  });

  afterAll(async () => {
    await bare.close();
    await app.close();
    await close();
  });

  beforeEach(async () => {
    clock = NOW;
    ai.requests.length = 0;
    ai.reply = () => ({});
    await db.delete(aiRequests);
    await db.delete(settings).where(eq(settings.key, "commentator"));
  });

  it("yalnızca adminlere açıktır", async () => {
    for (const cookie of [undefined, userCookie]) {
      const res = await app.inject({
        method: "GET",
        url: "/api/admin/commentator",
        headers: cookie ? { cookie } : {},
      });
      expect(res.statusCode).toBe(cookie ? 403 : 401);
    }
    const res = await app.inject({
      method: "PUT",
      url: "/api/admin/commentator",
      headers: { cookie: userCookie },
      payload: { settings: ON, reason: REASON },
    });
    expect(res.statusCode).toBe(403);
  });

  it("varsayılan: kapalı, OpenRouter, sıfır harcama; anahtar yoksa öyle görünür", async () => {
    const s = await state(bare);
    expect(s.settings).toEqual(COMMENTATOR_DEFAULTS);
    expect(s.settings.enabled).toBe(false);
    expect(s.settings.provider).toBe("openrouter");
    expect(s.usage).toEqual({
      month: "2026-12",
      spentUsd: 0,
      requests: 0,
      lastRunAt: null,
      lastError: null,
    });
    expect(s.keys).toEqual({ openrouter: false });
    expect((await state(app)).keys).toEqual({ openrouter: true });
  });

  it("anahtarın kendisi hiçbir yanıtta yoktur", async () => {
    const keyed = await buildApp({ db, config: { ...testConfig, OPENROUTER_API_KEY: KEY } });
    try {
      expect(aiClientsFromConfig({ OPENROUTER_API_KEY: KEY }).openrouter).toBeDefined();
      expect(aiClientsFromConfig({}).openrouter).toBeUndefined();
      const get = await keyed.inject({
        method: "GET",
        url: "/api/admin/commentator",
        headers: { cookie: adminCookie },
      });
      expect(CommentatorStateSchema.parse(get.json()).keys).toEqual({ openrouter: true });
      expect(get.body).not.toContain(KEY);
      const res = await put({ ...ON, monthlyBudgetUsd: 3 }, keyed);
      expect(res.statusCode).toBe(200);
      expect(res.body).not.toContain(KEY);
      const audit = await db.select().from(auditLog).orderBy(desc(auditLog.id)).limit(1);
      expect(JSON.stringify(audit)).not.toContain(KEY);
    } finally {
      await keyed.close();
    }
  });

  it("anahtarı olmayan sağlayıcıyla spiker açılamaz; kapalıyken ayar değişir", async () => {
    const res = await put(ON, bare);
    expect(res.statusCode).toBe(409);
    expect(errorCode(res)).toBe("provider_key_missing");
    expect((await state(bare)).settings.enabled).toBe(false);

    // Doğrudan sağlayıcılar (kaldırılacak) sunucuda hiç yoktur.
    const gpt = await put({ ...ON, provider: "gpt" });
    expect(gpt.statusCode).toBe(409);
    expect(errorCode(gpt)).toBe("provider_key_missing");

    const off = await put({ ...COMMENTATOR_DEFAULTS, monthlyBudgetUsd: 5 }, bare);
    expect(off.statusCode).toBe(200);
    expect(CommentatorStateSchema.parse(off.json()).settings.monthlyBudgetUsd).toBe(5);
  });

  it("değişiklik gerekçeyle işlem kaydına yazılır: yalnızca değişen alanlar", async () => {
    const next: CommentatorSettings = {
      ...ON,
      routineModel: "openai/gpt-6-luna",
      persona: { ...ON.persona, name: "Spiker Cevdet" },
    };
    const res = await put(next);
    expect(res.statusCode).toBe(200);
    expect(CommentatorStateSchema.parse(res.json()).settings).toEqual(next);
    expect((await state()).settings).toEqual(next);

    const [audit] = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "commentator.update"))
      .orderBy(desc(auditLog.id))
      .limit(1);
    expect(audit!.target).toBe("spiker");
    expect(audit!.actorEmail).toBe("yonetici@test.local");
    expect(audit!.before).toEqual({
      enabled: false,
      routineModel: COMMENTATOR_DEFAULTS.routineModel,
      persona: COMMENTATOR_DEFAULTS.persona,
    });
    expect(audit!.after).toEqual({
      enabled: true,
      routineModel: "openai/gpt-6-luna",
      persona: { ...ON.persona, name: "Spiker Cevdet" },
      reason: REASON,
    });

    const same = await put(next);
    expect(same.statusCode).toBe(400);
    expect(errorCode(same)).toBe("no_changes");
  });

  it("gövde doğrulanır: gerekçe zorunlu, bilinmeyen alan reddedilir", async () => {
    expect((await put(ON, app, "x")).statusCode).toBe(400);
    const extra = await app.inject({
      method: "PUT",
      url: "/api/admin/commentator",
      headers: { cookie: adminCookie },
      payload: { settings: { ...ON, apiKey: KEY }, reason: REASON },
    });
    expect(extra.statusCode).toBe(400);
    expect((await put({ ...ON, monthlyBudgetUsd: -1 })).statusCode).toBe(400);
  });

  it("Discord seçeneği yok sayılır: saklanmaz, yanıtta dönmez, değişiklik sayılmaz", async () => {
    const withDiscord = { ...ON, features: { ...ON.features, discord: true } };
    const res = await put(withDiscord);
    expect(res.statusCode).toBe(200);
    expect(CommentatorStateSchema.parse(res.json()).settings.features).toEqual({
      matchCommentary: true,
      news: true,
    });
    const again = await put({ ...ON, features: { ...ON.features, discord: false } });
    expect(again.statusCode).toBe(400);
    expect(errorCode(again)).toBe("no_changes");
  });

  it("üretim: spiker kapalıyken, özellik kapalıyken ve anahtar yokken istek gitmez", async () => {
    expect(await ask()).toMatchObject({ ok: false, reason: "disabled" });

    await save({ ...ON, features: { matchCommentary: false, news: true } });
    expect(await ask()).toMatchObject({ ok: false, reason: "feature_off" });
    expect(await ask({ feature: "news" })).toMatchObject({ ok: true });

    await save(ON);
    const noKey = await generate(db, {}, { ...ASK, feature: "news", now: clock });
    expect(noKey).toMatchObject({ ok: false, reason: "key_missing" });
    expect(ai.requests).toHaveLength(1);
    expect(await db.select().from(aiRequests)).toHaveLength(1);
  });

  it("üretim: model kademeye göre seçilir, istek ve ücret kaydedilir", async () => {
    await save({ ...ON, routineModel: "ucuz/model", featuredModel: "kaliteli/model" });
    ai.reply = (r) => ({
      text: `yazan: ${r.model}`,
      costUsd: r.model === "ucuz/model" ? 0.01 : 0.2,
    });

    const routine = await ask({ subject: "mac-1", temperature: 0.8, json: true });
    expect(routine).toMatchObject({ ok: true, text: "yazan: ucuz/model", costUsd: 0.01 });
    clock = new Date(NOW.getTime() + 60_000);
    const featured = await ask({ feature: "news", tier: "featured" });
    expect(featured).toMatchObject({ ok: true, text: "yazan: kaliteli/model", costUsd: 0.2 });

    expect(ai.requests[0]).toEqual({
      model: "ucuz/model",
      system: "Sen bir spikersin.",
      prompt: "Maçı anlat.",
      maxOutputTokens: 400,
      temperature: 0.8,
      json: true,
    });
    const rows = await db.select().from(aiRequests).orderBy(aiRequests.id);
    expect(
      rows.map((r) => [r.feature, r.subject, r.provider, r.model, r.costUsd, r.error]),
    ).toEqual([
      ["matchCommentary", "mac-1", "openrouter", "ucuz/model", 0.01, null],
      ["news", null, "openrouter", "kaliteli/model", 0.2, null],
    ]);
    expect(rows[0]).toMatchObject({ month: "2026-12", inputTokens: 1000, outputTokens: 200 });

    const s = await state();
    expect(s.usage.month).toBe("2026-12");
    expect(s.usage.spentUsd).toBeCloseTo(0.21, 10);
    expect(s.usage.requests).toBe(2);
    expect(s.usage.lastRunAt).toBe(clock.toISOString());
    expect(s.usage.lastError).toBeNull();
  });

  it("aylık sınır dolunca yeni istek gitmez; ay değişince yeniden başlar", async () => {
    await save({ ...ON, monthlyBudgetUsd: 0.05 });
    ai.reply = () => ({ costUsd: 0.03 });
    expect(await ask()).toMatchObject({ ok: true });
    // Sınırın altındayken başlayan istek tamamlanır (0,03 < 0,05), sonraki durur.
    expect(await ask()).toMatchObject({ ok: true });
    expect(await ask()).toMatchObject({ ok: false, reason: "budget_exhausted" });
    expect(ai.requests).toHaveLength(2);
    expect((await state()).usage.spentUsd).toBeCloseTo(0.06, 10);

    // İstanbul'da 31 Aralık 23:30 hâlâ Aralık; 1 Ocak 00:30 yeni ay.
    clock = new Date("2026-12-31T20:30:00Z");
    expect(await ask()).toMatchObject({ ok: false, reason: "budget_exhausted" });
    clock = new Date("2026-12-31T21:30:00Z");
    expect(await ask()).toMatchObject({ ok: true });
    const s = await state();
    expect(s.usage).toMatchObject({ month: "2027-01", requests: 1 });
    expect(s.usage.spentUsd).toBeCloseTo(0.03, 10);
  });

  it("sınır 0 ise hiç üretilmez", async () => {
    await save({ ...ON, monthlyBudgetUsd: 0 });
    expect(await ask()).toMatchObject({ ok: false, reason: "budget_exhausted" });
    expect(ai.requests).toHaveLength(0);
  });

  it("sağlayıcı hatası kayda geçer, ücret yazılmaz, panelde son hata görünür", async () => {
    await save(ON);
    ai.reply = () => new AiProviderError("OpenRouter 402: Insufficient credits", 402);
    expect(await ask()).toEqual({
      ok: false,
      reason: "provider_error",
      message: "OpenRouter 402: Insufficient credits",
    });
    let s = await state();
    expect(s.usage).toMatchObject({ spentUsd: 0, requests: 1 });
    expect(s.usage.lastError).toBe("OpenRouter 402: Insufficient credits");

    // Beklenmeyen hatanın ayrıntısı (içinde ne olduğu bilinmez) kayda yazılmaz.
    const broken = fakeAiClient();
    broken.complete = async () => {
      throw new Error(`iç hata ${KEY}`);
    };
    const out = await generate(db, { openrouter: broken }, { ...ASK, now: clock });
    expect(out).toMatchObject({ ok: false, reason: "provider_error" });
    expect(JSON.stringify(await db.select().from(aiRequests))).not.toContain(KEY);

    // Sonraki başarılı üretim hatayı temizler.
    const fresh = fakeAiClient();
    expect(
      await generate(db, { openrouter: fresh }, { ...ASK, feature: "news", now: clock }),
    ).toMatchObject({ ok: true });
    s = await state();
    expect(s.usage.lastError).toBeNull();
    expect(s.usage.requests).toBe(3);
  });

  it("sağlayıcı ücret bildirmezse tahmini (pahalı) fiyatla yazılır", async () => {
    await save(ON);
    ai.reply = () => ({ costUsd: null, inputTokens: 200_000, outputTokens: 40_000 });
    const out = await ask();
    // 0,2 M × 5 $ + 0,04 M × 25 $ = 2 $
    expect(out).toMatchObject({ ok: true, costUsd: 2 });
    expect(await ask()).toMatchObject({ ok: false, reason: "budget_exhausted" });
  });

  it("model karşılaştırması spiker kapalıyken de çalışır, istenen modelle yazar, sınıra uyar", async () => {
    const out = await ask({ feature: "comparison", model: "deneme/model" });
    expect(out).toMatchObject({ ok: true, model: "deneme/model" });
    const [row] = await db.select().from(aiRequests);
    expect(row).toMatchObject({ feature: "comparison", model: "deneme/model" });

    await save({ ...COMMENTATOR_DEFAULTS, monthlyBudgetUsd: 0 });
    expect(await ask({ feature: "comparison", model: "deneme/model" })).toMatchObject({
      ok: false,
      reason: "budget_exhausted",
    });
  });
});

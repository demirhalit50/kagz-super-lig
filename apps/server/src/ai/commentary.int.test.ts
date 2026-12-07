import { MatchCommentarySchema, type CommentatorSettings } from "@kagz/shared";
import { eq, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  aiRequests,
  clubs,
  matchCommentaries,
  matchEvents,
  matches,
  rivalryEntries,
  settings,
} from "../db/schema";
import { runMatchday } from "../jobs/matchday";
import { COMMENTATOR_DEFAULTS } from "../settings/defaults";
import { fakeAiClient } from "../test/ai";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { TOKENS_BASE, TOKENS_PER_LINE, runMatchCommentaries } from "./commentary";
import { AiProviderError, type AiRequest } from "./provider";

const ON: CommentatorSettings = {
  ...COMMENTATOR_DEFAULTS,
  enabled: true,
  persona: { name: "Spiker Cevdet", style: "Sakin ama iğneleyici." },
};
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/** İstemdeki olay satırlarının numaraları ("12 | 31' | GOL | …"). */
const promptSeqs = (r: AiRequest) =>
  r.prompt
    .split("\n")
    .filter((l) => /^\d+ \|/.test(l))
    .map((l) => Number(l.split(" | ")[0]));
/** Her olaya bir satır yazan sahte spiker. */
const writeAll = (r: AiRequest) => ({
  text: JSON.stringify({ lines: promptSeqs(r).map((seq) => ({ seq, text: `Olay ${seq}!` })) }),
});

describe.runIf(HAS_TEST_DB)("yapay zeka maç anlatımı (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  const ai = fakeAiClient(writeAll);
  const clients = { openrouter: ai };

  const commentary = async (fixtureId: string) => {
    const res = await app.inject({ method: "GET", url: `/api/matches/${fixtureId}/commentary` });
    expect(res.statusCode).toBe(200);
    return MatchCommentarySchema.parse(res.json());
  };
  const save = (value: CommentatorSettings) =>
    db
      .insert(settings)
      .values({ key: "commentator", value })
      .onConflictDoUpdate({ target: settings.key, set: { value } });
  const setGeneration = (value: Record<string, number>) =>
    db
      .insert(settings)
      .values({ key: "commentator.generation", value })
      .onConflictDoUpdate({ target: settings.key, set: { value } });
  const run = () => runMatchCommentaries(db, clients, new Date());
  /** Bir maç oynatır (yayınsız: hemen kesinleşir), kimliğini döner. */
  let round = 1;
  const playMatch = async () => {
    const id = await addFixture(db, A.id, B.id, -1, "scheduled", ++round);
    await runMatchday(db);
    return id;
  };
  const rowOf = async (fixtureId: string) =>
    (
      await db.select().from(matchCommentaries).where(eq(matchCommentaries.fixtureId, fixtureId))
    )[0];

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    // Aynı kulüpler art arda oynar; biriken gerginlik maçı derbiye çevirmesin (derbi ayrı testte).
    await db.insert(settings).values({ key: "derby.threshold", value: 100 });
    app = await buildApp({ db, config: testConfig, ai: clients });
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  beforeEach(async () => {
    ai.requests.length = 0;
    ai.reply = writeAll;
    await db.delete(matchCommentaries);
    await db.delete(aiRequests);
    // Aynı iki kulüp çok maç oynar; birikmiş gerginlik maçları derbi yapmasın.
    await db.delete(rivalryEntries);
    // Önceki testlerin maçları eskir: her test yalnızca kendi oynattığı maçları görür.
    await db.update(matches).set({ playedAt: new Date(0) });
    await db.delete(settings).where(eq(settings.key, "commentator.generation"));
    await save(ON);
  });

  it("oynanmamış maçta bekliyor; bilinmeyen maç 404", async () => {
    const id = await addFixture(db, A.id, B.id, 600, "scheduled", 1);
    expect(await commentary(id)).toEqual({
      fixtureId: id,
      status: "pending",
      author: null,
      lines: [],
    });
    const missing = await app.inject({
      method: "GET",
      url: "/api/matches/00000000-0000-4000-8000-000000000000/commentary",
    });
    expect(missing.statusCode).toBe(404);
  });

  it("spiker kapalıyken yazılmaz ve anlatım yok görünür", async () => {
    await save(COMMENTATOR_DEFAULTS);
    const id = await playMatch();
    expect((await commentary(id)).status).toBe("unavailable");
    expect(await run()).toEqual({ written: [], failed: [], stopped: "Spiker kapalı" });
    expect(ai.requests).toHaveLength(0);

    await save({ ...ON, features: { matchCommentary: false, news: true, social: true } });
    expect((await commentary(id)).status).toBe("unavailable");
    expect((await run()).stopped).toBe("Bu özellik kapalı");
  });

  it("kesinleşen maçın anlatımı yazılır: olaylara bağlı satırlar, spikerin adı, kayıt", async () => {
    const id = await playMatch();
    expect((await commentary(id)).status).toBe("pending");

    const summary = await run();
    expect(summary.written).toContain(id);
    expect(summary.failed).toEqual([]);
    const request = ai.requests.find((r) => r.prompt.includes("Olaylar"))!;
    expect(request).toMatchObject({
      model: ON.routineModel,
      maxOutputTokens: 30 * TOKENS_PER_LINE + TOKENS_BASE,
      json: true,
    });
    expect(request.system).toContain('"Spiker Cevdet"');
    expect(request.system).toContain("Sakin ama iğneleyici.");
    // İstemde kimlik yok (oyuncu, kulüp, maç); yalnızca adlar ve olaylar.
    expect(request.system + request.prompt).not.toMatch(UUID);
    const names = await db
      .select({ name: clubs.name })
      .from(clubs)
      .where(inArray(clubs.id, [A.id, B.id]));
    for (const { name } of names) expect(request.prompt).toContain(name);

    const c = await commentary(id);
    expect(c.status).toBe("ready");
    expect(c.author).toBe("Spiker Cevdet");
    const seqs = promptSeqs(request);
    expect(seqs.length).toBeGreaterThan(5);
    expect(seqs.length).toBeLessThanOrEqual(30);
    expect(c.lines).toEqual(seqs.map((seq) => ({ seq, text: `Olay ${seq}!` })));
    // Her satır gerçek bir olaya bağlı; gol ve maç sonu anlatıldı.
    const events = await db
      .select({ seq: matchEvents.seq, type: matchEvents.type })
      .from(matchEvents)
      .where(eq(matchEvents.fixtureId, id));
    const typeOf = new Map(events.map((e) => [e.seq, e.type]));
    const types = c.lines.map((l) => typeOf.get(l.seq));
    expect(types).not.toContain(undefined);
    expect(types).toContain("fullTime");
    const [match] = await db.select().from(matches).where(eq(matches.fixtureId, id));
    expect(types.filter((t) => t === "goal")).toHaveLength(match!.homeScore + match!.awayScore);

    const [usage] = await db.select().from(aiRequests).where(eq(aiRequests.subject, id));
    expect(usage).toMatchObject({ feature: "matchCommentary", model: ON.routineModel });
    expect(await rowOf(id)).toMatchObject({ status: "ready", attempts: 1, error: null });

    // Yazılmış maç yeniden yazılmaz; spiker sonra kapansa da anlatım kalır.
    ai.requests.length = 0;
    expect((await run()).written).toEqual([]);
    expect(ai.requests).toHaveLength(0);
    await save(COMMENTATOR_DEFAULTS);
    expect((await commentary(id)).status).toBe("ready");
  });

  it("geçersiz yanıt ve sağlayıcı hatası deneme sayılır; hak bitince anlatım yok", async () => {
    const id = await playMatch();
    ai.reply = () => ({ text: "Üzgünüm, bunu yazamam." });
    expect((await run()).failed).toEqual([
      { fixtureId: id, error: "Yanıttan anlatım satırı çıkmadı" },
    ]);
    expect(await rowOf(id)).toMatchObject({ status: "failed", attempts: 1 });
    expect((await commentary(id)).status).toBe("pending");

    ai.reply = () => new AiProviderError("OpenRouter 502: Bad gateway", 502);
    expect((await run()).failed).toEqual([{ fixtureId: id, error: "OpenRouter 502: Bad gateway" }]);
    expect((await run()).failed).toHaveLength(1);
    expect(await rowOf(id)).toMatchObject({ status: "failed", attempts: 3 });
    expect((await commentary(id)).status).toBe("unavailable");

    ai.reply = writeAll;
    ai.requests.length = 0;
    expect(await run()).toEqual({ written: [], failed: [], stopped: null });
    expect(ai.requests).toHaveLength(0);
  });

  it("başarısız denemeden sonra yazılabilir", async () => {
    const id = await playMatch();
    ai.reply = () => new AiProviderError("OpenRouter 429: Rate limited", 429);
    await run();
    ai.reply = writeAll;
    expect((await run()).written).toEqual([id]);
    expect(await rowOf(id)).toMatchObject({ status: "ready", attempts: 2, error: null });
  });

  it("aylık sınır dolunca durur: sonraki maç denenmiş sayılmaz, sınır artınca yazılır", async () => {
    const first = await playMatch();
    const second = await playMatch();
    // İlk istek sınırı doldurur (0,0002 $ > 0,0001 $); ikincisi gönderilmez.
    await save({ ...ON, monthlyBudgetUsd: 0.0001 });
    const summary = await run();
    expect(summary.written).toEqual([first]);
    expect(summary.stopped).toBe("Aylık harcama sınırı doldu");
    expect(ai.requests).toHaveLength(1);
    expect(await rowOf(second)).toMatchObject({ status: "failed", attempts: 0 });
    expect((await commentary(second)).status).toBe("unavailable");
    expect(await run()).toEqual({
      written: [],
      failed: [],
      stopped: "Aylık harcama sınırı doldu",
    });

    await save(ON);
    expect((await commentary(second)).status).toBe("pending");
    expect((await run()).written).toEqual([second]);
  });

  it("eski maç sonradan yazılmaz", async () => {
    const id = await playMatch();
    await db
      .update(matches)
      .set({ playedAt: new Date(Date.now() - 49 * 3_600_000) })
      .where(eq(matches.fixtureId, id));
    expect((await commentary(id)).status).toBe("unavailable");
    expect((await run()).written).not.toContain(id);

    await setGeneration({ matchLines: 30, maxAgeHours: 72, attempts: 3, perRun: 6 });
    expect((await commentary(id)).status).toBe("pending");
    expect((await run()).written).toContain(id);
  });

  it("bir çalışmada en çok `perRun` maç; satır sınırı ayardan", async () => {
    const ids = [await playMatch(), await playMatch(), await playMatch()];
    await setGeneration({ matchLines: 8, maxAgeHours: 48, attempts: 3, perRun: 2 });
    expect((await run()).written).toHaveLength(2);
    expect(ai.requests.every((r) => promptSeqs(r).length <= 8)).toBe(true);
    expect(ai.requests[0]!.maxOutputTokens).toBe(8 * TOKENS_PER_LINE + TOKENS_BASE);
    expect((await run()).written).toHaveLength(1);
    for (const id of ids) expect((await commentary(id)).status).toBe("ready");
  });

  /** Belirteç sınırında kesilmiş yanıt: maçın yalnızca ilk iki olayı tam, üçüncüsü yarım. */
  const cutOff = (r: AiRequest) => {
    const [x, y, z] = promptSeqs(r);
    return {
      text: `{"lines":[{"seq":${x},"text":"Olay ${x}!"},{"seq":${y},"text":"Olay ${y}!"},{"seq":${z},"text":"Yarım kal`,
      truncated: true,
    };
  };

  it("belirteç sınırında kesilen yanıt iki kat sınırla yeniden istenir; anlatım tam yazılır", async () => {
    const id = await playMatch();
    ai.reply = (r) => (ai.requests.length === 1 ? cutOff(r) : writeAll(r));
    expect((await run()).written).toEqual([id]);

    expect(ai.requests).toHaveLength(2);
    expect(ai.requests[1]!.maxOutputTokens).toBe(ai.requests[0]!.maxOutputTokens * 2);
    const out = await commentary(id);
    expect(out.status).toBe("ready");
    expect(out.lines.map((l) => l.seq)).toEqual(promptSeqs(ai.requests[0]!));
    // İki istek de kayıtta: kesilenin ücreti de harcamaya yazılır.
    const log = await db.select().from(aiRequests).orderBy(aiRequests.id);
    expect(log.map((l) => l.error)).toEqual([
      "Yanıt belirteç sınırında kesildi; daha geniş sınırla yeniden istendi",
      null,
    ]);
    expect(log.every((l) => l.costUsd > 0)).toBe(true);
  });

  it("yeniden istenince de kesilen yanıt yarım yazılmaz; yalnızca son denemede eldeki satırlar yazılır", async () => {
    await setGeneration({ matchLines: 30, maxAgeHours: 48, attempts: 2, perRun: 6 });
    const id = await playMatch();
    ai.reply = cutOff;

    const first = await run();
    expect(first.written).toEqual([]);
    expect(first.failed).toEqual([
      { fixtureId: id, error: "Yanıt belirteç sınırında kesildi (anlatım yarım kaldı)" },
    ]);
    expect((await rowOf(id))!).toMatchObject({ status: "failed", attempts: 1, lines: [] });
    expect((await commentary(id)).status).toBe("pending");

    // Son deneme: hiç anlatım olmamasındansa tamamlanmış satırlar yazılır.
    expect((await run()).written).toEqual([id]);
    const out = await commentary(id);
    expect(out.status).toBe("ready");
    expect(out.lines).toHaveLength(2);
    expect(out.lines.every((l) => /^Olay \d+!$/.test(l.text))).toBe(true);
    expect(ai.requests).toHaveLength(4);
  });

  it("sınırın tamamı düşünmeye giderse (boş yanıt) hata sayılır", async () => {
    const id = await playMatch();
    ai.reply = () => ({ text: "", truncated: true });
    const out = await run();
    expect(out.failed).toEqual([{ fixtureId: id, error: "Yanıt belirteç sınırında kesildi" }]);
    expect(ai.requests).toHaveLength(2);
    expect((await rowOf(id))!).toMatchObject({ status: "failed", attempts: 1 });
  });

  it("aynı anda iki işçi aynı maçı iki kez yazmaz", async () => {
    const ids = [await playMatch(), await playMatch()];
    const original = ai.complete;
    ai.complete = async (request) => {
      await new Promise((r) => setTimeout(r, 30));
      return original(request);
    };
    try {
      const [x, y] = await Promise.all([run(), run()]);
      expect([...x.written, ...y.written].sort()).toEqual([...ids].sort());
      expect(ai.requests).toHaveLength(2);
    } finally {
      ai.complete = original;
    }
  });

  it("yarıda kalan yazım (işçi çöktü) bir süre sonra yeniden alınır", async () => {
    const id = await playMatch();
    await db.insert(matchCommentaries).values({ fixtureId: id, status: "working" });
    expect((await run()).written).toEqual([]);
    expect((await commentary(id)).status).toBe("pending");
    await db
      .update(matchCommentaries)
      .set({ updatedAt: new Date(Date.now() - 16 * 60_000) })
      .where(eq(matchCommentaries.fixtureId, id));
    expect((await run()).written).toEqual([id]);
  });

  it("maç kaydı silinince (yeniden oynatma) anlatım da silinir", async () => {
    const id = await playMatch();
    await run();
    expect(await rowOf(id)).toBeDefined();
    await db.delete(matchEvents).where(eq(matchEvents.fixtureId, id));
    await db.delete(matches).where(eq(matches.fixtureId, id));
    expect(await rowOf(id)).toBeUndefined();
  });
});

import { NewsPageSchema, PRESS_TONES, type CommentatorSettings } from "@kagz/shared";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  aiNews,
  aiRequests,
  auctionLots,
  auctions,
  bids,
  clubs,
  fixtures,
  matchEvents,
  matches,
  news,
  players,
  pressQuestions,
  rivalryEntries,
  settings,
} from "../db/schema";
import { runMatchday } from "../jobs/matchday";
import { COMMENTATOR_DEFAULTS } from "../settings/defaults";
import { fakeAiClient } from "../test/ai";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import {
  addAdmin,
  addFixture,
  login,
  seedTestLeague,
  testConfig,
  type TestClub,
} from "../test/league";
import { runNews } from "./news";
import type { AiRequest } from "./provider";

const ON: CommentatorSettings = {
  ...COMMENTATOR_DEFAULTS,
  enabled: true,
  routineModel: "ucuz/model",
  featuredModel: "kaliteli/model",
  persona: { name: "Spiker Cevdet", style: "Sakin ama iğneleyici." },
};

/** İsteğin hangi haber için olduğu (sistem isteminden). */
const kindOf = (r: AiRequest) =>
  r.system.includes("basın toplantısını")
    ? "interview"
    : r.system.includes("maçın raporunu")
      ? "matchReport"
      : r.system.includes("manşet")
        ? "headline"
        : r.system.includes("dedikodusu")
          ? "transferRumor"
          : "?";
const writeNews = (r: AiRequest) => ({
  text: JSON.stringify({ title: `Başlık ${kindOf(r)}`, body: `Gövde.\n\nİkinci paragraf.` }),
});

describe.runIf(HAS_TEST_DB)("spikerin haberleri (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let C: TestClub;
  let D: TestClub;
  let adminCookie: string;
  const ai = fakeAiClient(writeNews);
  const clients = { openrouter: ai };
  let round = 0;

  const save = (value: CommentatorSettings) =>
    db
      .insert(settings)
      .values({ key: "commentator", value })
      .onConflictDoUpdate({ target: settings.key, set: { value } });
  const run = () => runNews(db, clients, new Date());
  /** Bir haftanın iki maçını ekler; `play` kadarını oynatır. */
  const addRound = async () => {
    round++;
    return [
      await addFixture(db, A.id, B.id, -1, "scheduled", round),
      await addFixture(db, C.id, D.id, 600, "scheduled", round),
    ] as const;
  };
  const playDue = async (fixtureId: string) => {
    // Maç saatini geçmişe alır: maç günü işi oynatır.
    await db.execute(
      sql`update fixtures set scheduled_at = now() - interval '1 minute' where id = ${fixtureId}`,
    );
    await runMatchday(db);
  };
  const aiNewsOf = (fixtureId: string) =>
    db
      .select()
      .from(news)
      .where(and(eq(news.fixtureId, fixtureId), eq(news.source, "ai")));

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C, D] = (await seedTestLeague(db, 4)) as [TestClub, TestClub, TestClub, TestClub];
    // Aynı kulüpler art arda oynar; biriken gerginlik maçı derbiye çevirmesin (derbi ayrı testte).
    await db.insert(settings).values({ key: "derby.threshold", value: 100 });
    app = await buildApp({ db, config: testConfig, ai: clients });
    adminCookie = await login(app, await addAdmin(db));
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  beforeEach(async () => {
    ai.requests.length = 0;
    ai.reply = writeNews;
    await db.delete(aiRequests);
    // Aynı iki kulüp çok maç oynar; birikmiş gerginlik maçları derbi yapmasın.
    await db.delete(rivalryEntries);
    // Önceki testlerin maçları eskir: her test yalnızca kendi haftasını görür.
    await db.update(matches).set({ playedAt: new Date(0) });
    await save(ON);
  });

  it("spiker ya da haber özelliği kapalıyken yazılmaz", async () => {
    const [first] = await addRound();
    await runMatchday(db);
    await save(COMMENTATOR_DEFAULTS);
    expect(await run()).toEqual({ written: [], failed: [], stopped: "Spiker kapalı" });
    await save({ ...ON, features: { matchCommentary: true, news: false, social: true } });
    expect((await run()).stopped).toBe("Bu özellik kapalı");
    expect(ai.requests).toHaveLength(0);
    expect(await aiNewsOf(first)).toEqual([]);
  });

  it("maç raporu her maçta; hafta bitince manşet (kaliteli modelle); akışta görünür", async () => {
    const [first, second] = await addRound();
    await runMatchday(db);

    // Haftanın tek maçı bitti: yalnızca rapor.
    expect((await run()).written).toEqual([`matchReport:${first}`]);
    const [report] = await aiNewsOf(first);
    expect(report).toMatchObject({
      kind: "matchReport",
      title: "Başlık matchReport",
      body: "Gövde.\n\nİkinci paragraf.",
      author: "Spiker Cevdet",
      source: "ai",
      clubIds: [A.id, B.id],
    });
    // Oyuncu bağlantıları: golcüler ve maçın oyuncusu (kimlikler gerçek oyuncular).
    const [m] = await db.select().from(matches).where(eq(matches.fixtureId, first));
    const goals = await db
      .select({ playerId: matchEvents.playerId })
      .from(matchEvents)
      .where(and(eq(matchEvents.fixtureId, first), eq(matchEvents.type, "goal")));
    expect(new Set(report!.playerIds)).toEqual(
      new Set([...goals.map((g) => g.playerId), m!.playerOfTheMatchId].filter(Boolean)),
    );
    const request = ai.requests[0]!;
    expect(request).toMatchObject({ model: "ucuz/model", json: true });
    expect(request.prompt).toContain(`Sonuç: ${m!.homeScore}-${m!.awayScore}.`);
    expect(request.system + request.prompt).not.toMatch(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
    );

    // İkinci maç da bitince: raporu ve haftanın manşeti.
    ai.requests.length = 0;
    await playDue(second);
    expect((await run()).written).toEqual([`matchReport:${second}`, `headline:1:${round}`]);
    const headlineRequest = ai.requests.find((r) => kindOf(r) === "headline")!;
    expect(headlineRequest.model).toBe("kaliteli/model");
    expect(headlineRequest.prompt).toContain(`1. sezon, ${round}. hafta sonuçları:`);
    const names = await db
      .select({ name: clubs.name })
      .from(clubs)
      .where(inArray(clubs.id, [A.id, B.id, C.id, D.id]));
    for (const { name } of names) expect(headlineRequest.prompt).toContain(name);
    expect(headlineRequest.prompt).toContain("Haftadan sonra puan durumu:");

    const res = await app.inject({
      method: "GET",
      url: "/api/news?kind=headline",
      headers: { cookie: await login(app, A.email) },
    });
    expect(res.statusCode).toBe(200);
    const page = NewsPageSchema.parse(res.json());
    expect(page.items[0]).toMatchObject({
      kind: "headline",
      title: "Başlık headline",
      source: "ai",
      author: "Spiker Cevdet",
      fixtureId: null,
    });
    expect(new Set(page.items[0]!.clubIds)).toEqual(new Set([A.id, B.id, C.id, D.id]));

    // Maç sayfası: yalnızca o maçın haberi (spikerin maç raporu) gelir.
    const ofMatch = NewsPageSchema.parse(
      (
        await app.inject({
          method: "GET",
          url: `/api/news?fixtureId=${second}&kind=matchReport`,
          headers: { cookie: await login(app, A.email) },
        })
      ).json(),
    );
    expect(ofMatch.items).toHaveLength(1);
    expect(ofMatch.items[0]).toMatchObject({ kind: "matchReport", fixtureId: second });

    // Yazılan haber yeniden yazılmaz.
    ai.requests.length = 0;
    expect((await run()).written).toEqual([]);
    expect(ai.requests).toHaveLength(0);
  });

  it("açık artırma sürerken hafta bitince transfer dedikodusu: teklif verenin adı gitmez", async () => {
    const [first, second] = await addRound();
    const [auction] = await db
      .insert(auctions)
      .values({
        season: 1,
        kind: "winter",
        startsAt: new Date(Date.now() - 86_400_000),
        endsAt: new Date(Date.now() + 86_400_000),
        status: "open",
      })
      .returning();
    const [listed, pooled, hidden] = await db
      .select()
      .from(players)
      .where(eq(players.clubId, D.id))
      .limit(3);
    const lots = await db
      .insert(auctionLots)
      .values([
        {
          auctionId: auction!.id,
          playerId: listed!.id,
          sellerClubId: D.id,
          origin: "listed",
          basePrice: 2_000_000,
          salary: 300_000,
          contractSeasons: 2,
          endsAt: new Date(Date.now() + 86_400_000),
        },
        {
          auctionId: auction!.id,
          playerId: pooled!.id,
          origin: "league",
          basePrice: 500_000,
          salary: 100_000,
          contractSeasons: 1,
          endsAt: new Date(Date.now() + 86_400_000),
        },
        {
          // Dalgası henüz açılmadı: kimseye görünmez, dedikoduya da girmez.
          auctionId: auction!.id,
          playerId: hidden!.id,
          origin: "league",
          basePrice: 9_000_000,
          salary: 100_000,
          contractSeasons: 1,
          opensAt: new Date(Date.now() + 43_200_000),
          endsAt: new Date(Date.now() + 86_400_000),
        },
      ])
      .returning();
    // Teklifi C verdi; C'nin adı dedikoduda geçmemeli.
    await db.insert(bids).values([
      { lotId: lots[0]!.id, clubId: C.id, amount: 2_100_000 },
      { lotId: lots[0]!.id, clubId: C.id, amount: 2_600_000 },
    ]);

    await runMatchday(db);
    await playDue(second);
    const summary = await run();
    expect(summary.written).toEqual([
      `matchReport:${first}`,
      `matchReport:${second}`,
      `headline:1:${round}`,
      `transferRumor:1:${round}`,
    ]);
    const rumor = ai.requests.find((r) => kindOf(r) === "transferRumor")!;
    expect(rumor.model).toBe("ucuz/model");
    const [cName, dName] = await Promise.all(
      [C.id, D.id].map(
        async (id) => (await db.select().from(clubs).where(eq(clubs.id, id)))[0]!.name,
      ),
    );
    const lines = rumor.prompt.split("\n");
    expect(lines[1]).toContain(`- ${listed!.firstName} ${listed!.lastName} (`);
    expect(lines[1]).toContain(
      `, ${listed!.age} yaş), satan kulüp: ${dName}; taban fiyat 2 milyon €, 2 teklif, en yüksek teklif 2,6 milyon €`,
    );
    expect(lines[2]).toContain(`${pooled!.firstName} ${pooled!.lastName}`);
    expect(lines[2]).toContain("lig havuzundan; taban fiyat 500 bin €, 0 teklif");
    expect(rumor.prompt).not.toContain(cName!);
    expect(rumor.prompt).not.toContain(`${hidden!.firstName} ${hidden!.lastName}`);

    const [item] = await db.select().from(news).where(eq(news.kind, "transferRumor"));
    expect(item).toMatchObject({ source: "ai", clubIds: [D.id] });
    expect(new Set(item!.playerIds)).toEqual(new Set([listed!.id, pooled!.id]));
    await db.update(auctions).set({ status: "closed" }).where(eq(auctions.id, auction!.id));
  });

  it("geçersiz yanıt deneme sayılır; hak bitince bırakılır", async () => {
    const [first] = await addRound();
    await runMatchday(db);
    ai.reply = () => ({ text: '{"title":"Yalnız başlık"}' });
    for (let i = 1; i <= 3; i++) {
      expect((await run()).failed).toEqual([
        { key: `matchReport:${first}`, error: "Yanıttan haber çıkmadı" },
      ]);
    }
    const [row] = await db
      .select()
      .from(aiNews)
      .where(eq(aiNews.key, `matchReport:${first}`));
    expect(row).toMatchObject({ status: "failed", attempts: 3 });
    ai.requests.length = 0;
    expect((await run()).written).toEqual([]);
    expect(ai.requests).toHaveLength(0);
    expect(await aiNewsOf(first)).toEqual([]);
  });

  it("basın toplantısı röportajı: kilit geçince cevaplar aynen aktarılır, puan gitmez", async () => {
    const [first] = await addRound();
    // Maç 30 dakika sonra: kilit geçti, maç oynanmadı.
    await db
      .update(fixtures)
      .set({ scheduledAt: new Date(Date.now() + 30 * 60_000) })
      .where(eq(fixtures.id, first));
    const options = PRESS_TONES.map((tone) => ({ tone, text: `${tone} cevap` }));
    await db.insert(pressQuestions).values([
      {
        fixtureId: first,
        clubId: A.id,
        position: 0,
        template: 0,
        text: "Birinci soru?",
        options,
        tone: "harsh",
        delta: -1,
      },
      { fixtureId: first, clubId: A.id, position: 1, template: 1, text: "İkinci soru?", options },
      {
        fixtureId: first,
        clubId: A.id,
        position: 2,
        template: 2,
        text: "Üçüncü soru?",
        options,
        tone: "troll",
        delta: 1,
      },
      // B toplantıya girdi ama cevap vermedi: röportaj yok.
      { fixtureId: first, clubId: B.id, position: 0, template: 0, text: "Soru?", options },
    ]);
    // Kilitlenmeden önce yazılmaz (cevaplar değişebilir).
    expect((await run()).written).toEqual([]);

    await runMatchday(db);
    expect((await run()).written).toEqual([`interview:${first}:${A.id}`]);
    const request = ai.requests.find((r) => kindOf(r) === "interview")!;
    expect(request.prompt).toContain('Soru: Birinci soru?\nCevap: "harsh cevap"');
    expect(request.prompt).toContain('Soru: Üçüncü soru?\nCevap: "troll cevap"');
    expect(request.prompt).not.toContain("İkinci soru?");
    expect(request.prompt).not.toMatch(/-1|\+1|moral|puan/i);
    const [item] = await db.select().from(news).where(eq(news.kind, "interview"));
    expect(item).toMatchObject({ fixtureId: first, source: "ai", clubIds: [A.id, B.id] });
  });

  it("aylık sınır dolunca durur", async () => {
    await addRound();
    await runMatchday(db);
    await save({ ...ON, monthlyBudgetUsd: 0 });
    expect((await run()).stopped).toBe("Aylık harcama sınırı doldu");
    expect(ai.requests).toHaveLength(0);
  });

  it("maç yeniden oynatılınca eski maçın raporu silinir, yeni maçın raporu yazılabilir", async () => {
    const [first] = await addRound();
    await runMatchday(db);
    await run();
    expect(await aiNewsOf(first)).toHaveLength(1);

    const res = await app.inject({
      method: "POST",
      url: `/api/admin/fixtures/${first}/replay`,
      headers: { cookie: adminCookie },
      payload: {
        scheduledAt: new Date(Date.now() + 3_600_000).toISOString(),
        reason: "Sunucu hatası, yeniden oynatılıyor",
      },
    });
    expect(res.statusCode).toBe(200);
    expect(await aiNewsOf(first)).toEqual([]);
    expect(
      await db
        .select()
        .from(aiNews)
        .where(eq(aiNews.key, `matchReport:${first}`)),
    ).toEqual([]);

    await playDue(first);
    expect((await run()).written).toContain(`matchReport:${first}`);
    expect(await aiNewsOf(first)).toHaveLength(1);
  });
});

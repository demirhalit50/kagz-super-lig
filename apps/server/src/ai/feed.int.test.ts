import {
  FeedCommentSchema,
  FeedLikeSchema,
  FeedPageSchema,
  FeedPostSchema,
  type CommentatorSettings,
} from "@kagz/shared";
import { and, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  aiNews,
  aiRequests,
  auctionLots,
  auctions,
  auditLog,
  bids,
  clubs,
  feedComments,
  feedPosts,
  matches,
  news,
  players,
  rivalryEntries,
  seasonGoals,
  seasons,
  settings,
  tradePlayers,
  trades,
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
import { runFeed } from "./feed";
import type { AiRequest } from "./provider";

const ON: CommentatorSettings = {
  ...COMMENTATOR_DEFAULTS,
  enabled: true,
  routineModel: "ucuz/model",
  featuredModel: "kaliteli/model",
};

/** İsteğin hangi paylaşım için olduğu (sistem isteminden). */
const kindOf = (r: AiRequest) =>
  r.system.includes("Sezon bitti")
    ? "seasonGoal"
    : r.system.includes("rekor kırıldı")
      ? "record"
      : r.system.includes("Bu maçın sonucu") || r.system.includes("KAVGA çıktı")
        ? "match"
        : r.system.includes("Hafta bitti")
          ? "table"
          : r.system.includes("takas")
            ? "trade"
            : r.system.includes("günün en pahalı")
              ? "sales"
              : "?";
/** h1 paylaşır; h7 maçta ev sahibinin taraftarıdır (6 sabit hesaptan sonra). */
const writeFeed = (r: AiRequest) => ({
  text: JSON.stringify({
    post: { account: "h1", text: `Paylaşım ${kindOf(r)}` },
    replies: [
      { account: "h7", text: "Taraftar yorumu" },
      { account: "h2", text: "İkinci yorum" },
      { account: "h3", text: "Üçüncü yorum" },
      { account: "h4", text: "Fazladan yorum" },
    ],
  }),
});
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

describe.runIf(HAS_TEST_DB)("sosyal akış (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let C: TestClub;
  let D: TestClub;
  let adminCookie: string;
  let cookieA: string;
  let cookieB: string;
  const ai = fakeAiClient(writeFeed);
  const clients = { openrouter: ai };
  let round = 0;

  const save = (value: CommentatorSettings) =>
    db
      .insert(settings)
      .values({ key: "commentator", value })
      .onConflictDoUpdate({ target: settings.key, set: { value } });
  const run = () => runFeed(db, clients, new Date());
  /** Yazılan paylaşımlar, rekorlar hariç (maçlar lig rekoru da kırabilir; rekorlar ayrı testte). */
  const writtenOf = async () => (await run()).written.filter((k) => !k.startsWith("feed:record:"));
  const addRound = async () => {
    round++;
    return [
      await addFixture(db, A.id, B.id, -1, "scheduled", round),
      await addFixture(db, C.id, D.id, 600, "scheduled", round),
    ] as const;
  };
  const playDue = async (fixtureId: string) => {
    await db.execute(
      sql`update fixtures set scheduled_at = now() - interval '1 minute' where id = ${fixtureId}`,
    );
    await runMatchday(db);
  };
  /** Maçın sonuç paylaşımları (maçta kırılan rekorun paylaşımı da maça bağlanır; sayılmaz). */
  const postsOf = (fixtureId: string) =>
    db
      .select()
      .from(feedPosts)
      .where(and(eq(feedPosts.fixtureId, fixtureId), ne(feedPosts.kind, "record")));
  const api = (
    method: "GET" | "POST" | "PUT" | "DELETE",
    url: string,
    cookie: string,
    payload?: object,
  ) =>
    app.inject({ method, url: `/api${url}`, headers: { cookie }, ...(payload ? { payload } : {}) });

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C, D] = (await seedTestLeague(db, 4)) as [TestClub, TestClub, TestClub, TestClub];
    await db.insert(settings).values({ key: "derby.threshold", value: 100 });
    app = await buildApp({ db, config: testConfig, ai: clients });
    adminCookie = await login(app, await addAdmin(db));
    cookieA = await login(app, A.email);
    cookieB = await login(app, B.email);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  beforeEach(async () => {
    ai.requests.length = 0;
    ai.reply = writeFeed;
    await db.delete(aiRequests);
    await db.delete(rivalryEntries);
    // Önceki testlerin olayları eskir: her test yalnızca kendi olaylarını görür.
    await db.update(matches).set({ playedAt: new Date(0) });
    await db.update(trades).set({ respondedAt: new Date(0) });
    await db.update(auctionLots).set({ endsAt: new Date(0) });
    await db.update(news).set({ createdAt: new Date(0) });
    await db
      .update(seasonGoals)
      .set({ settledAt: new Date(0) })
      .where(isNotNull(seasonGoals.settledAt));
    await save(ON);
  });

  it("spiker ya da sosyal akış kapalıyken yazılmaz", async () => {
    const [first] = await addRound();
    await runMatchday(db);
    await save(COMMENTATOR_DEFAULTS);
    expect(await run()).toEqual({ written: [], failed: [], stopped: "Spiker kapalı" });
    await save({ ...ON, features: { matchCommentary: true, news: true, social: false } });
    expect((await run()).stopped).toBe("Bu özellik kapalı");
    expect(ai.requests).toHaveLength(0);
    expect(await postsOf(first)).toEqual([]);
  });

  it("maç bitince paylaşım ve hesap yorumları; hafta bitince puan tablosu; akışta görünür", async () => {
    const [first, second] = await addRound();
    await runMatchday(db);

    expect(await writtenOf()).toEqual([`feed:match:${first}`]);
    const [post] = await postsOf(first);
    expect(post).toMatchObject({ kind: "match", accountKey: "abi", text: "Paylaşım match" });
    expect(post!.clubIds).toEqual([A.id, B.id]);
    const comments = await db
      .select()
      .from(feedComments)
      .where(eq(feedComments.postId, post!.id))
      .orderBy(feedComments.createdAt);
    // En çok 3 yorum (`feed.generation.replies`); h7 ev sahibinin taraftarı, h2 "yönetim istifa".
    expect(comments.map((c) => [c.accountKey, c.text])).toEqual([
      [`fan:${A.id}`, "Taraftar yorumu"],
      ["istifa", "İkinci yorum"],
      ["var", "Üçüncü yorum"],
    ]);
    const request = ai.requests[0]!;
    expect(request).toMatchObject({ model: "ucuz/model", json: true });
    const [m] = await db.select().from(matches).where(eq(matches.fixtureId, first));
    expect(request.prompt).toContain(`Sonuç: ${m!.homeScore}-${m!.awayScore}.`);
    expect(request.prompt).toContain("Maçtan sonra puan durumu:");
    expect(request.system + request.prompt).not.toMatch(UUID);

    // İkinci maç da bitince: sonucu ve haftanın puan tablosu (kaliteli modelle).
    ai.requests.length = 0;
    await playDue(second);
    expect(await writtenOf()).toEqual([`feed:match:${second}`, `feed:table:1:${round}`]);
    const table = ai.requests.find((r) => kindOf(r) === "table")!;
    expect(table.model).toBe("kaliteli/model");
    expect(table.prompt).toContain(`1. sezon, ${round}. hafta sonuçları:`);
    for (const { name } of await db.select({ name: clubs.name }).from(clubs)) {
      expect(table.prompt).toContain(name);
    }

    const res = await api("GET", "/feed", cookieA);
    expect(res.statusCode).toBe(200);
    const page = FeedPageSchema.parse(res.json());
    const item = page.items.find((i) => i.id === post!.id)!;
    expect(item).toMatchObject({
      kind: "match",
      author: {
        type: "account",
        key: "abi",
        name: "Tribün Abi",
        handle: "tribunabi",
        clubId: null,
      },
      fixtureId: first,
      likeCount: 0,
      likedByMe: false,
      commentCount: 3,
    });
    // Akışta ilk iki yorum.
    expect(item.comments.map((c) => c.author)).toEqual([
      expect.objectContaining({ type: "account", key: `fan:${A.id}`, clubId: A.id }),
      expect.objectContaining({ type: "account", key: "istifa" }),
    ]);
    const tablePost = page.items.find((i) => i.kind === "table")!;
    expect(tablePost.clubIds).toHaveLength(4);
    // Süzgeçler: tür ve kulüp.
    const onlyTable = FeedPageSchema.parse((await api("GET", "/feed?kind=table", cookieA)).json());
    expect(onlyTable.items.every((i) => i.kind === "table")).toBe(true);
    const onlyC = FeedPageSchema.parse((await api("GET", `/feed?clubId=${C.id}`, cookieA)).json());
    expect(onlyC.items.some((i) => i.id === post!.id)).toBe(false);

    // Yazılan paylaşım yeniden yazılmaz.
    ai.requests.length = 0;
    expect(await writtenOf()).toEqual([]);
    expect(ai.requests).toHaveLength(0);
  });

  it("üyeler beğenir, yorum yazar, kendi yorumunu siler; art arda yorum reddedilir", async () => {
    const [post] = await db
      .insert(feedPosts)
      .values({ kind: "match", accountKey: "caps", text: "Yine aynı film.", clubIds: [A.id] })
      .returning();
    const id = post!.id;

    expect(FeedLikeSchema.parse((await api("PUT", `/feed/${id}/like`, cookieA)).json())).toEqual({
      likeCount: 1,
      likedByMe: true,
    });
    // İkinci beğeni sayılmaz; başkasının beğenisi sayılır.
    expect((await api("PUT", `/feed/${id}/like`, cookieA)).json()).toEqual({
      likeCount: 1,
      likedByMe: true,
    });
    expect((await api("PUT", `/feed/${id}/like`, cookieB)).json()).toEqual({
      likeCount: 2,
      likedByMe: true,
    });
    expect((await api("DELETE", `/feed/${id}/like`, cookieA)).json()).toEqual({
      likeCount: 1,
      likedByMe: false,
    });

    const created = await api("POST", `/feed/${id}/comments`, cookieA, {
      text: "  Bu sene farklı lan  ",
    });
    expect(created.statusCode).toBe(200);
    const comment = FeedCommentSchema.parse(created.json());
    const [club] = await db.select().from(clubs).where(eq(clubs.id, A.id));
    expect(comment).toMatchObject({
      postId: id,
      text: "Bu sene farklı lan",
      mine: true,
      author: { type: "user", clubId: A.id, clubName: club!.name },
    });
    const fast = await api("POST", `/feed/${id}/comments`, cookieA, { text: "Bir daha" });
    expect(fast.statusCode).toBe(429);
    expect(fast.json()).toMatchObject({ error: { code: "comment_too_fast" } });
    expect((await api("POST", `/feed/${id}/comments`, cookieB, { text: " " })).statusCode).toBe(
      400,
    );
    expect(
      (await api("POST", `/feed/${id}/comments`, cookieB, { text: "x".repeat(281) })).statusCode,
    ).toBe(400);

    const asB = FeedPostSchema.parse((await api("GET", `/feed/${id}`, cookieB)).json());
    expect(asB).toMatchObject({ likeCount: 1, likedByMe: true, commentCount: 1 });
    expect(asB.comments[0]).toMatchObject({ id: comment.id, mine: false });

    // Başkasının yorumunu üye silemez; kendisininkini siler.
    expect((await api("DELETE", `/feed/comments/${comment.id}`, cookieB)).statusCode).toBe(403);
    expect((await api("DELETE", `/feed/comments/${comment.id}`, cookieA)).statusCode).toBe(200);
    expect(
      FeedPostSchema.parse((await api("GET", `/feed/${id}`, cookieA)).json()).commentCount,
    ).toBe(0);

    const missing = "00000000-0000-4000-8000-000000000000";
    expect((await api("PUT", `/feed/${missing}/like`, cookieA)).statusCode).toBe(404);
    expect((await api("GET", `/feed/${missing}`, cookieA)).statusCode).toBe(404);
  });

  it("admin yorumu ve paylaşımı gerekçeyle kaldırır; işlem kaydı; kaldırılan paylaşım yeniden yazılmaz", async () => {
    const [first] = await addRound();
    await runMatchday(db);
    await run();
    const [post] = await postsOf(first);
    const [comment] = await db.select().from(feedComments).where(eq(feedComments.postId, post!.id));

    const reason = { reason: "Kural dışı yorum" };
    expect(
      (await api("POST", `/admin/feed/comments/${comment!.id}/remove`, cookieA, reason)).statusCode,
    ).toBe(403);
    expect(
      (
        await api("POST", `/admin/feed/comments/${comment!.id}/remove`, adminCookie, {
          reason: "x",
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (await api("POST", `/admin/feed/comments/${comment!.id}/remove`, adminCookie, reason))
        .statusCode,
    ).toBe(200);
    const [commentLog] = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, "feed.comment.remove"), eq(auditLog.target, comment!.id)));
    expect(commentLog).toMatchObject({
      before: { postId: post!.id, author: comment!.accountKey, text: comment!.text },
      after: { removed: true, reason: "Kural dışı yorum" },
    });

    expect(
      (await api("POST", `/admin/feed/posts/${post!.id}/remove`, adminCookie, reason)).statusCode,
    ).toBe(200);
    expect(await postsOf(first)).toEqual([]);
    const [postLog] = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "feed.post.remove"));
    expect(postLog).toMatchObject({ target: post!.id, after: { reason: "Kural dışı yorum" } });
    expect(await writtenOf()).toEqual([]);
    expect(await postsOf(first)).toEqual([]);
  });

  it("maç yeniden oynatılınca sonuç paylaşımı silinir, yeni maçın paylaşımı yazılabilir", async () => {
    const [first] = await addRound();
    await runMatchday(db);
    await run();
    expect(await postsOf(first)).toHaveLength(1);

    const res = await api("POST", `/admin/fixtures/${first}/replay`, adminCookie, {
      scheduledAt: new Date(Date.now() + 3_600_000).toISOString(),
      reason: "Sunucu hatası, yeniden oynatılıyor",
    });
    expect(res.statusCode).toBe(200);
    expect(await postsOf(first)).toEqual([]);
    expect(
      await db
        .select()
        .from(aiNews)
        .where(eq(aiNews.key, `feed:match:${first}`)),
    ).toEqual([]);

    await playDue(first);
    expect((await run()).written).toContain(`feed:match:${first}`);
    expect(await postsOf(first)).toHaveLength(1);
  });

  it("takas ve biten günün en pahalı satışları transfer paylaşımı olur", async () => {
    const [auction] = await db
      .insert(auctions)
      .values({
        season: 1,
        kind: "winter",
        startsAt: new Date(Date.now() - 3 * 86_400_000),
        endsAt: new Date(Date.now() + 86_400_000),
        status: "open",
      })
      .returning();
    const [moved, sold, today] = await db
      .select()
      .from(players)
      .where(eq(players.clubId, D.id))
      .limit(3);
    const [trade] = await db
      .insert(trades)
      .values({
        auctionId: auction!.id,
        proposerClubId: D.id,
        receiverClubId: C.id,
        money: 1_500_000,
        moneyPayer: "receiver",
        proposerValue: 1_000_000,
        receiverValue: 0,
        status: "accepted",
        expiresAt: new Date(Date.now() + 86_400_000),
        respondedAt: new Date(),
      })
      .returning();
    await db
      .insert(tradePlayers)
      .values({ tradeId: trade!.id, playerId: moved!.id, fromClubId: D.id, basePrice: 1_000_000 });
    // Dün biten satış yazılır; bugün biten gün bitmeden yazılmaz.
    const lots = await db
      .insert(auctionLots)
      .values([
        {
          auctionId: auction!.id,
          playerId: sold!.id,
          sellerClubId: D.id,
          origin: "listed",
          basePrice: 2_000_000,
          salary: 300_000,
          contractSeasons: 2,
          endsAt: new Date(Date.now() - 86_400_000),
          status: "sold",
          winnerClubId: B.id,
        },
        {
          auctionId: auction!.id,
          playerId: today!.id,
          origin: "league",
          basePrice: 500_000,
          salary: 100_000,
          contractSeasons: 1,
          endsAt: new Date(),
          status: "sold",
          winnerClubId: A.id,
        },
      ])
      .returning();
    await db.insert(bids).values([
      { lotId: lots[0]!.id, clubId: C.id, amount: 2_100_000 },
      { lotId: lots[0]!.id, clubId: B.id, amount: 3_200_000 },
      { lotId: lots[1]!.id, clubId: A.id, amount: 600_000 },
    ]);

    const summary = await run();
    expect(summary.written).toContain(`feed:trade:${trade!.id}`);
    expect(summary.written.filter((k) => k.startsWith("feed:sales:"))).toHaveLength(1);
    const tradeRequest = ai.requests.find((r) => kindOf(r) === "trade")!;
    expect(tradeRequest.prompt).toContain(`${moved!.firstName} ${moved!.lastName}`);
    expect(tradeRequest.prompt).toContain("Para: 1,5 milyon €");
    const sales = ai.requests.find((r) => kindOf(r) === "sales")!;
    expect(sales.prompt).toContain(`${sold!.firstName} ${sold!.lastName}`);
    expect(sales.prompt).toContain("3,2 milyon € (taban fiyat 2 milyon €)");
    expect(sales.prompt).not.toContain(`${today!.firstName} ${today!.lastName}`);
    for (const r of ai.requests) expect(r.system + r.prompt).not.toMatch(UUID);
    const posts = await db.select().from(feedPosts).where(eq(feedPosts.kind, "transfer"));
    expect(posts).toHaveLength(2);
  });

  it("aynı anda kırılan rekorlar tek rekor paylaşımı olur; rekoru kıranın taraftarı yorum yazar", async () => {
    await db.delete(feedPosts).where(eq(feedPosts.kind, "record"));
    const at = new Date(Date.now() - 60_000);
    const later = new Date(Date.now() - 30_000);
    const record = (title: string, body: string, clubIds: string[], createdAt: Date) => ({
      kind: "headline" as const,
      title,
      body,
      author: "Lig yönetimi",
      source: "system" as const,
      clubIds,
      createdAt,
    });
    await db.insert(news).values([
      record("Rekor: En farklı galibiyet", "Lig rekoru kırıldı! 6 fark.", [A.id], at),
      record("Rekor: En gollü maç", "Lig rekoru kırıldı! 9 gol.", [A.id, B.id], at),
      record("Rekor: En uzun galibiyet serisi", "Lig rekoru kırıldı! 5 maç.", [C.id], later),
      // Rekor haberi olmayan başlık ve yapay zeka haberi paylaşım olmaz.
      record("Rekor tazelendi", "Başka bir haber.", [D.id], later),
      { ...record("Rekor: Uydurma", "Yapay zeka.", [D.id], later), source: "ai" as const },
    ]);

    const written = (await run()).written.filter((k) => k.startsWith("feed:record:"));
    expect(written).toEqual([
      `feed:record:${at.toISOString()}`,
      `feed:record:${later.toISOString()}`,
    ]);
    const requests = ai.requests.filter((r) => kindOf(r) === "record");
    expect(requests).toHaveLength(2);
    expect(requests[0]!.model).toBe("ucuz/model");
    expect(requests[0]!.prompt).toBe(
      [
        "Kırılan lig rekorları:",
        "- En farklı galibiyet: Lig rekoru kırıldı! 6 fark.",
        "- En gollü maç: Lig rekoru kırıldı! 9 gol.",
      ].join("\n"),
    );
    expect(requests[1]!.prompt).toBe(
      ["Kırılan lig rekoru:", "- En uzun galibiyet serisi: Lig rekoru kırıldı! 5 maç."].join("\n"),
    );
    for (const r of requests) {
      expect(r.system + r.prompt).not.toMatch(UUID);
      expect(r.prompt).not.toContain("Uydurma");
      expect(r.prompt).not.toContain("Başka bir haber");
    }

    const posts = await db
      .select()
      .from(feedPosts)
      .where(eq(feedPosts.kind, "record"))
      .orderBy(feedPosts.createdAt, feedPosts.id);
    expect(posts.map((p) => p.clubIds)).toEqual(expect.arrayContaining([[A.id, B.id], [C.id]]));
    const first = posts.find((p) => p.clubIds.length === 2)!;
    // Sabit 5 hesaptan sonra h6 rekoru kıranın (A) taraftarı.
    expect(requests[0]!.system).toContain("- h6:");
    const comments = await db.select().from(feedComments).where(eq(feedComments.postId, first.id));
    expect(comments.map((c) => c.accountKey)).toContain("abi");
    const onlyRecords = FeedPageSchema.parse(
      (await api("GET", "/feed?kind=record", cookieA)).json(),
    );
    expect(onlyRecords.items.map((i) => i.kind)).toEqual(["record", "record"]);

    // Yazılan rekor paylaşımı yeniden yazılmaz.
    ai.requests.length = 0;
    expect((await run()).written.filter((k) => k.startsWith("feed:record:"))).toEqual([]);
  });

  it("sezon hedefini tutturamayanla dalga geçilir; hepsi tuttuysa paylaşım yok", async () => {
    await db
      .insert(seasons)
      .values([
        { season: 7, drawSeed: "test", startsOn: "2020-01-01", endedAt: new Date() },
        { season: 8, drawSeed: "test", startsOn: "2021-01-01", endedAt: new Date() },
      ])
      .onConflictDoNothing();
    const owners = await db
      .select({ id: clubs.id, owner: clubs.ownerUserId, name: clubs.name })
      .from(clubs)
      .where(inArray(clubs.id, [A.id, B.id, C.id]));
    const owner = (id: string) => owners.find((o) => o.id === id)!.owner!;
    const name = (id: string) => owners.find((o) => o.id === id)!.name;
    const now = new Date();
    const at = (min: number) => new Date(now.getTime() - min * 60_000);
    await db.insert(seasonGoals).values([
      {
        season: 7,
        clubId: A.id,
        userId: owner(A.id),
        kind: "topThird",
        status: "achieved",
        reward: 300,
        progress: { kind: "topThird", position: 1, target: 1, clubs: 4 },
        pickedAt: at(30),
        settledAt: now,
      },
      {
        season: 7,
        clubId: B.id,
        userId: owner(B.id),
        kind: "cup",
        status: "failed",
        reward: 300,
        progress: { kind: "cup", round: "quarterFinal", target: "semiFinal", eliminated: true },
        pickedAt: at(20),
        settledAt: now,
      },
      {
        season: 8,
        clubId: C.id,
        userId: owner(C.id),
        kind: "youth",
        status: "achieved",
        reward: 300,
        progress: { kind: "youth", minutes: 1500, target: 1200, maxAge: 21 },
        pickedAt: at(10),
        settledAt: now,
      },
    ]);

    // 8. sezonda herkes tuttu: paylaşım yok.
    expect((await run()).written.filter((k) => k.startsWith("feed:seasonGoal:"))).toEqual([
      "feed:seasonGoal:7",
    ]);
    const requests = ai.requests.filter((r) => kindOf(r) === "seasonGoal");
    expect(requests).toHaveLength(1);
    const request = requests[0]!;
    expect(request.model).toBe("kaliteli/model");
    expect(request.prompt).toBe(
      [
        "7. sezonun hedefleri.",
        "Tutturamayanlar:",
        `- ${name(B.id)}: Kupa hedefi (kupada yarı final) tutmadı: kupada çeyrek final turuna kadar gitti.`,
        "Tutturanlar:",
        `- ${name(A.id)}: Üst sıra hedefi (ligi ilk 1'te bitirmek) tuttu: ligi 1. bitirdi (4 kulüp).`,
      ].join("\n"),
    );
    // Menajerin adı ve kimlikler dil modeline gitmez.
    expect(request.system + request.prompt).not.toMatch(UUID);
    expect(request.system + request.prompt).not.toContain("Sahip ");

    const [post] = await db.select().from(feedPosts).where(eq(feedPosts.kind, "seasonGoal"));
    expect(post).toMatchObject({
      accountKey: "istifa",
      fixtureId: null,
      text: "Paylaşım seasonGoal",
    });
    expect([...post!.clubIds].sort()).toEqual([A.id, B.id].sort());
    // Sabit 5 hesaptan sonra h6 hedefi tutmayanın (B) taraftarı; tutturanınki yok.
    expect(request.system).toContain("- h6:");
    expect(request.system).not.toContain("- h7:");
    const page = FeedPageSchema.parse((await api("GET", "/feed?kind=seasonGoal", cookieA)).json());
    expect(page.items.map((i) => i.kind)).toEqual(["seasonGoal"]);

    // Yazılan paylaşım yeniden yazılmaz.
    ai.requests.length = 0;
    expect((await run()).written.filter((k) => k.startsWith("feed:seasonGoal:"))).toEqual([]);
    expect(ai.requests.filter((r) => kindOf(r) === "seasonGoal")).toHaveLength(0);
  });
});

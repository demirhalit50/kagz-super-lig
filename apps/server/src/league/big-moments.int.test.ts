import {
  Rng,
  bigMomentChance,
  detectBigMoments,
  lineupStrength,
  rollBigMoment,
  type BigMomentMatch,
} from "@kagz/engine";
import {
  NEWS_PAGE_SIZE,
  NewsPageSchema,
  PlayerProfileSchema,
  type MatchInput,
  type NewsPage,
} from "@kagz/shared";
import { asc, eq, inArray, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  auditLog,
  bigMoments,
  fixtures,
  matchEvents,
  matchInputs,
  matches,
  news,
  players,
  settings,
} from "../db/schema";
import { secretSeed } from "../domain/secret-seed";
import { runMatchday } from "../jobs/matchday";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { bigMomentRules, recordBigMoments, titleSide } from "./big-moments";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let B: TestClub;
let C: TestClub;
let D: TestClub;
let cookie: string;

type Row = typeof players.$inferSelect;
const MINUTE = 60_000;
/**
 * Testte herkesin potansiyeli: kimsenin MY'sine yakın değil (haftalık gelişim potansiyeli MY'nin
 * altında bırakmaz), üstüne en büyük artış (+5) sığar.
 */
const PO = 94;

const get = (url: string, withCookie: string | null = cookie) =>
  app.inject({ method: "GET", url, headers: withCookie ? { cookie: withCookie } : {} });
const fixtureRow = async (id: string) =>
  (await db.select().from(fixtures).where(eq(fixtures.id, id)))[0]!;
const momentsOf = (fixtureId: string) =>
  db.select().from(bigMoments).where(eq(bigMoments.fixtureId, fixtureId)).orderBy(bigMoments.id);
const squadOf = (...clubIds: string[]) =>
  db.select().from(players).where(inArray(players.clubId, clubIds));
const setSquad = (clubIds: string[], values: Partial<Row>) =>
  db.update(players).set(values).where(inArray(players.clubId, clubIds));
// Haftanın 11'i, ayın menajeri, rekor ve haftanın golü haberleri (maç günü işi yazar) bu testin
// konusu değil.
const newsCount = async () =>
  (
    await db
      .select({ n: sql<number>`count(*)::int` })
      .from(news)
      .where(
        sql`${news.title} not like '%haftanın 11''i%' and ${news.title} not like 'Ayın menajeri%' and ${news.title} not like 'Rekor:%' and ${news.title} not like 'Haftanın golü%'`,
      )
  )[0]!.n;

/**
 * Maçın büyük anlarını kayıtlardan yeniden hesaplar (maç öncesi oyuncu durumuyla): sunucunun
 * yazdıklarının, açıklanan tohum ve girdiden yeniden üretilebildiğini gösterir.
 */
async function recompute(fixtureId: string, before: Map<string, Row>) {
  const fixture = await fixtureRow(fixtureId);
  const [match] = await db.select().from(matches).where(eq(matches.fixtureId, fixtureId));
  const [locked] = await db.select().from(matchInputs).where(eq(matchInputs.fixtureId, fixtureId));
  const events = await db
    .select({
      type: matchEvents.type,
      side: matchEvents.side,
      playerId: matchEvents.playerId,
      minute: matchEvents.minute,
    })
    .from(matchEvents)
    .where(eq(matchEvents.fixtureId, fixtureId))
    .orderBy(asc(matchEvents.seq));
  const rules = await bigMomentRules(db);
  const input = locked!.input;
  const score = { home: match!.homeScore, away: match!.awayScore };
  const strength = { home: lineupStrength(input.home), away: lineupStrength(input.away) };
  const moments = detectBigMoments(
    {
      score,
      events: events as BigMomentMatch["events"],
      ratings: match!.ratings!,
      playerOfTheMatchId: match!.playerOfTheMatchId,
      strength,
      title: await titleSide(db, fixture, score),
    },
    rules,
  );
  const out: { playerId: string; kind: string; gain: number }[] = [];
  for (const m of moments) {
    const p = before.get(m.playerId)!;
    if (p.bigMomentsUsed >= rules.careerMax) continue;
    const chance = bigMomentChance(
      {
        importance: m.importance,
        age: p.age,
        own: strength[m.side],
        opponent: strength[m.side === "home" ? "away" : "home"],
      },
      rules,
    );
    if (chance <= 0) continue;
    const gain = rollBigMoment(
      new Rng(secretSeed(`kagz-big-moment:${fixture.seed}:${p.id}`)),
      chance,
      rules,
    );
    if (gain !== null) out.push({ playerId: p.id, kind: m.kind, gain });
  }
  return out;
}

describe.runIf(HAS_TEST_DB)("büyük anlar ve haber akışı (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C, D] = (await seedTestLeague(db, 4)) as [TestClub, TestClub, TestClub, TestClub];
    // Zar kesinleşsin: her an tam önemde, maçın oyuncusu her puanla sayılır. Böylece her maçta en
    // az bir aday (maçın oyuncusu) vardır ve genç oyuncuda mutlaka tutar.
    await db.insert(settings).values([
      { key: "bigMoments.baseChance", value: 1 },
      {
        key: "bigMoments.importance",
        value: { title: 1, lateWinner: 1, giantKilling: 1, performance: 1 },
      },
      { key: "bigMoments.starRating", value: 1 },
    ]);
    await db.update(players).set({ age: 19, potential: PO });
    app = await buildApp({ db, config: testConfig });
    cookie = await login(app, A.email);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("genç oyuncunun büyük anı: potansiyel gizlice artar, haber düşer, yeniden hesaplanabilir", async () => {
    const before = new Map((await squadOf(A.id, B.id)).map((p) => [p.id, p]));
    const id = await addFixture(db, A.id, B.id, -1);
    const summary = await runMatchday(db);
    expect(summary.played.map((p) => p.fixtureId)).toEqual([id]);

    const rows = await momentsOf(id);
    expect(rows.length).toBeGreaterThan(0);
    expect(
      rows
        .map((r) => ({ playerId: r.playerId, kind: r.kind, gain: r.gain }))
        .sort((a, b) => a.playerId.localeCompare(b.playerId)),
    ).toEqual((await recompute(id, before)).sort((a, b) => a.playerId.localeCompare(b.playerId)));

    for (const r of rows) {
      expect(r.gain).toBeGreaterThanOrEqual(2);
      expect(r.gain).toBeLessThanOrEqual(5);
      expect(r).toMatchObject({ season: 1, potentialBefore: PO, potentialAfter: PO + r.gain });
      const [p] = await db.select().from(players).where(eq(players.id, r.playerId));
      expect(p).toMatchObject({ potential: PO + r.gain, bigMomentsUsed: 1 });
    }
    // Maçta an yaşamayanların potansiyeli değişmedi.
    const touched = new Set(rows.map((r) => r.playerId));
    for (const p of await squadOf(A.id, B.id)) {
      if (!touched.has(p.id)) expect(p).toMatchObject({ potential: PO, bigMomentsUsed: 0 });
    }

    // Haber: oyuncu başına bir "dönüm noktası"; artışın miktarı ve gizli değerler yok.
    const res = await get("/api/news");
    expect(res.statusCode).toBe(200);
    const page = NewsPageSchema.parse(res.json());
    const items = page.items.filter(
      (i) =>
        !i.title.includes("haftanın 11'i") &&
        !i.title.startsWith("Ayın menajeri") &&
        !i.title.startsWith("Rekor:") &&
        !i.title.startsWith("Haftanın golü"),
    );
    expect(items).toHaveLength(rows.length);
    for (const item of items) {
      expect(item).toMatchObject({
        kind: "milestone",
        source: "system",
        author: "Lig yönetimi",
        fixtureId: id,
      });
      expect(item.title).toMatch(/^Kariyerinde dönüm noktası: /);
      expect(item.playerIds).toHaveLength(1);
      const row = rows.find((r) => r.playerId === item.playerIds[0])!;
      const p = before.get(row.playerId)!;
      expect(item.clubIds).toEqual([p.clubId]);
      expect(item.title).toContain(`${p.firstName} ${p.lastName}`);
      expect(item.body).toContain("dönüm noktası");
    }
    expect(res.body).not.toMatch(/potential|potansiyel|gain|importance|chance/i);

    // Oyuncu profili hâlâ yalnızca herkese açık alanları döner; işlem kaydına bir şey yazılmaz.
    const profile = await get(`/api/players/${rows[0]!.playerId}`);
    expect(profile.statusCode).toBe(200);
    PlayerProfileSchema.parse(profile.json());
    expect(profile.body).not.toMatch(/bigMoment|"potential"|growthRate/);
    expect(await db.select().from(auditLog)).toHaveLength(0);
  });

  it("24 yaş ve üstüne ya da kariyer sınırı dolana an yazılmaz", async () => {
    await setSquad([C.id, D.id], { age: 24 });
    const older = await addFixture(db, C.id, D.id, -1, "scheduled", 2);
    await runMatchday(db);
    expect((await fixtureRow(older)).status).toBe("played");
    expect(await momentsOf(older)).toEqual([]);

    await setSquad([C.id, D.id], { age: 19, bigMomentsUsed: 2 });
    const used = await addFixture(db, D.id, C.id, -1, "scheduled", 3);
    await runMatchday(db);
    expect((await fixtureRow(used)).status).toBe("played");
    expect(await momentsOf(used)).toEqual([]);
    for (const p of await squadOf(C.id, D.id)) expect(p.potential).toBe(PO);
  });

  it("canlı yayında an ve haber yayın bitince yazılır", async () => {
    await setSquad([C.id, D.id], { age: 19, bigMomentsUsed: 0 });
    const before = new Map((await squadOf(C.id, D.id)).map((p) => [p.id, p]));
    const id = await addFixture(db, C.id, D.id, 30, "scheduled", 4);
    const kickoff = (await fixtureRow(id)).scheduledAt.getTime();
    const count = await newsCount();

    const start = await runMatchday(db, { now: new Date(kickoff - MINUTE), broadcast: true });
    expect(start.started).toEqual([id]);
    expect((await fixtureRow(id)).status).toBe("live");
    expect(await momentsOf(id)).toEqual([]);
    expect(await newsCount()).toBe(count);
    for (const p of await squadOf(C.id, D.id)) expect(p.potential).toBe(PO);

    const end = await runMatchday(db, { now: new Date(kickoff + 180 * MINUTE), broadcast: true });
    expect(end.played.map((p) => p.fixtureId)).toEqual([id]);
    const rows = await momentsOf(id);
    expect(rows.length).toBeGreaterThan(0);
    expect(
      rows.map((r) => ({ playerId: r.playerId, kind: r.kind, gain: r.gain })).sort(byPlayer),
    ).toEqual((await recompute(id, before)).sort(byPlayer));
    expect(await newsCount()).toBe(count + rows.length);
  });

  describe("şampiyonluğu getiren maç", () => {
    let first: string;
    let second: string;
    let input: MatchInput;
    let scorer: string;
    let keeper: string;

    /** Oynanmış maçı elle kaydeder (skoru belirli olsun diye motor çalıştırılmaz). */
    const record = async (fixtureId: string, home: number, away: number) => {
      await db.insert(matches).values({
        fixtureId,
        homeScore: home,
        awayScore: away,
        stats: {} as never,
        lineups: {} as never,
        engineInput: {},
        positions: [],
      });
      await db.update(fixtures).set({ status: "played" }).where(eq(fixtures.id, fixtureId));
    };

    beforeAll(async () => {
      // İki kulüplü küçük bir sezon (sezon 2): A–B ve B–A.
      first = await addFixture(db, A.id, B.id, -200, "scheduled", 11);
      second = await addFixture(db, B.id, A.id, -100, "locked", 12);
      await db
        .update(fixtures)
        .set({ season: 2 })
        .where(inArray(fixtures.id, [first, second]));
      // İlk testteki A–B maçının dondurulan girdisi, ev sahibi B olacak şekilde çevrilir.
      const [locked] = await db
        .select({ input: matchInputs.input })
        .from(matchInputs)
        .innerJoin(fixtures, eq(fixtures.id, matchInputs.fixtureId))
        .where(eq(fixtures.homeClubId, A.id))
        .limit(1);
      input = { ...locked!.input, home: locked!.input.away, away: locked!.input.home };
      const lineup = input.away.tactic.lineup;
      keeper = lineup.find((s) => s.slot === 0)!.playerId;
      scorer = lineup.find((s) => s.slot === 10)!.playerId;
      await setSquad([A.id, B.id], { age: 19, potential: PO, bigMomentsUsed: 0 });
    });

    it("şampiyonluk bu maçla kesinleşiyorsa o taraf; önceden kesinse ya da kesinleşmiyorsa yok", async () => {
      // İlk maç oynanmadan: sonuç ne olursa olsun ikinci maç kalır, kimse kesin değildir.
      expect(await titleSide(db, await fixtureRow(first), { home: 3, away: 0 })).toBeNull();

      await record(first, 1, 0);
      const last = await fixtureRow(second);
      // A ilk maçı kazandı: ikinci maçta berabere kalsa da kazansa da şampiyon (deplasman tarafı).
      expect(await titleSide(db, last, { home: 0, away: 1 })).toBe("away");
      expect(await titleSide(db, last, { home: 2, away: 2 })).toBe("away");
      // B farklı kazanırsa puanlar eşit, averajla B şampiyon (ev sahibi tarafı).
      expect(await titleSide(db, last, { home: 3, away: 0 })).toBe("home");
    });

    it("şampiyonluk golü ve kurtarışı: genç oyuncuya an yazılır, kariyerde en fazla iki kez", async () => {
      const last = await fixtureRow(second);
      const finished = {
        score: { home: 0, away: 1 },
        events: [
          { type: "goal", side: "away", playerId: scorer, minute: 60 },
          { type: "save", side: "away", playerId: keeper, minute: 80 },
        ] satisfies BigMomentMatch["events"],
        ratings: null,
        playerOfTheMatchId: null,
      };
      const at = new Date();

      const once = await recordBigMoments(db, last, input, finished, at);
      expect(once.map((m) => [m.playerId, m.kind]).sort()).toEqual(
        [
          [scorer, "titleGoal"],
          [keeper, "titleSave"],
        ].sort(),
      );
      const stories = await db.select().from(news).where(eq(news.fixtureId, second));
      expect(stories).toHaveLength(2);
      const goalStory = stories.find((s) => s.playerIds[0] === scorer)!;
      expect(goalStory.body).toContain("şampiyonluğu getirdi");
      expect(goalStory.clubIds).toEqual([A.id]);
      expect(stories.find((s) => s.playerIds[0] === keeper)!.body).toContain(
        "80. dakikasındaki kurtarışıyla",
      );

      // Aynı an ikinci kez (ör. yeniden oynatılan maç): ikinci hak da kullanılır; üst sınır 100.
      await db.update(players).set({ potential: 99 }).where(eq(players.id, scorer));
      const twice = await recordBigMoments(db, last, input, finished, at);
      expect(twice).toHaveLength(2);
      const [star] = await db.select().from(players).where(eq(players.id, scorer));
      expect(star).toMatchObject({ potential: 100, bigMomentsUsed: 2 });
      const capped = (await momentsOf(second)).filter((r) => r.playerId === scorer).at(-1)!;
      expect(capped).toMatchObject({ potentialBefore: 99, potentialAfter: 100, gain: 1 });

      // Üçüncüsü yok: kariyer sınırı doldu.
      expect(await recordBigMoments(db, last, input, finished, at)).toEqual([]);
      expect(await momentsOf(second)).toHaveLength(4);
      expect(await db.select().from(news).where(eq(news.fixtureId, second))).toHaveLength(4);
    });

    it("şampiyonluk maçı değilse aynı gol ve kurtarış büyük an değildir", async () => {
      await setSquad([A.id, B.id], { bigMomentsUsed: 0, potential: PO });
      // Ayrı bir sezon (3): bu maçtan sonra bir maç daha var, B hâlâ yetişebilir.
      const plainId = await addFixture(db, B.id, A.id, -50, "locked", 21);
      const later = await addFixture(db, A.id, B.id, 500, "scheduled", 22);
      await db
        .update(fixtures)
        .set({ season: 3 })
        .where(inArray(fixtures.id, [plainId, later]));
      const plain = await fixtureRow(plainId);
      expect(await titleSide(db, plain, { home: 0, away: 1 })).toBeNull();
      const moments = await recordBigMoments(
        db,
        plain,
        input,
        {
          score: { home: 0, away: 1 },
          events: [
            { type: "goal", side: "away", playerId: scorer, minute: 60 },
            { type: "save", side: "away", playerId: keeper, minute: 80 },
          ],
          ratings: null,
          playerOfTheMatchId: null,
        },
        new Date(),
      );
      expect(moments).toEqual([]);
    });
  });

  describe("haber akışı ucu", () => {
    let total: number;

    beforeAll(async () => {
      // 23 duyuru: son üçü aynı anda (sıra id ile kesinleşir), biri yalnızca C kulübüyle ilgili.
      const base = Date.now() + 10 * MINUTE;
      await db.insert(news).values(
        Array.from({ length: 23 }, (_, i) => ({
          kind: "announcement" as const,
          title: `Duyuru ${i + 1}`,
          body: "Test duyurusu",
          clubIds: i === 5 ? [C.id] : [],
          createdAt: new Date(base + Math.min(i, 20) * 1000),
        })),
      );
      total = (await db.select({ n: sql<number>`count(*)::int` }).from(news))[0]!.n;
    });

    it("giriş yapmayan okuyamaz", async () => {
      expect((await get("/api/news", null)).statusCode).toBe(401);
    });

    it("en yeniden eskiye, imleçle sayfalanır; hiçbir haber atlanmaz ya da yinelenmez", async () => {
      const seen: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const res = await get(`/api/news${cursor ? `?cursor=${cursor}` : ""}`);
        expect(res.statusCode).toBe(200);
        const page: NewsPage = NewsPageSchema.parse(res.json());
        expect(page.items.length).toBeLessThanOrEqual(NEWS_PAGE_SIZE);
        const times = page.items.map((n) => n.publishedAt);
        expect(times).toEqual([...times].sort().reverse());
        seen.push(...page.items.map((n) => n.id));
        cursor = page.nextCursor;
        pages++;
      } while (cursor && pages < 10);
      expect(seen).toHaveLength(total);
      expect(new Set(seen).size).toBe(total);
      expect(pages).toBe(Math.ceil(total / NEWS_PAGE_SIZE));
    });

    it("kulübe ve türe göre süzülür; bilinmeyen imleç boş sayfa döner", async () => {
      const mine = NewsPageSchema.parse((await get(`/api/news?clubId=${C.id}`)).json());
      expect(mine.items.length).toBeGreaterThan(0);
      expect(mine.items.every((n) => n.clubIds.includes(C.id))).toBe(true);
      expect(mine.items.some((n) => n.title === "Duyuru 6")).toBe(true);

      const milestones = NewsPageSchema.parse((await get("/api/news?kind=milestone")).json());
      expect(milestones.items.length).toBeGreaterThan(0);
      expect(milestones.items.every((n) => n.kind === "milestone")).toBe(true);

      const unknown = await get("/api/news?cursor=00000000-0000-4000-8000-000000000000");
      expect(NewsPageSchema.parse(unknown.json())).toEqual({ items: [], nextCursor: null });
      expect((await get("/api/news?kind=yok")).statusCode).toBe(400);
    });
  });
});

function byPlayer(a: { playerId: string }, b: { playerId: string }): number {
  return a.playerId.localeCompare(b.playerId);
}

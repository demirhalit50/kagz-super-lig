import {
  HeadToHeadSchema,
  ManagerProfileSchema,
  ManagerSummarySchema,
  type Competition,
  type FixtureStatus,
} from "@kagz/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { hashPassword } from "../auth/password";
import type { Db } from "../db/client";
import {
  awardCandidates,
  clubs,
  cupRounds,
  cupTies,
  fixtures,
  matches,
  seasons,
  users,
} from "../db/schema";
import { walletTransactions } from "../db/schema-social";
import { runMatchday } from "../jobs/matchday";
import { fixtureManagers } from "../league/managers";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import {
  TEST_PASSWORD,
  addAdmin,
  addFixture,
  login,
  seedTestLeague,
  testConfig,
  type TestClub,
} from "../test/league";

const DAY = 24 * 60;
const UNKNOWN = "00000000-0000-4000-8000-000000000000";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;

const userIdOf = async (email: string) =>
  (await db.select({ id: users.id }).from(users).where(eq(users.email, email)))[0]!.id;

const addUser = async (email: string, displayName: string, role: "player" | "guest" = "player") =>
  (
    await db
      .insert(users)
      .values({ email, displayName, role, passwordHash: await hashPassword(TEST_PASSWORD) })
      .returning({ id: users.id })
  )[0]!.id;

describe.runIf(HAS_TEST_DB)("menajer sayfası ve ikili geçmiş (gerçek veritabanı)", () => {
  let A: TestClub;
  let B: TestClub;
  let C: TestClub;
  let D: TestClub;
  /** A'nın 1. sezondaki menajeri (sonra kulübü devreder), B ve C'nin menajerleri, A'nın yenisi. */
  let userA: string;
  let userB: string;
  let userC: string;
  let userX: string;
  let cookie: string;
  let round = 0;
  /** Maçlar: 1. sezon lig, kupa finali, 2. sezon, oynanmamışlar. */
  let first: string;
  let final: string;
  let second: string;
  let upcoming: string;
  let versusBot: string;

  /**
   * Maç kaydı: skor ve o andaki kulüp sahipleri (maç günü işinin yazdığı gibi). `status` verilirse
   * kesinleşmemiş maç (yayında) ya da oynanmamış maç (satırsız).
   */
  async function fixture(
    home: TestClub,
    away: TestClub,
    daysAgo: number,
    score: [number, number] | null,
    opts: {
      competition?: Competition;
      season?: number;
      forfeit?: boolean;
      status?: FixtureStatus;
      penalties?: [number, number];
    } = {},
  ): Promise<string> {
    const { status = "played", penalties, ...set } = opts;
    const id = await addFixture(db, home.id, away.id, -daysAgo * DAY, status, ++round);
    if (Object.keys(set).length) await db.update(fixtures).set(set).where(eq(fixtures.id, id));
    if (score) {
      await db.insert(matches).values({
        fixtureId: id,
        homeScore: score[0],
        awayScore: score[1],
        stats: {} as never,
        lineups: { home: [], away: [] },
        engineInput: {},
        positions: [],
        penaltiesHome: penalties?.[0] ?? null,
        penaltiesAway: penalties?.[1] ?? null,
        ...(await fixtureManagers(db, { homeClubId: home.id, awayClubId: away.id })),
      });
    }
    return id;
  }

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C, D] = (await seedTestLeague(db, 4)) as [TestClub, TestClub, TestClub, TestClub];
    app = await buildApp({ db, config: testConfig });
    userA = await userIdOf(A.email);
    userB = await userIdOf(B.email);
    userC = await userIdOf(C.email);
    cookie = await login(app, B.email);
    // D bot kulüp.
    await db.update(clubs).set({ ownerUserId: null, isBot: true }).where(eq(clubs.id, D.id));

    // 1. sezon (bitti): A şampiyon, B kupayı penaltılarla aldı.
    first = await fixture(A, B, 30, [3, 1]);
    await fixture(B, A, 28, [2, 2]);
    await fixture(A, C, 26, [0, 1]);
    await fixture(A, D, 24, [5, 0]);
    final = await fixture(B, A, 22, [1, 1], { competition: "cup", penalties: [4, 3] });
    await fixture(A, B, 21, [4, 0], { competition: "friendly" });
    await fixture(B, A, 20, [3, 0], { forfeit: true });
    await db.insert(cupRounds).values({
      season: 1,
      position: 1,
      key: "final",
      afterLeagueRound: 1,
      scheduledAt: new Date(),
    });
    await db
      .insert(cupTies)
      .values({ season: 1, position: 1, fixtureId: final, neutral: true, winnerClubId: B.id });
    await db.insert(seasons).values([
      { season: 1, startsOn: "2027-01-01", drawSeed: "test", endedAt: new Date() },
      { season: 2, startsOn: "2028-01-01", drawSeed: "test2" },
    ]);
    // Sezon ödülleri: A'nın oyuncusu Kürdon'dor, B'ninki Yılın Çöpü; kazanmayan aday sayılmaz.
    const candidate = (
      kind: "kurdondor" | "flop" | "puskas",
      playerId: string,
      clubId: string,
      winner: boolean,
    ) => ({
      season: 1,
      kind,
      position: 0,
      playerId,
      clubId,
      playerName: `Oyuncu ${kind}`,
      age: 24,
      matches: 4,
      winner,
    });
    await db
      .insert(awardCandidates)
      .values([
        candidate("kurdondor", A.first[9]!, A.id, true),
        candidate("flop", B.first[9]!, B.id, true),
        candidate("puskas", A.first[8]!, A.id, false),
      ]);
    // İddia: 100 yatırdı, 250 aldı; başlangıç jetonu ve alışveriş sayılmaz.
    await db.insert(walletTransactions).values(
      (
        [
          ["start", 1000],
          ["stake", -100],
          ["payout", 250],
          ["purchase", -50],
        ] as const
      ).map(([kind, amount]) => ({ userId: userA, kind, amount, dedupeKey: `test:${kind}` })),
    );

    // A el değiştirir: 2. sezonda kulübü yeni menajer yönetir.
    userX = await addUser("yeni@test.local", "Yeni Menajer");
    await db.update(clubs).set({ ownerUserId: userX }).where(eq(clubs.id, A.id));
    second = await fixture(A, B, 5, [2, 0], { season: 2 });
    // Yayını süren maç (sonucu gizli) ve oynanmamış maçlar.
    await fixture(A, B, 0, [9, 0], { season: 2, status: "live" });
    upcoming = await fixture(B, A, -1, null, { season: 2, status: "scheduled" });
    versusBot = await fixture(A, D, -2, null, { season: 2, status: "scheduled" });
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const get = (url: string, as: string | null = cookie) =>
    app.inject({ method: "GET", url: `/api${url}`, headers: as ? { cookie: as } : {} });
  const profile = async (userId: string) => {
    const res = await get(`/managers/${userId}`);
    expect(res.statusCode).toBe(200);
    return ManagerProfileSchema.parse(res.json());
  };
  const versus = async (url: string) => {
    const res = await get(url);
    expect(res.statusCode).toBe(200);
    return HeadToHeadSchema.nullable().parse(res.json());
  };

  it("giriş gerekir; misafir de görür", async () => {
    for (const url of ["/managers", `/managers/${userA}`, `/matches/${first}/head-to-head`]) {
      expect((await get(url, null)).statusCode).toBe(401);
    }
    await addUser("misafir@test.local", "Misafir", "guest");
    const guest = await login(app, "misafir@test.local");
    expect((await get("/managers", guest)).statusCode).toBe(200);
    expect((await get(`/managers/${userA}`, guest)).statusCode).toBe(200);
  });

  it("menajerler: kulübü olan ya da maç yönetmiş herkes; galibiyete, maça, ada göre", async () => {
    await addAdmin(db);
    const res = await get("/managers");
    const list = ManagerSummarySchema.array().parse(res.json());
    // Kulüpsüz admin ve misafir listede yok; kulübünü devreden eski menajer var.
    expect(list.map((m) => m.manager.userId)).toEqual([userA, userC, userX, userB]);
    expect(list.map((m) => m.manager.clubId)).toEqual([null, C.id, A.id, B.id]);
    expect(list.map((m) => m.record.wins)).toEqual([2, 1, 1, 0]);
    expect(list.map((m) => m.titles)).toEqual([1, 0, 0, 1]);
    expect(list.map((m) => m.seasons)).toEqual([1, 1, 1, 2]);
  });

  it("menajer sayfası: kulüp el değiştirse de kayıt menajerle kalır", async () => {
    const old = await profile(userA);
    expect(old.manager).toEqual({ userId: userA, name: "Sahip 1", clubId: null });
    expect(old.seasons).toBe(1);
    // Lig 3-1, 2-2, 0-1, bota 5-0 ve kupa 1-1 (penaltılar beraberlik); dostluk, hükmen ve yayındaki yok.
    expect(old.record).toEqual({
      played: 5,
      wins: 2,
      draws: 2,
      losses: 1,
      goalsFor: 11,
      goalsAgainst: 5,
    });
    expect(old.titles).toEqual([{ kind: "league", season: 1, clubId: A.id }]);
    expect(old.bestLeagueFinish).toEqual({ season: 1, clubId: A.id, position: 1 });
    expect(old.awards).toEqual([
      {
        season: 1,
        kind: "kurdondor",
        playerId: A.first[9]!,
        playerName: "Oyuncu kurdondor",
        clubId: A.id,
      },
    ]);
    expect(old.bettingNet).toBe(150);
    expect(old.clubs).toEqual([
      { clubId: A.id, clubName: "Test Kulübü 1", firstSeason: 1, lastSeason: 1, played: 5 },
    ]);

    // Yeni menajer: yalnızca kendi yönettiği maç; kulübün eski şampiyonluğu ona yazılmaz.
    const next = await profile(userX);
    expect(next.manager).toEqual({ userId: userX, name: "Yeni Menajer", clubId: A.id });
    expect(next.record).toMatchObject({ played: 1, wins: 1, goalsFor: 2, goalsAgainst: 0 });
    expect(next).toMatchObject({ seasons: 1, titles: [], bestLeagueFinish: null, awards: [] });
    expect(next.bettingNet).toBe(0);
    expect(next.clubs).toEqual([
      { clubId: A.id, clubName: "Test Kulübü 1", firstSeason: 2, lastSeason: 2, played: 1 },
    ]);
  });

  it("kupa şampiyonluğu finali yönetene; lig sırası sezonun son lig maçını yönetene", async () => {
    const b = await profile(userB);
    expect(b.record).toEqual({
      played: 4,
      wins: 0,
      draws: 2,
      losses: 2,
      goalsFor: 4,
      goalsAgainst: 8,
    });
    expect(b.seasons).toBe(2);
    expect(b.titles).toEqual([{ kind: "cup", season: 1, clubId: B.id }]);
    expect(b.bestLeagueFinish).toEqual({ season: 1, clubId: B.id, position: 2 });
    expect(b.awards.map((a) => a.kind)).toEqual(["flop"]);
    expect((await profile(userC)).bestLeagueFinish).toMatchObject({ position: 3 });
  });

  it("ikili geçmiş: resmi maçlar, en farklı maç, son maçlar; dostluk ayrı", async () => {
    const h = (await versus(`/managers/${userA}/head-to-head/${userB}`))!;
    expect(h.manager.userId).toBe(userA);
    expect(h.opponent).toEqual({ userId: userB, name: "Sahip 2", clubId: B.id });
    expect(h.record).toEqual({
      played: 3,
      wins: 1,
      draws: 2,
      losses: 0,
      goalsFor: 6,
      goalsAgainst: 4,
    });
    expect(h.biggestMargin).toMatchObject({ fixtureId: first, homeScore: 3, awayScore: 1 });
    expect(h.recent.map((m) => [m.competition, m.managerSide, m.homeScore, m.awayScore])).toEqual([
      ["cup", "away", 1, 1],
      ["league", "away", 2, 2],
      ["league", "home", 3, 1],
    ]);
    expect(h.recent[0]!.penalties).toEqual({ home: 4, away: 3 });
    expect(h.friendly).toMatchObject({ played: 1, wins: 1, goalsFor: 4, goalsAgainst: 0 });

    // Karşı taraftan aynı maçlar, sayılar ters.
    const back = (await versus(`/managers/${userB}/head-to-head/${userA}`))!;
    expect(back.record).toMatchObject({
      wins: 0,
      draws: 2,
      losses: 1,
      goalsFor: 4,
      goalsAgainst: 6,
    });
    expect(back.friendly).toMatchObject({ wins: 0, losses: 1 });
    // Hiç karşılaşmamış iki menajer: boş kayıt.
    const none = (await versus(`/managers/${userC}/head-to-head/${userX}`))!;
    expect(none).toMatchObject({ biggestMargin: null, recent: [] });
    expect(none.record.played).toBe(0);
  });

  it("maçın ikili geçmişi: oynanmış maçta o maçı yönetenler, oynanmamışta şu anki sahipler", async () => {
    // 1. sezon maçı: A'yı o gün yöneten eski menajer.
    const past = (await versus(`/matches/${first}/head-to-head`))!;
    expect([past.manager.userId, past.opponent.userId]).toEqual([userA, userB]);
    expect(past.record.played).toBe(3);

    const now = (await versus(`/matches/${second}/head-to-head`))!;
    expect([now.manager.userId, now.opponent.userId]).toEqual([userX, userB]);
    // Yayını süren 9-0 sayılmaz.
    expect(now.record).toMatchObject({ played: 1, wins: 1, goalsFor: 2, goalsAgainst: 0 });

    // Oynanmamış maç: ev sahibi B.
    const next = (await versus(`/matches/${upcoming}/head-to-head`))!;
    expect([next.manager.userId, next.opponent.userId]).toEqual([userB, userX]);
    expect(next.record).toMatchObject({ played: 1, losses: 1 });
    // Botla ikili geçmiş tutulmaz.
    expect(await versus(`/matches/${versusBot}/head-to-head`)).toBeNull();
  });

  it("bulunamayan menajer ve maç 404; kendisiyle ikili geçmiş 400", async () => {
    const admin = await userIdOf("yonetici@test.local");
    for (const url of [
      `/managers/${UNKNOWN}`,
      "/managers/yok",
      `/managers/${admin}`,
      `/managers/${userA}/head-to-head/${UNKNOWN}`,
      `/managers/${userA}/head-to-head/${admin}`,
      `/matches/${UNKNOWN}/head-to-head`,
      "/matches/yok/head-to-head",
    ]) {
      expect((await get(url)).statusCode, url).toBe(404);
    }
    expect((await get(`/managers/${userA}/head-to-head/${userA}`)).statusCode).toBe(400);
  });
});

describe.runIf(HAS_TEST_DB)("maçı yöneten menajerin kaydı (gerçek veritabanı)", () => {
  let A: TestClub;
  let B: TestClub;

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    app = await buildApp({ db, config: testConfig });
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const managersOf = async (fixtureId: string) =>
    (
      await db
        .select({ home: matches.homeManagerUserId, away: matches.awayManagerUserId })
        .from(matches)
        .where(eq(matches.fixtureId, fixtureId))
    )[0]!;

  it("maç günü işi maç başlarken iki kulübün sahibini yazar", async () => {
    const [userA, userB] = await Promise.all([A, B].map((c) => userIdOf(c.email)));
    const fixtureId = await addFixture(db, A.id, B.id, -1);
    expect((await runMatchday(db)).played.map((p) => p.fixtureId)).toEqual([fixtureId]);
    expect(await managersOf(fixtureId)).toEqual({ home: userA, away: userB });

    // Kulüp sonradan el değiştirse de maçın kaydı değişmez; sayfa eski menajerde kalır.
    await db.update(clubs).set({ ownerUserId: null, isBot: true }).where(eq(clubs.id, A.id));
    expect(await managersOf(fixtureId)).toEqual({ home: userA, away: userB });
    const cookie = await login(app, B.email);
    const res = await app.inject({
      method: "GET",
      url: `/api/managers/${userA}`,
      headers: { cookie },
    });
    expect(ManagerProfileSchema.parse(res.json())).toMatchObject({
      manager: { userId: userA, clubId: null },
      record: { played: 1 },
    });
  });

  it("hükmen biten maçta da yazılır; bot kulübün menajeri yoktur", async () => {
    const userB = await userIdOf(B.email);
    const fixtureId = await addFixture(db, A.id, B.id, 3 * DAY, "scheduled", 2);
    const admin = await login(app, await addAdmin(db));
    const res = await app.inject({
      method: "POST",
      url: `/api/admin/fixtures/${fixtureId}/cancel`,
      payload: { mode: "forfeit", winner: "away", reason: "Test: hükmen" },
      headers: { cookie: admin },
    });
    expect(res.statusCode).toBe(200);
    expect(await managersOf(fixtureId)).toEqual({ home: null, away: userB });
  });
});

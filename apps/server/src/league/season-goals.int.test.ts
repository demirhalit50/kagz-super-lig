import {
  ManagerProfileSchema,
  SeasonGoalSchema,
  SeasonGoalsSchema,
  WalletSchema,
  type SeasonGoal,
  type SeasonGoalKind,
  type SeasonGoals,
} from "@kagz/shared";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { hashPassword } from "../auth/password";
import type { Db } from "../db/client";
import {
  auditLog,
  clubs,
  fixtures,
  matchEvents,
  matches,
  news,
  players,
  seasonGoals,
  seasons,
  settings,
  users,
} from "../db/schema";
import { walletTransactions } from "../db/schema-social";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import {
  TEST_PASSWORD,
  addAdmin,
  login,
  seedTestLeague,
  testConfig,
  type TestClub,
} from "../test/league";
import { recordCupResult } from "./cup";
import { runSeasonEnd } from "./season-end";
import { achievedSeasonGoals, settleSeasonGoals } from "./season-goals";
import { startSeason } from "./service";

const UNKNOWN = "00000000-0000-4000-8000-000000000000";
const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);

type FixtureRow = typeof fixtures.$inferSelect;

describe.runIf(HAS_TEST_DB)("sezon hedefi (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let all: TestClub[];
  let A: TestClub;
  let B: TestClub;
  let C: TestClub;
  let D: TestClub;
  let E: TestClub;
  let F: TestClub;
  const cookies = new Map<string, string>();
  const owners = new Map<string, string>();
  let adminCookie: string;

  const cookieOf = (club: TestClub) => cookies.get(club.id)!;
  const goals = async (cookie: string, query = ""): Promise<SeasonGoals> => {
    const res = await app.inject({
      method: "GET",
      url: `/api/season-goals${query}`,
      headers: { cookie },
    });
    expect(res.statusCode).toBe(200);
    return SeasonGoalsSchema.parse(res.json());
  };
  const pick = (club: TestClub, kind: string, cookie: string | null = cookieOf(club)) =>
    app.inject({
      method: "PUT",
      url: `/api/clubs/${club.id}/season-goal`,
      headers: cookie ? { cookie } : {},
      payload: { kind },
    });
  const goalOf = (list: SeasonGoals, club: TestClub): SeasonGoal => {
    const goal = list.goals.find((g) => g.clubId === club.id);
    if (!goal) throw new Error("Hedef yok");
    return goal;
  };
  const leagueFixtures = (season = 1) =>
    db
      .select()
      .from(fixtures)
      .where(and(eq(fixtures.season, season), eq(fixtures.competition, "league")))
      .orderBy(asc(fixtures.scheduledAt), asc(fixtures.id));
  const lineupOf = (clubId: string) =>
    all
      .find((c) => c.id === clubId)!
      .first.slice(0, 11)
      .map((playerId, slot) => ({
        slot,
        playerId,
        shirtNumber: slot + 1,
        name: `Oyuncu ${slot + 1}`,
        position: "CM",
      }));
  /** Maçı elle kesinleştirir (skor ve ilk 11'ler; maç günü işinin yazdığı kayıtlar gibi). */
  const finish = async (f: FixtureRow, score: readonly [number, number]) => {
    await db.insert(matches).values({
      fixtureId: f.id,
      homeScore: score[0],
      awayScore: score[1],
      stats: {} as never,
      lineups: { home: lineupOf(f.homeClubId), away: lineupOf(f.awayClubId) },
      engineInput: {},
      positions: [],
    });
    await db.update(fixtures).set({ status: "played" }).where(eq(fixtures.id, f.id));
  };
  const goalRewards = () =>
    db.select().from(walletTransactions).where(eq(walletTransactions.kind, "seasonGoal"));

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    all = await seedTestLeague(db, 6);
    [A, B, C, D, E, F] = all as [TestClub, TestClub, TestClub, TestClub, TestClub, TestClub];
    await db.insert(settings).values([
      { key: "league.teams", value: 6 },
      // Transfer dönemleri kapalı: havuz bu dosyaya karışmasın.
      { key: "auction.enabled", value: false },
      // İki haftada dolabilsin diye küçük hedef.
      { key: "seasonGoal.youthMinutes", value: 500 },
    ]);
    app = await buildApp({ db, config: testConfig });
    for (const club of all) {
      cookies.set(club.id, await login(app, club.email));
      const [user] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, club.email));
      owners.set(club.id, user!.id);
    }
    adminCookie = await login(app, await addAdmin(db));
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("sezon başlamadan hedef seçilemez; liste boştur", async () => {
    expect(await goals(cookieOf(A))).toEqual({
      season: 1,
      selectionOpen: false,
      selectionClosesAt: null,
      reward: 3000,
      goals: [],
      options: null,
    });
    const res = await pick(A, "topThird");
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("selection_closed");
  });

  it("sezon başlayınca seçim açılır: seçenekler, seçme ve değiştirme, yetki", async () => {
    await startSeason(db, { startsOn: inDays(3), actor: null });
    const league = await leagueFixtures();
    expect(league).toHaveLength(30);

    const open = await goals(cookieOf(A));
    expect(open).toMatchObject({
      season: 1,
      selectionOpen: true,
      selectionClosesAt: league[0]!.scheduledAt.toISOString(),
      reward: 3000,
      goals: [],
    });
    // 6 kulüpte ilk üçte bir: ilk 2. Kupada yarı final turu var (6 kulüp: 1. tur, yarı final, final).
    expect(open.options).toEqual([
      { kind: "topThird", position: expect.any(Number), target: 2, clubs: 6 },
      { kind: "cup", round: "firstRound", target: "semiFinal", eliminated: false },
      { kind: "youth", minutes: 0, target: 500, maxAge: 21 },
    ]);
    // Kulübü olmayan (admin) listeyi görür ama seçeneği yoktur.
    expect((await goals(adminCookie)).options).toBeNull();

    const first = await pick(A, "youth");
    expect(first.statusCode).toBe(200);
    const picked = SeasonGoalSchema.parse(first.json());
    expect(picked).toMatchObject({
      season: 1,
      clubId: A.id,
      manager: { userId: owners.get(A.id), name: "Sahip 1" },
      kind: "youth",
      status: "active",
      met: false,
      progress: { kind: "youth", minutes: 0, target: 500, maxAge: 21 },
      reward: null,
    });
    // İlk lig maçı başlayana kadar değiştirilebilir: aynı kayıt güncellenir.
    const changed = SeasonGoalSchema.parse((await pick(A, "topThird")).json());
    expect(changed.id).toBe(picked.id);
    expect(changed.kind).toBe("topThird");

    // Yalnızca kulübün sahibi seçer.
    expect((await pick(B, "cup", cookieOf(A))).statusCode).toBe(403);
    expect((await pick(B, "cup", adminCookie)).statusCode).toBe(403);
    expect((await pick(B, "cup", null)).statusCode).toBe(401);
    expect((await pick({ ...A, id: UNKNOWN }, "cup", cookieOf(A))).statusCode).toBe(404);
    expect((await pick(A, "title")).statusCode).toBe(400);

    const kinds: [TestClub, SeasonGoalKind][] = [
      [B, "cup"],
      [C, "youth"],
      [D, "topThird"],
      [E, "cup"],
      [F, "youth"],
    ];
    for (const [club, kind] of kinds) expect((await pick(club, kind)).statusCode).toBe(200);

    // Hedefler herkese açık (başka kulübün menajeri ve admin de görür).
    const list = await goals(cookieOf(D));
    expect(list.goals).toHaveLength(6);
    expect(list.goals.every((g) => g.status === "active" && g.reward === null)).toBe(true);
    expect(goalOf(list, B)).toMatchObject({ kind: "cup", manager: { name: "Sahip 2" } });
    expect((await goals(adminCookie)).goals).toHaveLength(6);
  });

  it("ilk lig maçı başlayınca (yayın ya da saati gelince) seçim kilitlenir", async () => {
    const league = await leagueFixtures();
    const opener = league[0]!;
    const later = league[29]!;

    // Bir lig maçı yayında.
    await db.update(fixtures).set({ status: "live" }).where(eq(fixtures.id, later.id));
    expect((await goals(cookieOf(A))).selectionOpen).toBe(false);
    const closed = await pick(A, "cup");
    expect(closed.statusCode).toBe(409);
    expect(closed.json().error.code).toBe("selection_closed");
    await db.update(fixtures).set({ status: "scheduled" }).where(eq(fixtures.id, later.id));
    expect((await goals(cookieOf(A))).selectionOpen).toBe(true);

    // Maç saati geçti (maç günü işi gecikse de seçim kapanır).
    const past = new Date(Date.now() - 60_000);
    await db.update(fixtures).set({ scheduledAt: past }).where(eq(fixtures.id, opener.id));
    const due = await goals(cookieOf(A));
    expect(due.selectionOpen).toBe(false);
    expect(due.selectionClosesAt).toBe(past.toISOString());
    expect((await pick(A, "cup")).statusCode).toBe(409);
    await db
      .update(fixtures)
      .set({ scheduledAt: opener.scheduledAt })
      .where(eq(fixtures.id, opener.id));
    expect((await goals(cookieOf(A))).selectionOpen).toBe(true);
    // Reddedilen istekler hedefi değiştirmedi.
    expect(goalOf(await goals(cookieOf(A)), A).kind).toBe("topThird");
  });

  it("ilerleme: puan tablosu sırası ve genç oyuncuların lig dakikaları", async () => {
    // Yaşlar: herkes 25; C'nin üç genci ve genç yedeği; diğer kulüplerin ilk oyuncusu 19.
    await db.update(players).set({ age: 25 }).where(eq(players.squad, "first"));
    const setAge = (ids: string[], age: number) =>
      db.update(players).set({ age }).where(inArray(players.id, ids));
    await setAge([C.first[0]!, C.first[1]!, C.first[2]!], 20);
    await setAge([C.first[11]!], 21);
    // 22 yaşındaki sayılmaz (sınır 21, dahil).
    await setAge([C.first[3]!], 22);
    await setAge(
      all.filter((c) => c.id !== C.id).map((c) => c.first[0]!),
      19,
    );

    const league = await leagueFixtures();
    const firstTwo = league.filter((f) => f.round <= 2);
    expect(firstTwo).toHaveLength(6);
    // A hep 2-0 kazanır, D hep 0-2 kaybeder, diğer maçlar 1-1.
    const scoreOf = (f: FixtureRow): [number, number] => {
      if (f.homeClubId === A.id) return [2, 0];
      if (f.awayClubId === A.id) return [0, 2];
      if (f.homeClubId === D.id) return [0, 2];
      if (f.awayClubId === D.id) return [2, 0];
      return [1, 1];
    };
    for (const f of firstTwo) await finish(f, scoreOf(f));

    // C'nin maçları: 1. haftada 60'ta genç yedek girer (genç çıkar), 2. haftada bir genç 80'de atılır.
    const ofC = firstTwo.filter((f) => f.homeClubId === C.id || f.awayClubId === C.id);
    expect(ofC.map((f) => f.round)).toEqual([1, 2]);
    const sideOfC = (f: FixtureRow) => (f.homeClubId === C.id ? "home" : "away");
    await db.insert(matchEvents).values([
      {
        fixtureId: ofC[0]!.id,
        seq: 1,
        t: 3600,
        minute: 60,
        type: "substitution",
        side: sideOfC(ofC[0]!),
        playerId: C.first[11]!,
        targetPlayerId: C.first[0]!,
        snapshot: {} as never,
      },
      {
        fixtureId: ofC[1]!.id,
        seq: 1,
        t: 4800,
        minute: 80,
        type: "redCard",
        side: sideOfC(ofC[1]!),
        playerId: C.first[1]!,
        targetPlayerId: null,
        snapshot: {} as never,
      },
    ]);

    const list = await goals(cookieOf(C));
    expect(list.selectionOpen).toBe(false);
    expect(goalOf(list, A)).toMatchObject({
      status: "active",
      met: true,
      progress: { kind: "topThird", position: 1, target: 2, clubs: 6 },
    });
    expect(goalOf(list, D)).toMatchObject({
      status: "active",
      met: false,
      progress: { kind: "topThird", position: 6, target: 2, clubs: 6 },
    });
    // C: 1. hafta 60 + 90 + 90 + 30 (yedek), 2. hafta 90 + 80 + 90. Rakiplerin gençleri C'ye yazılmaz.
    expect(goalOf(list, C)).toMatchObject({
      met: true,
      progress: { kind: "youth", minutes: 530, target: 500, maxAge: 21 },
    });
    // F'nin tek genci iki maçı da oynadı.
    expect(goalOf(list, F)).toMatchObject({
      met: false,
      progress: { kind: "youth", minutes: 180, target: 500, maxAge: 21 },
    });
    // Soranın seçenekleri de aynı hesaptan.
    expect(list.options).toContainEqual({ kind: "youth", minutes: 530, target: 500, maxAge: 21 });
  });

  it("ilerleme: kupada yarı finale çıkan tutturur, 1. turda elenen tutturamaz", async () => {
    const firstRound = await db
      .select()
      .from(fixtures)
      .where(and(eq(fixtures.season, 1), eq(fixtures.competition, "cup")));
    expect(firstRound).toHaveLength(3);
    // E farklı kaybeder (şanslı kaybeden olamaz), B kazanır; diğer maçları ev sahibi 1-0 alır.
    const scoreOf = (f: FixtureRow): [number, number] => {
      if (f.homeClubId === E.id) return [0, 5];
      if (f.awayClubId === E.id) return [5, 0];
      if (f.awayClubId === B.id) return [0, 1];
      return [1, 0];
    };
    for (const f of firstRound) {
      await finish(f, scoreOf(f));
      await recordCupResult(db, f, new Date());
    }

    const list = await goals(cookieOf(B));
    expect(goalOf(list, B)).toMatchObject({
      status: "active",
      met: true,
      progress: { kind: "cup", round: "semiFinal", target: "semiFinal", eliminated: false },
    });
    expect(goalOf(list, E)).toMatchObject({
      status: "active",
      met: false,
      progress: { kind: "cup", round: "firstRound", target: "semiFinal", eliminated: true },
    });
  });

  it("kulüp el değiştirirse hedef düşer (hedef onu seçen menajerindir)", async () => {
    const [owner] = await db
      .insert(users)
      .values({
        email: "yeni-sahip@test.local",
        displayName: "Yeni Sahip",
        passwordHash: await hashPassword(TEST_PASSWORD),
      })
      .returning({ id: users.id });
    await db.update(clubs).set({ ownerUserId: owner!.id }).where(eq(clubs.id, F.id));

    const list = await goals(cookieOf(A));
    expect(goalOf(list, F)).toMatchObject({
      manager: { userId: owners.get(F.id), name: "Sahip 6" },
      status: "void",
      met: false,
    });
    // Yeni sahip, seçim kapandığı için hedef seçemez.
    const res = await pick(F, "cup", await login(app, "yeni-sahip@test.local"));
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("selection_closed");
  });

  it("sezon kapanırken değerlendirilir: jeton, rozet, haber; bir kez", async () => {
    await db.update(fixtures).set({ status: "played" }).where(eq(fixtures.season, 1));
    expect(await runSeasonEnd(db, 1)).not.toBeNull();

    const list = await goals(cookieOf(A), "?season=1");
    expect(list).toMatchObject({ season: 1, selectionOpen: false, options: null });
    expect(Object.fromEntries(all.map((c) => [c.id, goalOf(list, c).status]))).toEqual({
      [A.id]: "achieved",
      [B.id]: "achieved",
      [C.id]: "achieved",
      [D.id]: "failed",
      [E.id]: "failed",
      [F.id]: "void",
    });
    expect(goalOf(list, A)).toMatchObject({ met: true, reward: 3000 });
    expect(goalOf(list, D)).toMatchObject({ met: false, reward: null });
    expect(goalOf(list, F)).toMatchObject({ met: false, reward: null });
    // Sezon sonundaki ilerleme saklanır: oyuncular yaş alsa da (21 → 22) değer değişmez.
    const [sub] = await db.select().from(players).where(eq(players.id, C.first[11]!));
    expect(sub!.age).toBe(22);
    expect(goalOf(list, C).progress).toEqual({
      kind: "youth",
      minutes: 530,
      target: 500,
      maxAge: 21,
    });

    // Jeton: tutturan üç menajere birer kez; kulüp kasasına para girmez (cüzdan hareketi).
    const rewards = await goalRewards();
    expect(rewards.map((r) => r.amount)).toEqual([3000, 3000, 3000]);
    expect(new Set(rewards.map((r) => r.userId))).toEqual(
      new Set([A, B, C].map((c) => owners.get(c.id))),
    );
    const walletRes = await app.inject({
      method: "GET",
      url: "/api/wallet",
      headers: { cookie: cookieOf(A) },
    });
    expect(walletRes.statusCode).toBe(200);
    const wallet = WalletSchema.parse(walletRes.json());
    // Başlangıç jetonu (1000) + ödül.
    expect(wallet.balance).toBe(4000);
    expect(wallet.transactions).toContainEqual(
      expect.objectContaining({ kind: "seasonGoal", amount: 3000, refId: goalOf(list, A).id }),
    );

    // Haber: tutan ve tutmayan hedefler tek haberde; düşen hedef yok.
    const items = await db
      .select()
      .from(news)
      .where(eq(news.title, "1. sezonun hedefleri: kim tutturdu?"));
    expect(items).toHaveLength(1);
    const lines = items[0]!.body.split("\n");
    expect(lines).toHaveLength(5);
    expect(lines).toContain("Test Kulübü 1 (Sahip 1): Üst sıra hedefi tuttu");
    expect(lines).toContain("Test Kulübü 2 (Sahip 2): Kupa hedefi tuttu");
    expect(lines).toContain("Test Kulübü 3 (Sahip 3): Gençlik hedefi tuttu");
    expect(lines).toContain("Test Kulübü 4 (Sahip 4): Üst sıra hedefi tutmadı");
    expect(lines).toContain("Test Kulübü 5 (Sahip 5): Kupa hedefi tutmadı");
    expect(items[0]!.body).not.toContain("Test Kulübü 6");
    expect(items[0]!.kind).toBe("headline");

    // Sezon kapanışının işlem kaydında.
    const [audit] = await db.select().from(auditLog).where(eq(auditLog.action, "season.end"));
    expect((audit!.after as { seasonGoals?: string[] }).seasonGoals).toEqual(lines);

    // Menajer sayfasındaki rozet: yalnızca tutan hedef.
    const profile = async (club: TestClub) => {
      const res = await app.inject({
        method: "GET",
        url: `/api/managers/${owners.get(club.id)}`,
        headers: { cookie: cookieOf(A) },
      });
      expect(res.statusCode).toBe(200);
      return ManagerProfileSchema.parse(res.json());
    };
    expect((await profile(A)).seasonGoals).toEqual([{ season: 1, kind: "topThird", clubId: A.id }]);
    expect((await profile(D)).seasonGoals).toEqual([]);
    // Düşen hedef rozet olmaz (F'nin eski menajeri).
    expect(await achievedSeasonGoals(db, owners.get(F.id)!)).toEqual([]);

    // Yeniden çalışırsa hiçbir şey yapmaz.
    expect(await settleSeasonGoals(db, 1, new Date())).toEqual([]);
    expect(await goalRewards()).toHaveLength(3);
  });

  it("iptal edilen sezonda hedefler düşer; sezon kaydı silinince hedefleri de silinir", async () => {
    await startSeason(db, { startsOn: inDays(150), actor: null });
    expect((await goals(cookieOf(A))).season).toBe(2);
    expect((await pick(A, "youth")).statusCode).toBe(200);
    expect((await pick(B, "topThird")).statusCode).toBe(200);
    // Önceki sezonun hedefleri yerinde.
    expect((await goals(cookieOf(A), "?season=1")).goals).toHaveLength(6);

    await db.update(seasons).set({ cancelledAt: new Date() }).where(eq(seasons.season, 2));
    const cancelled = await goals(cookieOf(A));
    expect(cancelled).toMatchObject({ season: 2, selectionOpen: false, options: null });
    expect(cancelled.goals.map((g) => [g.status, g.met])).toEqual([
      ["void", false],
      ["void", false],
    ]);
    expect((await pick(A, "cup")).statusCode).toBe(409);

    // Değerlendirme: ödül ve haber yok.
    expect(await settleSeasonGoals(db, 2, new Date())).toEqual([]);
    const rows = await db.select().from(seasonGoals).where(eq(seasonGoals.season, 2));
    expect(rows.map((r) => [r.status, r.reward])).toEqual([
      ["void", null],
      ["void", null],
    ]);
    expect(await goalRewards()).toHaveLength(3);
    expect(
      await db.select().from(news).where(eq(news.title, "2. sezonun hedefleri: kim tutturdu?")),
    ).toHaveLength(0);

    // Sezon numarası yeniden kullanılırken ya da lig sıfırlanırken `seasons` satırı silinir.
    await db.delete(seasons).where(eq(seasons.season, 2));
    expect(await db.select().from(seasonGoals).where(eq(seasonGoals.season, 2))).toHaveLength(0);
    expect(await db.select().from(seasonGoals).where(eq(seasonGoals.season, 1))).toHaveLength(6);
  });
});

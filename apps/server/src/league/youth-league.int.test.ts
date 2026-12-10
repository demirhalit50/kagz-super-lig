import { simulateYouthMatch } from "@kagz/engine";
import { ClubTrainingSchema, YouthLeagueSchema } from "@kagz/shared";
import { and, asc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  clubs,
  developmentRuns,
  fixtures,
  matchInputs,
  matches,
  players,
  settings,
  youthMatches,
} from "../db/schema";
import { runMatchday } from "../jobs/matchday";
import { SETTINGS } from "../settings/defaults";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { recentMinutes, runWeeklyDevelopment } from "./development";
import { startSeason } from "./service";
import { youthMatchTeam } from "./youth-league";

const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);

describe.runIf(HAS_TEST_DB)("PAF ligi ve PAF antrenman odağı (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let cookieA: string;
  let cookieB: string;
  /** Sezonun maç günleri, hafta sırasıyla. */
  let dates: Date[];

  const get = (url: string, cookie?: string) =>
    app.inject({ method: "GET", url, headers: cookie ? { cookie } : {} });
  const league = async () => {
    const res = await get("/api/youth-league", cookieB);
    expect(res.statusCode).toBe(200);
    return YouthLeagueSchema.parse(res.json());
  };
  const youth = (clubId: string) =>
    db
      .select()
      .from(players)
      .where(and(eq(players.clubId, clubId), eq(players.squad, "paf")))
      .orderBy(asc(players.id));

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    await db.insert(settings).values([
      { key: "league.teams", value: 2 },
      { key: "auction.enabled", value: false },
      // Kupa ayrı testte (cup.int.test.ts).
      { key: "cup.enabled", value: false },
      { key: "bigMoments.baseChance", value: 0 },
    ]);
    app = await buildApp({ db, config: testConfig });
    cookieA = await login(app, A.email);
    cookieB = await login(app, B.email);
    await startSeason(db, { startsOn: inDays(3), actor: null });
    const rows = await db
      .selectDistinct({ round: fixtures.round, at: fixtures.scheduledAt })
      .from(fixtures)
      .orderBy(asc(fixtures.round));
    dates = rows.map((r) => r.at);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("sezon başında PAF ligi boştur: herkes sıfır puanla, son hafta yok", async () => {
    expect((await get("/api/youth-league")).statusCode).toBe(401);
    const table = await league();
    expect(table).toMatchObject({ season: 1, lastRound: null });
    expect(table.rows).toHaveLength(2);
    expect(table.rows.every((r) => r.played === 0 && r.points === 0)).toBe(true);
  });

  it("maç kadrosu: kayıtlı kadro kullanılır; yoksa bir kaleci ve en güçlüler seçilir", async () => {
    const squad = await youth(A.id);
    const auto = youthMatchTeam(squad, null);
    expect(auto.starters).toHaveLength(11);
    expect(auto.starters.filter((p) => p.position === "GK")).toHaveLength(1);
    expect(auto.bench).toHaveLength(1);
    // En zayıf saha oyuncusu yedekte kalır.
    const outfield = squad.filter((p) => p.id !== auto.starters[0]!.id);
    const weakest = Math.min(...outfield.map((p) => p.currentAbility));
    expect(auto.bench[0]!.currentAbility).toBeLessThanOrEqual(
      Math.min(...auto.starters.slice(1).map((p) => p.currentAbility)),
    );
    expect(weakest).toBeLessThanOrEqual(auto.bench[0]!.currentAbility);

    const ids = squad.map((p) => p.id);
    const saved = { starters: ids.slice(1, 12), bench: [ids[0]!] };
    const chosen = youthMatchTeam(squad, saved);
    expect(chosen.starters.map((p) => p.id)).toEqual(saved.starters);
    // Kadrodaki bir oyuncu oynayamıyorsa (A takım maç kadrosunda) yerine ilk yedek geçer.
    const without = youthMatchTeam(
      squad.filter((p) => p.id !== ids[1]),
      saved,
    );
    expect(without.starters[0]!.id).toBe(ids[0]);
    expect(without.bench).toEqual([]);
  });

  it("A takım maçıyla aynı gün PAF maçı oynanır: skor, gol atanlar ve dakikalar yazılır", async () => {
    // A, PAF maç kadrosunu kendisi seçer; B otomatik.
    const squadA = await youth(A.id);
    const lineup = { starters: squadA.slice(0, 11).map((p) => p.id), bench: [squadA[11]!.id] };
    const savedLineup = await app.inject({
      method: "PUT",
      url: `/api/clubs/${A.id}/youth/lineup`,
      headers: { cookie: cookieA },
      payload: { lineup },
    });
    expect(savedLineup.statusCode).toBe(200);

    // Maçtan önceki kadrolar (maçın ardından haftalık gelişim MY'leri değiştirir).
    const [fixture] = await db.select().from(fixtures).where(eq(fixtures.round, 1));
    const home = fixture!.homeClubId === A.id ? A : B;
    const away = home === A ? B : A;
    const teamOf = async (club: TestClub) => {
      const [c] = await db.select().from(clubs).where(eq(clubs.id, club.id));
      return youthMatchTeam(await youth(club.id), c!.youthLineup);
    };
    const teams = { home: await teamOf(home), away: await teamOf(away) };

    const summary = await runMatchday(db, { now: dates[0]! });
    expect(summary.failed).toEqual([]);
    expect(summary.played).toHaveLength(1);
    const [row] = await db
      .select()
      .from(youthMatches)
      .where(eq(youthMatches.fixtureId, fixture!.id));
    expect(row).toBeDefined();

    // Sonuç maçın tohumundan yeniden hesaplanabilir.
    const again = simulateYouthMatch(
      teams.home,
      teams.away,
      `kagz-youth-match:${fixture!.seed}`,
      SETTINGS["youth.match"].default,
    );
    expect({ home: row!.homeScore, away: row!.awayScore }).toEqual(again.score);
    expect(row!.minutes).toEqual(again.minutes);
    expect(row!.scorers.map((s) => [s.playerId, s.minute])).toEqual(
      again.scorers.map((s) => [s.playerId, s.minute]),
    );
    // A'nın seçtiği 11 sahaya çıktı; A takım oyuncuları PAF maçında oynamaz.
    for (const id of lineup.starters) expect(row!.minutes[id]).toBeGreaterThan(0);
    expect(Object.keys(row!.minutes).some((id) => A.first.includes(id))).toBe(false);

    const table = await league();
    expect(table.lastRound).toMatchObject({ round: 1 });
    expect(table.lastRound!.results).toEqual([
      {
        homeClubId: fixture!.homeClubId,
        awayClubId: fixture!.awayClubId,
        score: again.score,
        scorers: row!.scorers,
      },
    ]);
    const total = again.score.home + again.score.away;
    expect(table.rows.reduce((s, r) => s + r.goalsFor, 0)).toBe(total);
    expect(table.rows.every((r) => r.played === 1)).toBe(true);
    // PAF tablosu A takım tablosundan bağımsızdır.
    const [first] = await db.select().from(matches).where(eq(matches.fixtureId, fixture!.id));
    expect(first).toBeDefined();

    // Aynı maç ikinci kez kesinleşse de PAF maçı bir kez oynanır.
    expect(await db.select().from(youthMatches)).toHaveLength(1);
  });

  it("PAF dakikaları haftalık gelişimin süre faktörüne girer", async () => {
    const [fixture] = await db.select().from(fixtures).where(eq(fixtures.round, 1));
    const [row] = await db
      .select()
      .from(youthMatches)
      .where(eq(youthMatches.fixtureId, fixture!.id));
    const minutes = await recentMinutes(db, 1, 1);
    expect(minutes.hasYouthMatches(A.id)).toBe(true);
    expect(minutes.available(A.id)).toBe(90);
    const squad = await youth(A.id);
    for (const p of squad) {
      expect(minutes.minutes(A.id, p.id)).toBe(row!.minutes[p.id] ?? 0);
    }
    // Gelişim PAF oyuncularını da kapsar.
    expect(await runWeeklyDevelopment(db, 1, 1)).toBe(
      (await db.select().from(players)).filter((p) => p.clubId).length,
    );
    const [run] = await db.select().from(developmentRuns);
    expect(run).toMatchObject({ season: 1, week: 1 });
  });

  it("A takımın maç kadrosuna yazılan PAF oyuncusu o hafta PAF maçında oynamaz", async () => {
    // B'nin A takımından 10 kişi sakat: maç kadrosu PAF'tan tamamlanır.
    const first = await db
      .select()
      .from(players)
      .where(and(eq(players.clubId, B.id), eq(players.squad, "first")));
    for (const p of first.slice(0, 10)) {
      await db.update(players).set({ injuredMatches: 3 }).where(eq(players.id, p.id));
    }
    const summary = await runMatchday(db, { now: dates[1]! });
    expect(summary.failed).toEqual([]);
    const [fixture] = await db.select().from(fixtures).where(eq(fixtures.round, 2));
    const [input] = await db
      .select()
      .from(matchInputs)
      .where(eq(matchInputs.fixtureId, fixture!.id));
    const side = fixture!.homeClubId === B.id ? input!.input.home : input!.input.away;
    const youthIds = new Set((await youth(B.id)).map((p) => p.id));
    const calledUp = side.players.filter((p) => youthIds.has(p.id)).map((p) => p.id);
    expect(calledUp.length).toBeGreaterThan(0);
    const [row] = await db
      .select()
      .from(youthMatches)
      .where(eq(youthMatches.fixtureId, fixture!.id));
    for (const id of calledUp) expect(row!.minutes[id]).toBeUndefined();
    expect((await league()).lastRound).toMatchObject({ round: 2 });
  });

  it("PAF'ın ayrı antrenman odağı: yalnızca sahibi görür ve değiştirir; A takım odağından bağımsız", async () => {
    const url = `/api/clubs/${A.id}/youth/training`;
    expect((await get(url)).statusCode).toBe(401);
    expect((await get(url, cookieB)).statusCode).toBe(403);
    expect(ClubTrainingSchema.parse((await get(url, cookieA)).json())).toEqual({
      clubId: A.id,
      focus: "balanced",
      updatedAt: null,
      rates: { focus: 1.2, other: 0.93 },
    });
    const put = (cookie: string, focus: string) =>
      app.inject({ method: "PUT", url, headers: { cookie }, payload: { focus } });
    expect((await put(cookieB, "physical")).statusCode).toBe(403);
    expect((await put(cookieA, "uçma")).statusCode).toBe(400);
    const saved = await put(cookieA, "physical");
    expect(saved.statusCode).toBe(200);
    const training = ClubTrainingSchema.parse(saved.json());
    expect(training).toMatchObject({ clubId: A.id, focus: "physical" });
    expect(training.updatedAt).not.toBeNull();
    const [club] = await db.select().from(clubs).where(eq(clubs.id, A.id));
    expect(club).toMatchObject({ youthTrainingFocus: "physical", trainingFocus: "balanced" });
    const main = await get(`/api/clubs/${A.id}/training`, cookieA);
    expect(ClubTrainingSchema.parse(main.json()).focus).toBe("balanced");
  });
});

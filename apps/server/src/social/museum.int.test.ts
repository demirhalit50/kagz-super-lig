import { ClubMuseumSchema, type ClubMuseum, type MatchLineups } from "@kagz/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  auctionLots,
  auctions,
  awardCandidates,
  bids,
  cupRounds,
  cupTies,
  fixtures,
  matchEvents,
  matches,
  players,
  seasonDivisions,
  seasons,
  tournaments,
} from "../db/schema";
import { goalOfWeekResults } from "../db/schema-social";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, login, seedTestLeague, testConfig, type TestClub } from "../test/league";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let B: TestClub;
let C: TestClub;
let D: TestClub;
let E: TestClub;
let F: TestClub;
let cookie: string;
let bigWin: string;
const DAY_MIN = 24 * 60;

const lineup = (ids: string[]) =>
  ids.slice(0, 11).map((playerId, slot) => ({
    slot,
    playerId,
    shirtNumber: slot + 1,
    name: `Oyuncu ${slot + 1}`,
    position: slot === 0 ? "GK" : "ST",
  }));

/** Oynanmış maç: skor, kadrolar ve gol olayları (`[seq, type, side, playerId]`). */
async function playedMatch(
  home: TestClub,
  away: TestClub,
  daysAgo: number,
  score: [number, number],
  events: [number, string, "home" | "away", string][],
  /** Kupa maçı, başka sezon ya da iki ligde lig. */
  opts: { competition?: "cup"; round?: number; season?: number; division?: "super" | "first" } = {},
): Promise<string> {
  const id = await addFixture(db, home.id, away.id, -daysAgo * DAY_MIN, "played", opts.round ?? 1);
  const { round: _round, ...set } = opts;
  if (Object.keys(set).length) await db.update(fixtures).set(set).where(eq(fixtures.id, id));
  const lineups: MatchLineups = {
    home: lineup(home.first),
    away: lineup(away.first),
    bench: { home: [], away: [] },
  };
  await db.insert(matches).values({
    fixtureId: id,
    homeScore: score[0],
    awayScore: score[1],
    stats: {} as never,
    lineups,
    engineInput: {},
    positions: [],
  });
  if (events.length) {
    await db.insert(matchEvents).values(
      events.map(([seq, type, side, playerId]) => ({
        fixtureId: id,
        seq,
        t: seq * 30,
        minute: seq,
        type,
        side,
        playerId,
        snapshot: {} as never,
      })),
    );
  }
  return id;
}

describe.runIf(HAS_TEST_DB)("kulüp müzesi (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C, D, E, F] = (await seedTestLeague(db, 6)) as [
      TestClub,
      TestClub,
      TestClub,
      TestClub,
      TestClub,
      TestClub,
    ];
    app = await buildApp({ db, config: testConfig });
    cookie = await login(app, B.email);

    const striker = A.first[9]!;
    bigWin = await playedMatch(
      A,
      B,
      20,
      [4, 0],
      [
        [10, "goal", "home", striker],
        [20, "goal", "home", striker],
        [30, "goal", "home", A.first[8]!],
        // Kendi kalesine gol: B'nin oyuncusu A'ya yazıldı, kimsenin golü sayılmaz.
        [39, "ownGoal", "away", B.first[3]!],
        [40, "goal", "home", B.first[3]!],
      ],
    );
    await playedMatch(
      B,
      A,
      13,
      [1, 2],
      [
        [10, "goal", "away", striker],
        [20, "goal", "home", B.first[9]!],
        [30, "substitution", "away", A.paf],
        [40, "goal", "away", A.paf],
      ],
    );

    // Kupa maçları: B iki kez 5-0 kazanır. Puan tablosuna sayılsaydı averajla B şampiyon olurdu.
    await playedMatch(B, A, 12, [5, 0], [], { competition: "cup", round: 11 });
    const final = await playedMatch(B, A, 11, [5, 0], [], { competition: "cup", round: 12 });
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

    // Biten sezon: A şampiyon. Forvet sonra satılmış (A'da değil).
    await db.insert(seasons).values([
      { season: 1, startsOn: "2027-01-01", drawSeed: "test", endedAt: new Date() },
      { season: 2, startsOn: "2028-01-01", drawSeed: "test2", endedAt: new Date() },
    ]);
    // 2. sezon iki lig: Süper Lig'de C, 1. Lig'de E birinci.
    await db.insert(seasonDivisions).values([
      { season: 2, clubId: C.id, division: "super" },
      { season: 2, clubId: D.id, division: "super" },
      { season: 2, clubId: E.id, division: "first" },
      { season: 2, clubId: F.id, division: "first" },
    ]);
    await playedMatch(C, D, 5, [1, 0], [], { season: 2, division: "super" });
    await playedMatch(E, F, 5, [3, 0], [], { season: 2, division: "first" });

    // Sezon ödülleri (açıklandı): forvet A'dayken Kürdon'dor ve Puskás, A'nın transferi Yılın
    // Çöpü; B'nin hiç oynamamış PAF oyuncusu genç oyuncu. Kazanmayan aday sayılmaz.
    const cand = (
      kind: "kurdondor" | "puskas" | "youngPlayer" | "flop",
      playerId: string,
      clubId: string,
      winner: boolean,
      position = 0,
    ) => ({
      season: 1,
      kind,
      position,
      playerId,
      clubId,
      playerName: winner ? "Ödüllü" : "Aday",
      age: 22,
      matches: 2,
      winner,
    });
    await db.insert(awardCandidates).values([
      cand("kurdondor", striker, A.id, true),
      cand("kurdondor", B.first[9]!, B.id, false, 1),
      {
        ...cand("puskas", striker, A.id, true),
        goal: { fixtureId: bigWin, week: 2, t: 600, minute: 20, difficulty: 77 },
      },
      cand("flop", A.first[5]!, A.id, true),
      cand("youngPlayer", B.paf, B.id, true),
    ]);
    await db.update(players).set({ clubId: B.id }).where(eq(players.id, striker));

    await db.insert(goalOfWeekResults).values({
      season: 1,
      week: 2,
      weekFrom: "2027-01-11",
      candidates: [
        {
          id: `${bigWin}-20`,
          fixtureId: bigWin,
          competition: "league",
          t: 600,
          minute: 20,
          clubId: A.id,
          opponentClubId: B.id,
          playerId: striker,
          playerName: "Golcü",
          assistName: null,
          difficulty: 77,
          votes: 3,
        },
      ],
      winnerId: `${bigWin}-20`,
      totalVotes: 3,
    });

    const now = new Date();
    const [auction] = await db
      .insert(auctions)
      .values({ season: 1, kind: "summer", startsAt: now, endsAt: now, status: "closed" })
      .returning({ id: auctions.id });
    const [lot] = await db
      .insert(auctionLots)
      .values({
        auctionId: auction!.id,
        playerId: A.first[5]!,
        basePrice: 1_000_000,
        salary: 100_000,
        contractSeasons: 2,
        endsAt: now,
        status: "sold",
        winnerClubId: A.id,
      })
      .returning({ id: auctionLots.id });
    await db.insert(bids).values([
      { lotId: lot!.id, clubId: B.id, amount: 1_500_000 },
      { lotId: lot!.id, clubId: A.id, amount: 2_000_000 },
    ]);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const museum = async (clubId: string): Promise<ClubMuseum> => {
    const res = await app.inject({
      method: "GET",
      url: `/api/clubs/${clubId}/museum`,
      headers: { cookie },
    });
    expect(res.statusCode).toBe(200);
    return ClubMuseumSchema.parse(res.json());
  };

  it("giriş ister; olmayan kulüp 404", async () => {
    const anon = await app.inject({ method: "GET", url: `/api/clubs/${A.id}/museum` });
    expect(anon.statusCode).toBe(401);
    for (const id of ["yok", "00000000-0000-4000-8000-000000000000"]) {
      const res = await app.inject({
        method: "GET",
        url: `/api/clubs/${id}/museum`,
        headers: { cookie },
      });
      expect(res.statusCode).toBe(404);
    }
  });

  it("kupa dolabı: şampiyonluk (kupa maçı sayılmaz), ödüller ve haftanın golü", async () => {
    const { trophies, rules } = await museum(A.id);
    expect(rules.legendCount).toBe(5);
    expect(trophies.map((t) => [t.kind, t.season, t.award, t.week])).toEqual([
      ["league", 1, null, null],
      ["award", 1, "kurdondor", null],
      ["award", 1, "puskas", null],
      ["award", 1, "flop", null],
      ["goalOfWeek", 1, null, 2],
    ]);
    expect(trophies[0]!.division).toBeUndefined();
    expect(trophies.find((t) => t.award === "puskas")).toMatchObject({
      playerId: A.first[9],
      goal: { fixtureId: bigWin, t: 600 },
    });
    expect(trophies[4]).toMatchObject({
      playerId: A.first[9],
      goal: { fixtureId: bigWin, t: 600 },
    });
    // B: kupa finali ve genç oyuncu; kazanmayan Kürdon'dor adayı yok.
    expect((await museum(B.id)).trophies.map((t) => [t.kind, t.award])).toEqual([
      ["cup", null],
      ["award", "youngPlayer"],
    ]);
  });

  it("Salı Turnuvası sayacı: yalnızca biten turnuvanın şampiyonu", async () => {
    expect((await museum(A.id)).tournamentTitles).toBe(0);
    // Turnuvanın başlama anı benzersizdir: her satır ayrı bir Salı.
    const row = (week: number) => ({
      season: 1,
      seed: "tohum",
      seedHash: "ozet",
      entryClosesAt: new Date(Date.UTC(2030, 0, 1 + 7 * week, 17)),
      startsAt: new Date(Date.UTC(2030, 0, 1 + 7 * week, 18)),
    });
    await db.insert(tournaments).values([
      { ...row(0), status: "finished", size: 4, championClubId: A.id, runnerUpClubId: B.id },
      { ...row(1), status: "finished", size: 4, championClubId: A.id, runnerUpClubId: B.id },
      { ...row(2), status: "drawn", size: 4 },
    ]);
    expect((await museum(A.id)).tournamentTitles).toBe(2);
    expect((await museum(B.id)).tournamentTitles).toBe(0);
    await db.delete(tournaments);
  });

  it("iki lig: her ligin birincisi şampiyon, ligi yazılı", async () => {
    expect((await museum(C.id)).trophies).toMatchObject([
      { kind: "league", season: 2, division: "super" },
    ]);
    expect((await museum(E.id)).trophies).toMatchObject([
      { kind: "league", season: 2, division: "first" },
    ]);
    expect((await museum(D.id)).trophies).toEqual([]);
    expect((await museum(F.id)).trophies).toEqual([]);
  });

  it("efsaneler: satılan oyuncu kalır; yedek oyuna girince maç sayar; kendi kalesine gol yok", async () => {
    const { legends } = await museum(A.id);
    const striker = legends.find((l) => l.playerId === A.first[9]);
    // Kupa maçları da sayılır (2 lig + 2 kupa). Ödülleri kartında; Yılın Çöpü sayılmaz.
    expect(striker).toMatchObject({
      matches: 4,
      goals: 3,
      seasons: 1,
      atClub: false,
      awards: ["kurdondor", "puskas"],
    });
    expect(legends.find((l) => l.playerId === A.first[5])?.awards ?? []).toEqual([]);
    expect(legends[0]!.goals).toBeGreaterThanOrEqual(legends[1]!.goals);
    const sub = legends.find((l) => l.playerId === A.paf);
    expect(sub).toMatchObject({ matches: 1, goals: 1, atClub: true });
    expect(legends.some((l) => l.playerId === B.first[3])).toBe(false);
    expect(legends.length).toBeGreaterThan(5);
    // Hiç oynamadan ödül alan da efsane.
    const young = (await museum(B.id)).legends.find((l) => l.playerId === B.paf);
    expect(young).toMatchObject({ matches: 0, goals: 0, awards: ["youngPlayer"], atClub: true });
  });

  it("rekorlar: en büyük galibiyet, sezonda en çok gol, en pahalı transfer", async () => {
    const { records } = await museum(A.id);
    expect(records.biggestWin).toMatchObject({
      fixtureId: bigWin,
      opponentClubId: B.id,
      goalsFor: 4,
      goalsAgainst: 0,
    });
    expect(records.mostGoalsInSeason).toMatchObject({ playerId: A.first[9], goals: 3 });
    expect(records.mostExpensiveTransfer).toMatchObject({
      playerId: A.first[5],
      season: 1,
      fee: 2_000_000,
    });
    const b = (await museum(B.id)).records;
    expect(b.biggestWin).toMatchObject({ goalsFor: 5, goalsAgainst: 0 });
    expect(b.mostExpensiveTransfer).toBeNull();
  });

  it("iptal edilen sezonun şampiyonu yok; hükmen maç rekor sayılmaz", async () => {
    await db.insert(seasons).values({
      season: 3,
      startsOn: "2029-01-01",
      drawSeed: "test3",
      endedAt: new Date(),
      cancelledAt: new Date(),
    });
    await playedMatch(D, F, 3, [1, 0], [], { season: 3, round: 7 });
    const forfeit = await playedMatch(D, F, 2, [9, 0], [], { season: 3, round: 8 });
    await db.update(fixtures).set({ forfeit: true }).where(eq(fixtures.id, forfeit));
    const d = await museum(D.id);
    expect(d.trophies).toEqual([]);
    expect(d.records.biggestWin).toMatchObject({ goalsFor: 1, goalsAgainst: 0 });
  });
});

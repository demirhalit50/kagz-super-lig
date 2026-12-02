import { ClubMuseumSchema, type ClubMuseum, type MatchLineups } from "@kagz/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { auctionLots, auctions, bids, matchEvents, matches, players, seasons } from "../db/schema";
import { goalOfWeekResults } from "../db/schema-social";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, login, seedTestLeague, testConfig, type TestClub } from "../test/league";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let B: TestClub;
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
): Promise<string> {
  const id = await addFixture(db, home.id, away.id, -daysAgo * DAY_MIN, "played");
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
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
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

    // Biten sezon: A şampiyon. Forvet sonra satılmış (A'da değil).
    await db
      .insert(seasons)
      .values({ season: 1, startsOn: "2027-01-01", drawSeed: "test", endedAt: new Date() });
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

  it("kupa dolabı: şampiyonluk ve haftanın golü, yeniden eskiye", async () => {
    const { trophies, rules } = await museum(A.id);
    expect(rules.legendCount).toBe(5);
    expect(trophies.map((t) => [t.kind, t.season, t.week])).toEqual([
      ["league", 1, null],
      ["goalOfWeek", 1, 2],
    ]);
    expect(trophies[1]).toMatchObject({
      playerId: A.first[9],
      goal: { fixtureId: bigWin, t: 600 },
    });
    expect((await museum(B.id)).trophies).toEqual([]);
  });

  it("efsaneler: satılan oyuncu kalır; yedek oyuna girince maç sayar; kendi kalesine gol yok", async () => {
    const { legends } = await museum(A.id);
    const striker = legends.find((l) => l.playerId === A.first[9]);
    expect(striker).toMatchObject({ matches: 2, goals: 3, seasons: 1, atClub: false });
    expect(legends[0]!.goals).toBeGreaterThanOrEqual(legends[1]!.goals);
    const sub = legends.find((l) => l.playerId === A.paf);
    expect(sub).toMatchObject({ matches: 1, goals: 1, atClub: true });
    expect(legends.some((l) => l.playerId === B.first[3])).toBe(false);
    expect(legends.length).toBeGreaterThan(5);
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
    expect(b.biggestWin).toBeNull();
    expect(b.mostExpensiveTransfer).toBeNull();
  });
});

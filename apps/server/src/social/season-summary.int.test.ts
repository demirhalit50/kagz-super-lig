import { SeasonSummariesSchema } from "@kagz/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  auctionLots,
  auctions,
  awardSeasons,
  bids,
  matchEvents,
  matches,
  seasonGoals,
  seasons,
  settings,
  users,
} from "../db/schema";
import { walletTransactions } from "../db/schema-social";
import { fixtureManagers } from "../league/managers";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, login, seedTestLeague, testConfig, type TestClub } from "../test/league";

const DAY_MIN = 24 * 60;
const UNKNOWN = "00000000-0000-4000-8000-000000000000";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let B: TestClub;
let userA: string;
let cookie = "";

const get = (userId: string) =>
  app.inject({
    method: "GET",
    url: `/api/managers/${userId}/season-summaries`,
    headers: { cookie },
  });

describe.runIf(HAS_TEST_DB)("sezon özeti kartı (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    app = await buildApp({ db, config: testConfig });
    cookie = await login(app, B.email);
    // İki maçlık test: puanlı sıralamalara 2 maç yeter.
    await db.insert(settings).values({ key: "seasonSummary.minRatedMatches", value: 2 });
    userA = (await db.select({ id: users.id }).from(users).where(eq(users.email, A.email)))[0]!.id;

    const star = A.first[9]!;
    const bought = A.first[10]!;
    for (const [i, score] of [
      [3, 0],
      [1, 1],
    ].entries()) {
      const id = await addFixture(db, A.id, B.id, -(10 - i) * DAY_MIN, "played", i + 1);
      await db.insert(matches).values({
        fixtureId: id,
        homeScore: score[0]!,
        awayScore: score[1]!,
        stats: {} as never,
        lineups: { home: [], away: [] },
        engineInput: {},
        positions: [],
        ratings: {
          home: [
            { playerId: star, rating: 8 },
            { playerId: bought, rating: 7 },
          ],
          away: [],
        },
        ...(await fixtureManagers(db, { homeClubId: A.id, awayClubId: B.id })),
      });
      await db.insert(matchEvents).values({
        fixtureId: id,
        seq: 1,
        t: 600,
        minute: 10,
        type: "goal",
        side: "home",
        playerId: star,
        snapshot: {} as never,
      });
    }
    await db.insert(seasons).values({
      season: 1,
      startsOn: "2020-01-01",
      drawSeed: "test",
      endedAt: new Date(Date.now() - 60_000),
    });
    const [auction] = await db
      .insert(auctions)
      .values({
        season: 1,
        kind: "summer",
        startsAt: new Date(Date.now() - 30 * 86_400_000),
        endsAt: new Date(Date.now() - 20 * 86_400_000),
        status: "closed",
      })
      .returning();
    const [lot] = await db
      .insert(auctionLots)
      .values({
        auctionId: auction!.id,
        playerId: bought,
        basePrice: 500_000,
        salary: 100_000,
        contractSeasons: 1,
        endsAt: new Date(Date.now() - 20 * 86_400_000),
        status: "sold",
        winnerClubId: A.id,
      })
      .returning();
    await db.insert(bids).values([
      { lotId: lot!.id, clubId: A.id, amount: 600_000 },
      { lotId: lot!.id, clubId: A.id, amount: 900_000 },
      { lotId: lot!.id, clubId: B.id, amount: 800_000 },
    ]);
    await db.insert(seasonGoals).values({
      season: 1,
      clubId: A.id,
      userId: userA,
      kind: "topThird",
      status: "achieved",
      reward: 300,
      pickedAt: new Date(),
      settledAt: new Date(),
    });
    // Sezon içinde (sezon bitişi bir dakika önce).
    const inSeason = new Date(Date.now() - 5 * 86_400_000);
    await db.insert(walletTransactions).values([
      { userId: userA, kind: "stake", amount: -100, dedupeKey: "ss-1", at: inSeason },
      { userId: userA, kind: "payout", amount: 250, dedupeKey: "ss-2", at: inSeason },
    ]);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("tören açıklanmadan kart yok", async () => {
    await db.insert(awardSeasons).values({
      season: 1,
      opensAt: new Date(Date.now() - 86_400_000),
      closesAt: new Date(Date.now() + 86_400_000),
    });
    const res = await get(userA);
    expect(res.statusCode).toBe(200);
    expect(SeasonSummariesSchema.parse(res.json()).cards).toEqual([]);
  });

  it("tören açıklanınca sezonun kartı", async () => {
    await db
      .update(awardSeasons)
      .set({ revealedAt: new Date(Date.now() - 1000) })
      .where(eq(awardSeasons.season, 1));
    const res = await get(userA);
    expect(res.statusCode).toBe(200);
    const { manager, cards } = SeasonSummariesSchema.parse(res.json());
    expect(manager).toMatchObject({ userId: userA, clubId: A.id });
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({
      season: 1,
      clubId: A.id,
      position: 1,
      league: { played: 2, wins: 1, draws: 1, losses: 0, goalsFor: 4, goalsAgainst: 1 },
      topScorer: { playerId: A.first[9], goals: 2 },
      topRated: { playerId: A.first[9], averageRating: 8, matches: 2 },
      bestBuy: { playerId: A.first[10], fee: 900_000, averageRating: 7 },
      worstBuy: null,
      biggestWin: { opponentClubId: B.id, goalsFor: 3, goalsAgainst: 0 },
      seasonGoal: { kind: "topThird", status: "achieved", reward: 300 },
      bettingNet: 150,
    });
  });

  it("menajer değilse 404", async () => {
    expect((await get(UNKNOWN)).statusCode).toBe(404);
  });
});

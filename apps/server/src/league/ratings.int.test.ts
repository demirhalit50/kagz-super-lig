import {
  ClubDetailSchema,
  PlayerProfileSchema,
  type MatchRatings,
  type SeasonRating,
} from "@kagz/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { fixtures, matches } from "../db/schema";
import { runMatchday } from "../jobs/matchday";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { seasonRatings } from "./ratings";

describe.runIf(HAS_TEST_DB)("sezon puan ortalaması (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let cookie: string;

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    app = await buildApp({ db, config: testConfig });
    cookie = await login(app, A.email);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const ratingsOf = async (fixtureId: string): Promise<MatchRatings> =>
    (await db.select().from(matches).where(eq(matches.fixtureId, fixtureId)))[0]!.ratings!;

  /** Beklenen ortalama: maçlardaki puanların ortalaması, bir ondalık. */
  const expected = (all: MatchRatings[], playerId: string): SeasonRating | undefined => {
    const values = all
      .flatMap((r) => [...r.home, ...r.away])
      .filter((r) => r.playerId === playerId)
      .map((r) => r.rating);
    if (values.length === 0) return undefined;
    const avg = values.reduce((s, v) => s + v, 0) / values.length;
    return { average: Math.round(avg * 10) / 10, matches: values.length };
  };

  it("kadro ve profil oynanmış maçların ortalamasını gösterir; yayındaki maç sayılmaz", async () => {
    const first = await addFixture(db, A.id, B.id, -5, "scheduled", 1);
    const second = await addFixture(db, B.id, A.id, -5, "scheduled", 2);
    expect((await runMatchday(db)).failed).toEqual([]);
    const played = await ratingsOf(first);
    const live = await ratingsOf(second);
    // İkinci maç yayında: sonucu (ve puanları) henüz açıklanmadı.
    await db.update(fixtures).set({ status: "live" }).where(eq(fixtures.id, second));

    const res = await app.inject({
      method: "GET",
      url: `/api/clubs/${A.id}`,
      headers: { cookie },
    });
    expect(res.statusCode).toBe(200);
    const club = ClubDetailSchema.parse(res.json());
    const rated = club.players.filter((p) => p.seasonRating);
    expect(rated.length).toBeGreaterThanOrEqual(11);
    for (const p of club.players) expect(p.seasonRating).toEqual(expected([played], p.id));

    const starter = played.home[0]!.playerId;
    const profile = await app.inject({
      method: "GET",
      url: `/api/players/${starter}`,
      headers: { cookie },
    });
    expect(profile.statusCode).toBe(200);
    expect(PlayerProfileSchema.parse(profile.json()).player.seasonRating).toEqual(
      expected([played], starter),
    );

    // Yayın bitince ikinci maç da sayılır.
    await db.update(fixtures).set({ status: "played" }).where(eq(fixtures.id, second));
    const both = await seasonRatings(db, 1, [starter]);
    expect(both.get(starter)).toEqual(expected([played, live], starter));
  });

  it("puanı olmayan oyuncu ve boş liste", async () => {
    expect((await seasonRatings(db, 1, [])).size).toBe(0);
    expect((await seasonRatings(db, 2, [A.first[0]!])).size).toBe(0);
  });
});

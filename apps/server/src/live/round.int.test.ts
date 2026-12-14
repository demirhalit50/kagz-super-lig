import { LiveRoundSchema, POINTS_DRAW, POINTS_WIN, type LiveRound } from "@kagz/shared";
import { asc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { fixtures, matchEvents, matches } from "../db/schema";
import { finishLiveFixture, runMatchday } from "../jobs/matchday";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, login, seedTestLeague, testConfig, type TestClub } from "../test/league";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let clubsList: TestClub[];
let cookieA: string;
let cookieE: string;
/** A–B, C–D, E–F: aynı anda, 30 dakika sonra. */
let ab: string;
let cd: string;
let ef: string;
let kickoff: number;
let clock = Date.now();

const MINUTE = 60_000;
const at = (msAfterKickoff: number) => {
  clock = kickoff + msAfterKickoff;
  return new Date(clock);
};

describe.runIf(HAS_TEST_DB)(
  "canlı maçta diğer maçlar ve canlı puan durumu (gerçek veritabanı)",
  () => {
    beforeAll(async () => {
      ({ db, close } = await createTestDb());
      clubsList = await seedTestLeague(db, 6);
      const [A, B, C, D, E, F] = clubsList as [
        TestClub,
        TestClub,
        TestClub,
        TestClub,
        TestClub,
        TestClub,
      ];
      app = await buildApp({
        db,
        config: testConfig,
        now: () => new Date(clock),
        liveTickMs: 0,
        liveWatchPresence: false,
      });
      cookieA = await login(app, A.email);
      cookieE = await login(app, E.email);
      ab = await addFixture(db, A.id, B.id, 30);
      cd = await addFixture(db, C.id, D.id, 30);
      ef = await addFixture(db, E.id, F.id, 30);
      // Üçü aynı saatte başlasın (yardımcı her çağrıda `Date.now()`'a göre yazar).
      const [first] = await db.select().from(fixtures).where(eq(fixtures.id, ab));
      kickoff = first!.scheduledAt.getTime();
      await db
        .update(fixtures)
        .set({ scheduledAt: first!.scheduledAt })
        .where(eq(fixtures.round, 1));
    });

    afterAll(async () => {
      await app?.close();
      await close?.();
    });

    const round = (id: string, cookie?: string) =>
      app.inject({
        method: "GET",
        url: `/api/matches/${id}/live/round`,
        headers: cookie ? { cookie } : {},
      });
    const goalsOf = async (id: string) =>
      (
        await db
          .select({ t: matchEvents.t, side: matchEvents.side, type: matchEvents.type })
          .from(matchEvents)
          .where(eq(matchEvents.fixtureId, id))
          .orderBy(asc(matchEvents.seq))
      ).filter((e) => e.type === "goal");
    /** Odanın (izleyicinin gördüğü) skoru: uç aynı ortak saati kullanmalı. */
    const roomScore = async (id: string) => {
      const room = await app.liveRooms.open(id);
      if (typeof room === "string") throw new Error(room);
      return app.liveRooms.state(room, "spectator").score;
    };

    it("canlı olmayan maçta 409, girişsiz 401", async () => {
      expect((await round(ab, cookieA)).statusCode).toBe(409);
      expect((await round(ab)).statusCode).toBe(401);
    });

    it("başlamadan: üç maç 0-0 bekliyor, tablo boş", async () => {
      expect(
        (await runMatchday(db, { now: at(-30 * MINUTE), broadcast: true })).locked,
      ).toHaveLength(3);
      expect((await runMatchday(db, { now: at(-MINUTE), broadcast: true })).started).toHaveLength(
        3,
      );
      const res = await round(ab, cookieA);
      expect(res.statusCode).toBe(200);
      const body = LiveRoundSchema.parse(res.json());
      expect(body.competition).toBe("league");
      expect(body.matches.map((m) => m.fixtureId)).toEqual([ab, ...[cd, ef]]);
      for (const m of body.matches) {
        expect(m).toMatchObject({ phase: "waiting", score: { home: 0, away: 0 } });
        expect(m.clock).toBeUndefined();
      }
      expect(body.standings?.rows).toHaveLength(6);
      for (const r of body.standings!.rows) {
        expect(r).toMatchObject({ played: 0, points: 0, live: false });
        expect(r.previousPosition).toBe(r.position);
      }
    });

    it("maç sürerken: her maçın skoru kendi ortak saatiyle; tablo canlı skorlarla", async () => {
      // Seyirci de görür (E, A–B'nin menajeri değil). 1x'te gerçek 12 dakika ≈ 36. dakika.
      at(12 * MINUTE);
      const body = (await round(ab, cookieE)).json<LiveRound>();
      expect(body.matches).toHaveLength(3);
      for (const m of body.matches) {
        expect(m.phase).toBe("live");
        expect(m.clock?.minute).toBeGreaterThanOrEqual(30);
        expect(m.clock?.minute).toBeLessThanOrEqual(40);
        expect(m.score).toEqual(await roomScore(m.fixtureId));
        // Saatin ilerisindeki goller sayılmaz.
        const all = await goalsOf(m.fixtureId);
        expect(m.score.home + m.score.away).toBeLessThanOrEqual(all.length);
      }
      const rows = body.standings!.rows;
      for (const m of body.matches) {
        const home = rows.find((r) => r.clubId === m.homeClubId)!;
        const away = rows.find((r) => r.clubId === m.awayClubId)!;
        const { home: h, away: a } = m.score;
        expect(home).toMatchObject({ played: 1, goalsFor: h, goalsAgainst: a, live: true });
        expect(away).toMatchObject({ played: 1, goalsFor: a, goalsAgainst: h, live: true });
        expect(home.points).toBe(h > a ? POINTS_WIN : h === a ? POINTS_DRAW : 0);
        expect(away.points).toBe(a > h ? POINTS_WIN : h === a ? POINTS_DRAW : 0);
      }
      expect(rows.map((r) => r.position)).toEqual([1, 2, 3, 4, 5, 6]);
    });

    it("aynı anda başlayıp biten maç son skoruyla kalır, tabloda oynanmış sayılır", async () => {
      // E–F hızlı yayında (60x) 90 saniyede biter.
      await db
        .update(matches)
        .set({ liveSpeedChanges: [{ realMs: 0, speed: 60 }] })
        .where(eq(matches.fixtureId, ef));
      const [final] = await db.select().from(matches).where(eq(matches.fixtureId, ef));
      const finalScore = { home: final!.homeScore, away: final!.awayScore };

      // Saat sona vardı, sonuç henüz kesinleşmedi: son skor, `finished`.
      at(13 * MINUTE);
      let body = (await round(ab, cookieA)).json<LiveRound>();
      expect(body.matches.find((m) => m.fixtureId === ef)).toMatchObject({
        phase: "finished",
        score: finalScore,
      });
      const [E, F] = [clubsList[4]!, clubsList[5]!];
      expect(body.standings!.rows.find((r) => r.clubId === E.id)).toMatchObject({
        played: 1,
        goalsFor: finalScore.home,
        live: false,
      });

      // Kesinleşti (`played`): hâlâ listede ve tabloda.
      expect(await finishLiveFixture(db, ef, at(13 * MINUTE))).not.toBe("not_due");
      body = (await round(ab, cookieA)).json<LiveRound>();
      expect(body.matches.find((m) => m.fixtureId === ef)).toMatchObject({
        phase: "finished",
        score: finalScore,
      });
      expect(body.standings!.rows.find((r) => r.clubId === F.id)).toMatchObject({
        played: 1,
        goalsFor: finalScore.away,
        live: false,
      });
      // Önceki sıra: bu maçlar oynanmadan (herkes sıfır): kura sırası.
      const before = body.standings!.rows.map((r) => r.previousPosition).sort();
      expect(before).toEqual([1, 2, 3, 4, 5, 6]);
    });
  },
);

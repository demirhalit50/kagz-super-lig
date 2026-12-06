import {
  ClubFriendliesSchema,
  FriendlySchema,
  PublicFriendliesSchema,
  type Friendly,
} from "@kagz/shared";
import { eq, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { budgetTransactions, fixtures, matches, players, settings } from "../db/schema";
import { runMatchday } from "../jobs/matchday";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, login, seedTestLeague, testConfig, type TestClub } from "../test/league";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

describe.runIf(HAS_TEST_DB)("dostluk maçı (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let C: TestClub;
  let cookieA: string;
  let cookieB: string;
  let cookieC: string;
  const clock = Date.now();
  let leagueAt: number;

  const call = (method: "GET" | "POST", url: string, cookie: string, payload?: unknown) =>
    app.inject({
      method,
      url: `/api${url}`,
      headers: { cookie },
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });
  const errorOf = (res: { json: () => unknown }) =>
    (res.json() as { error: { code: string } }).error;
  const at = (ms: number) => new Date(clock + ms).toISOString();
  const propose = (cookie: string, clubId: string, opponentClubId: string, scheduledAt: string) =>
    call("POST", `/clubs/${clubId}/friendlies`, cookie, { opponentClubId, scheduledAt });
  const act = (cookie: string, clubId: string, id: string, action: string) =>
    call("POST", `/clubs/${clubId}/friendlies/${id}/${action}`, cookie);
  const ok = (res: { statusCode: number; json: () => unknown }): Friendly => {
    expect(res.statusCode).toBe(200);
    return FriendlySchema.parse(res.json());
  };

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
    // Resmi maç: 2 gün sonra A – B (sezon 1).
    await addFixture(db, A.id, B.id, (2 * DAY) / MIN);
    const [f] = await db.select({ at: fixtures.scheduledAt }).from(fixtures);
    leagueAt = f!.at.getTime();
    app = await buildApp({ db, config: testConfig, now: () => new Date(clock) });
    cookieA = await login(app, A.email);
    cookieB = await login(app, B.email);
    cookieC = await login(app, C.email);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("kurallar: kendisi, yakın, uzak ve resmi maça yakın saat reddedilir", async () => {
    let res = await propose(cookieA, A.id, A.id, at(DAY));
    expect(res.statusCode).toBe(409);
    expect(errorOf(res).code).toBe("invalid_opponent");
    res = await propose(cookieA, A.id, B.id, at(5 * MIN));
    expect(errorOf(res).code).toBe("too_soon");
    res = await propose(cookieA, A.id, B.id, at(8 * DAY));
    expect(errorOf(res).code).toBe("too_late");
    res = await propose(cookieA, A.id, B.id, new Date(leagueAt + HOUR).toISOString());
    expect(errorOf(res).code).toBe("clash");
    // Başka kulüp adına teklif olmaz.
    res = await propose(cookieA, B.id, C.id, at(DAY));
    expect(res.statusCode).toBe(403);
  });

  it("teklif, geri çekme ve ret", async () => {
    const t1 = ok(await propose(cookieA, A.id, C.id, at(DAY)));
    expect(t1).toMatchObject({ status: "pending", proposerClubId: A.id, receiverClubId: C.id });
    expect(t1.fixture).toBeNull();
    // Teklifi yalnızca karşı taraf reddeder; gönderen geri çeker.
    expect((await act(cookieA, A.id, t1.id, "reject")).statusCode).toBe(403);
    expect(ok(await act(cookieA, A.id, t1.id, "withdraw")).status).toBe("withdrawn");
    expect(errorOf(await act(cookieC, C.id, t1.id, "accept")).code).toBe("not_pending");

    const t2 = ok(await propose(cookieA, A.id, C.id, at(DAY)));
    expect(ok(await act(cookieC, C.id, t2.id, "reject")).status).toBe("rejected");

    const list = ClubFriendliesSchema.parse(
      (await call("GET", `/clubs/${C.id}/friendlies`, cookieC)).json(),
    );
    expect(list.friendlies.map((f) => f.status)).toEqual(["rejected", "withdrawn"]);
    expect(list.rules).toMatchObject({ minLeadMinutes: 10, maxLeadDays: 7, maxOpen: 3 });
    // Başka kulübün listesi görünmez.
    expect((await call("GET", `/clubs/${C.id}/friendlies`, cookieA)).statusCode).toBe(403);
  });

  it("açık teklif sınırı", async () => {
    await db.insert(settings).values({ key: "friendly.maxOpen", value: 1 });
    const t = ok(await propose(cookieB, B.id, C.id, at(3 * DAY)));
    expect(errorOf(await propose(cookieB, B.id, A.id, at(4 * DAY))).code).toBe("too_many_open");
    ok(await act(cookieB, B.id, t.id, "withdraw"));
    await db.delete(settings).where(eq(settings.key, "friendly.maxOpen"));
  });

  it("kabul edilen maç oynanır ama oyunculara, paraya ve takvime hiçbir etkisi olmaz", async () => {
    const kickoff = clock + 6 * HOUR;
    const t = ok(await propose(cookieA, A.id, B.id, new Date(kickoff).toISOString()));
    // Teklifi yalnızca karşı taraf kabul eder.
    expect((await act(cookieA, A.id, t.id, "accept")).statusCode).toBe(403);
    const accepted = ok(await act(cookieB, B.id, t.id, "accept"));
    expect(accepted.status).toBe("accepted");
    expect(accepted.fixture).toMatchObject({ status: "scheduled", score: null });
    const [fx] = await db.select().from(fixtures).where(eq(fixtures.id, accepted.fixture!.id));
    expect(fx).toMatchObject({ competition: "friendly", season: 1, homeClubId: A.id });

    // Aynı saate başka dostluk maçı konmaz.
    expect(
      errorOf(await propose(cookieC, C.id, A.id, new Date(kickoff + HOUR).toISOString())).code,
    ).toBe("clash");

    // Herkese açık listede (C de görür).
    const pub = PublicFriendliesSchema.parse((await call("GET", "/friendlies", cookieC)).json());
    expect(pub.map((f) => f.id)).toContain(t.id);

    const clubIds = [A.id, B.id];
    const snapshot = async () =>
      db
        .select({
          id: players.id,
          condition: players.condition,
          conditionAt: players.conditionAt,
          injuredUntil: players.injuredUntil,
          injuredMatches: players.injuredMatches,
          suspendedMatches: players.suspendedMatches,
          yellowCards: players.yellowCards,
        })
        .from(players)
        .where(inArray(players.clubId, clubIds))
        .orderBy(players.id);
    const money = async () =>
      (
        await db
          .select({ id: budgetTransactions.id })
          .from(budgetTransactions)
          .where(inArray(budgetTransactions.clubId, clubIds))
      ).length;
    const before = await snapshot();
    const moneyBefore = await money();

    const summary = await runMatchday(db, { now: new Date(kickoff + MIN) });
    expect(summary.failed).toEqual([]);
    expect(summary.played.map((p) => p.fixtureId)).toEqual([fx!.id]);
    const [match] = await db.select().from(matches).where(eq(matches.fixtureId, fx!.id));
    expect(match).toBeDefined();
    // Sakatlık olmaz.
    expect(match!.stats).toBeDefined();
    expect(await snapshot()).toEqual(before);
    expect(await money()).toBe(moneyBefore);

    const mine = ClubFriendliesSchema.parse(
      (await call("GET", `/clubs/${A.id}/friendlies`, cookieA)).json(),
    );
    const played = mine.friendlies.find((f) => f.id === t.id)!;
    expect(played.fixture).toMatchObject({
      status: "played",
      score: { home: match!.homeScore, away: match!.awayScore },
    });
    // Resmi maç olduğu gibi duruyor.
    const [league] = await db
      .select({ status: fixtures.status })
      .from(fixtures)
      .where(eq(fixtures.competition, "league"));
    expect(league!.status).toBe("scheduled");
  });
});

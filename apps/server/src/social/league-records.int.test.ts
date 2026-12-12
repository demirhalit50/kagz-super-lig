import { LeagueRecordsSchema } from "@kagz/shared";
import { like } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { matches, news } from "../db/schema";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { runLeagueRecords } from "./league-records";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let B: TestClub;
let cookie = "";
const DAY_MIN = 24 * 60;

const play = async (round: number, home: string, away: string, hs: number, as: number) => {
  const id = await addFixture(db, home, away, -(20 - round) * DAY_MIN, "played", round);
  await db.insert(matches).values({
    fixtureId: id,
    homeScore: hs,
    awayScore: as,
    stats: {} as never,
    lineups: { home: [], away: [] } as never,
    engineInput: {},
    positions: [],
    playedAt: new Date(Date.now() - (20 - round) * DAY_MIN * 60_000),
  });
  return id;
};

describe.runIf(HAS_TEST_DB)("lig rekorları (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    app = await buildApp({ db, config: testConfig });
    cookie = await login(app, A.email);
    await play(1, A.id, B.id, 2, 0);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const recordNews = () => db.select().from(news).where(like(news.title, "Rekor:%"));

  it("ilk hesap sessiz; yeni maç yoksa yeniden hesaplanmaz", async () => {
    expect(await runLeagueRecords(db, new Date())).toEqual([]);
    expect(await recordNews()).toEqual([]);
    expect(await runLeagueRecords(db, new Date())).toEqual([]);
  });

  it("kırılan rekor haber olur; eşitlemek kırmak değildir", async () => {
    await play(2, B.id, A.id, 0, 2);
    // 2 farkla eşitledi, gol sayısı da aynı: rekor kırılmadı; galibiyet serisi 2 oldu.
    expect(await runLeagueRecords(db, new Date())).toEqual([
      "longestWinStreak",
      "longestUnbeatenStreak",
      "longestWinlessStreak",
    ]);
    const fixture = await play(3, A.id, B.id, 5, 0);
    const broken = await runLeagueRecords(db, new Date());
    expect(broken).toContain("biggestWin");
    expect(broken).toContain("mostGoalsMatch");
    const items = await recordNews();
    const win = items.find((n) => n.title === "Rekor: En farklı galibiyet")!;
    expect(win).toMatchObject({ kind: "headline", fixtureId: fixture, clubIds: [A.id] });
    expect(win.body).toContain("5 gol fark");
  });

  it("uç: rekorlar sırayla", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/league/records",
      headers: { cookie },
    });
    expect(res.statusCode).toBe(200);
    const { records } = LeagueRecordsSchema.parse(res.json());
    expect(records.find((r) => r.key === "biggestWin")).toMatchObject({ value: 5, clubId: A.id });
    expect(records.find((r) => r.key === "longestWinStreak")).toMatchObject({
      value: 3,
      clubId: A.id,
      managerName: null,
    });
  });
});

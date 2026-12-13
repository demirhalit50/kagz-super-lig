import { SeasonRescheduleSchema } from "@kagz/shared";
import { and, asc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { auctions, auditLog, cupRounds, fixtures, settings } from "../db/schema";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { startSeason } from "./service";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let clubsOf: TestClub[];
let adminCookie: string;
let ownerCookie: string;

const REASON = "Haftada üç maç gününe bu sezon da geçiyoruz";
const DAY_MS = 86_400_000;
const inDays = (d: number) => new Date(Date.now() + d * DAY_MS).toISOString().slice(0, 10);
const weekday = (d: Date) =>
  new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "Europe/Istanbul" }).format(d);

describe.runIf(HAS_TEST_DB)("kalan maçları bugünkü takvime taşı (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    clubsOf = await seedTestLeague(db, 4);
    // Sezon eski takvimle (haftada bir, Cuma) kurulur; sonra takvim haftada üçe çıkar.
    await db.insert(settings).values([
      { key: "league.teams", value: 4 },
      { key: "league.matchdayCron", value: "0 22 * * 5" },
    ]);
    app = await buildApp({ db, config: testConfig });
    adminCookie = await login(app, await addAdmin(db));
    ownerCookie = await login(app, clubsOf[0]!.email);
    await startSeason(db, { startsOn: inDays(2), actor: null });
    await db
      .update(settings)
      .set({ value: "0 22 * * 1,3,5" })
      .where(eq(settings.key, "league.matchdayCron"));
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const call = (method: "GET" | "POST", payload?: unknown, cookie = adminCookie) =>
    app.inject({
      method,
      url: "/api/admin/seasons/current/reschedule",
      headers: { cookie },
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });
  const leagueFixtures = () =>
    db
      .select()
      .from(fixtures)
      .where(and(eq(fixtures.season, 1), eq(fixtures.competition, "league")))
      .orderBy(asc(fixtures.round), asc(fixtures.id));
  const roundDays = async () => {
    const byRound = new Map<number, number>();
    for (const f of await leagueFixtures()) byRound.set(f.round, f.scheduledAt.getTime());
    return [...byRound.entries()].sort(([a], [b]) => a - b).map(([, t]) => new Date(t));
  };

  it("yalnızca admin", async () => {
    expect((await call("GET", undefined, ownerCookie)).statusCode).toBe(403);
    expect((await call("POST", { season: 1, reason: REASON }, ownerCookie)).statusCode).toBe(403);
  });

  it("oynanmış hafta kalır, kalanlar Pzt / Çar / Cum'a kayar; devre arası, kupa ve kış dönemi", async () => {
    const before = await roundDays();
    expect(before).toHaveLength(6);
    // 1. hafta oynanmış sayılır: yerinde kalır.
    await db
      .update(fixtures)
      .set({ status: "played" })
      .where(
        and(eq(fixtures.season, 1), eq(fixtures.round, 1), eq(fixtures.competition, "league")),
      );
    const ids = (await leagueFixtures()).map((f) => `${f.id}:${f.round}`);

    const preview = SeasonRescheduleSchema.parse((await call("GET")).json());
    expect(preview).toMatchObject({ season: 1, keptMatchdays: 1, movedMatchdays: 5, moved: 10 });
    expect(Date.parse(preview.endsAt)).toBeLessThan(Date.parse(preview.previousEndsAt));

    const res = await call("POST", { season: 1, reason: REASON });
    expect(res.statusCode).toBe(200);
    expect(SeasonRescheduleSchema.parse(res.json())).toEqual(preview);

    const after = await roundDays();
    expect(after[0]).toEqual(before[0]);
    for (const d of after.slice(1)) expect(["Mon", "Wed", "Fri"]).toContain(weekday(d));
    for (let i = 1; i < after.length; i++) {
      expect(after[i]!.getTime()).toBeGreaterThan(after[i - 1]!.getTime());
    }
    // Devre arası: 3. ve 4. hafta arası en az 4 gün.
    expect(after[3]!.getTime() - after[2]!.getTime()).toBeGreaterThanOrEqual(
      4 * DAY_MS - 2 * 3_600_000,
    );
    // Aynı maçlar, aynı hafta numaraları.
    expect((await leagueFixtures()).map((f) => `${f.id}:${f.round}`)).toEqual(ids);

    for (const round of await db.select().from(cupRounds).where(eq(cupRounds.season, 1))) {
      const day = after[round.afterLeagueRound - 1]!;
      expect(round.scheduledAt.getTime()).toBeGreaterThan(day.getTime());
      expect(weekday(round.scheduledAt)).toBe("Thu");
    }
    const [winter] = await db
      .select()
      .from(auctions)
      .where(and(eq(auctions.season, 1), eq(auctions.kind, "winter")));
    if (winter) expect(winter.startsAt.getTime()).toBeGreaterThan(after[2]!.getTime());

    const [audit] = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "season.reschedule"));
    expect(audit?.after).toMatchObject({ movedMatchdays: 5, reason: REASON });
  });

  it("ikinci kez: zaten bugünkü takvimde", async () => {
    const res = await call("POST", { season: 1, reason: REASON });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("nothing_to_move");
  });
});

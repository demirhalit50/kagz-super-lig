import {
  LiveBetSchema,
  LiveBoardSchema,
  LiveMessageSchema,
  LiveStateSchema,
  LiveTacticStatusSchema,
  MatchdaySpeedSchema,
  MatchdaySpeedsSchema,
  expectedRegulationEnd,
  liveFirstHalfEnd,
  liveOrderMinute,
  liveRevealedSeconds,
  type LiveMessage,
  type LiveState,
  type MatchEvent,
  type SpeedChange,
} from "@kagz/shared";
import { and, asc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { auditLog, clubs, fixtures, matchEvents, matches, settings } from "../db/schema";
import { liveBets } from "../db/schema-social";
import { runMatchday } from "../jobs/matchday";
import { dayIn } from "../league/season-redraw";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import {
  addAdmin,
  addFixture,
  login,
  seedTestLeague,
  testConfig,
  type TestClub,
} from "../test/league";
import type { LiveSink } from "./rooms";
import { withSpeed } from "./matchday-speed";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let B: TestClub;
let C: TestClub;
let D: TestClub;
let adminCookie: string;
let cookieA: string;
let cookieC: string;
/** Bugünkü maçlarda oynamayan izleyici (canlı iddia). */
let cookieE: string;
/** Aynı gün: A–B (iki menajer) ve C–D (D bot). Üç gün sonra: E–F. */
let match: string;
let botMatch: string;
let laterMatch: string;
let kickoff: number;
let today: string;
let laterDay: string;
let clock = Date.now();

const MINUTE = 60_000;
const at = (msAfterKickoff: number) => {
  clock = kickoff + msAfterKickoff;
  return new Date(clock);
};

function collector() {
  const messages: LiveMessage[] = [];
  const sink: LiveSink = {
    send: (chunk) => {
      for (const line of chunk.split("\n")) {
        if (line.startsWith("data: ")) {
          messages.push(LiveMessageSchema.parse(JSON.parse(line.slice(6))));
        }
      }
    },
    close: () => undefined,
  };
  const states = () =>
    messages.flatMap((m) => (m.type === "state" ? [m.state] : [])) as LiveState[];
  const events = () => messages.flatMap((m) => (m.type === "events" ? m.events : []));
  return { sink, states, events };
}

describe("hız değişikliklerine yeni hız", () => {
  it("aynı hız değişmez; aynı andaki ya da sonraki değişiklik yenisiyle değişir", () => {
    const changes = [{ realMs: 0, speed: 5 as const }];
    expect(withSpeed(changes, 1000, 5)).toBe(changes);
    expect(withSpeed([], 0, 1)).toEqual([]);
    expect(withSpeed([], 0, 15)).toEqual([{ realMs: 0, speed: 15 }]);
    // Başlamadan önce seçilen hız değişir.
    expect(withSpeed(changes, 0, 60)).toEqual([{ realMs: 0, speed: 60 }]);
    expect(withSpeed(changes, 0, 1)).toEqual([]);
    expect(withSpeed(changes, 60_000, 1)).toEqual([...changes, { realMs: 60_000, speed: 1 }]);
  });
});

describe.runIf(HAS_TEST_DB)("adminin maç günü hızı (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    const all = await seedTestLeague(db, 6);
    [A, B, C, D] = all as [TestClub, TestClub, TestClub, TestClub];
    await db.update(clubs).set({ isBot: true, ownerUserId: null }).where(eq(clubs.id, D.id));
    app = await buildApp({
      db,
      config: testConfig,
      now: () => new Date(clock),
      liveTickMs: 0,
      // Bu testler izleme durumunu denemez (`tactic.int.test.ts` dener): maç yeniden simüle edilmesin.
      liveWatchPresence: false,
    });
    adminCookie = await login(app, await addAdmin(db));
    cookieA = await login(app, A.email);
    cookieC = await login(app, C.email);
    cookieE = await login(app, all[4]!.email);
    match = await addFixture(db, A.id, B.id, 30);
    botMatch = await addFixture(db, C.id, D.id, 30);
    laterMatch = await addFixture(db, all[4]!.id, all[5]!.id, 3 * 24 * 60);
    const row = async (id: string) =>
      (await db.select().from(fixtures).where(eq(fixtures.id, id)))[0]!;
    kickoff = (await row(match)).scheduledAt.getTime();
    clock = kickoff - 40 * MINUTE;
    today = dayIn("Europe/Istanbul", (await row(match)).scheduledAt);
    laterDay = dayIn("Europe/Istanbul", (await row(laterMatch)).scheduledAt);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const call = (method: "GET" | "PUT" | "POST", url: string, payload?: unknown, cookie?: string) =>
    app.inject({
      method,
      url: `/api${url}`,
      headers: cookie ? { cookie } : {},
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });
  const setSpeed = (day: string, speed: unknown, cookie = adminCookie) =>
    call("PUT", `/admin/matchday-speeds/${day}`, { speed }, cookie);
  const managerSpeed = (id: string, action: string, cookie: string) =>
    call("POST", `/matches/${id}/live/speed`, { action }, cookie);
  const audits = () =>
    db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "matchday.speed"))
      .orderBy(asc(auditLog.id));
  const room = async (id: string) => {
    const opened = await app.liveRooms.open(id);
    if (typeof opened === "string") throw new Error(`Oda açılamadı: ${opened}`);
    return opened;
  };
  /** Bültendeki ilk seçenekle küçük bir canlı bahis; fiyat anı (`afterSeconds`) ile döner. */
  const liveBet = async (fixtureId: string) => {
    const board = LiveBoardSchema.parse(
      (await call("GET", "/betting/live", undefined, cookieE)).json(),
    );
    const odds = board.fixtures.find((f) => f.fixtureId === fixtureId)!;
    const market = odds.markets[0]!;
    const option = market.options[0]!;
    const res = await call(
      "POST",
      "/betting/live/bets",
      { fixtureId, market: market.market, pick: option.pick, stake: 10, odds: option.odds },
      cookieE,
    );
    expect(res.statusCode).toBe(200);
    const placed = LiveBetSchema.parse(res.json());
    const [row] = await db.select().from(liveBets).where(eq(liveBets.id, placed.id));
    return { minute: placed.minute, afterSeconds: row!.afterSeconds };
  };
  const storedChanges = async (id: string) =>
    (await db.select().from(matches).where(eq(matches.fixtureId, id)))[0]!.liveSpeedChanges;

  it("liste: yalnızca admin; bitmemiş günler, hızları ve seçenekler", async () => {
    expect((await call("GET", "/admin/matchday-speeds")).statusCode).toBe(401);
    expect((await call("GET", "/admin/matchday-speeds", undefined, cookieA)).statusCode).toBe(403);
    const res = await call("GET", "/admin/matchday-speeds", undefined, adminCookie);
    expect(res.statusCode).toBe(200);
    const list = MatchdaySpeedsSchema.parse(res.json());
    expect(list.speeds).toEqual([1, 2, 3, 5, 15, 30, 60]);
    expect(list.days).toEqual([
      {
        day: today,
        speed: 1,
        firstKickoff: new Date(kickoff).toISOString(),
        fixtures: 2,
        live: 0,
        played: 0,
      },
      expect.objectContaining({ day: laterDay, speed: 1, fixtures: 1 }),
    ]);
  });

  it("seçim: geçersiz hız, listede olmayan hız ve maçsız gün reddedilir", async () => {
    expect((await setSpeed(today, 5, cookieA)).statusCode).toBe(403);
    expect((await setSpeed(today, 4)).statusCode).toBe(400);
    expect(
      (await call("PUT", "/admin/matchday-speeds/bugun", { speed: 5 }, adminCookie)).statusCode,
    ).toBe(400);
    await db.insert(settings).values({ key: "live.adminSpeeds", value: [1, 2, 3] });
    const notAllowed = await setSpeed(today, 60);
    expect(notAllowed.statusCode).toBe(400);
    expect(notAllowed.json().error.code).toBe("invalid_speed");
    const list = MatchdaySpeedsSchema.parse(
      (await call("GET", "/admin/matchday-speeds", undefined, adminCookie)).json(),
    );
    expect(list.speeds).toEqual([1, 2, 3]);
    await db.delete(settings).where(eq(settings.key, "live.adminSpeeds"));
    expect((await setSpeed("2020-01-01", 5)).statusCode).toBe(404);
    expect(await audits()).toEqual([]);
  });

  it("maç başlamadan 5x: kaydedilir, işlem kaydına düşer; maçlar yayına 5x girer, menajer hızı kapalı", async () => {
    const res = await setSpeed(today, 5);
    expect(res.statusCode).toBe(200);
    expect(MatchdaySpeedSchema.parse(res.json())).toMatchObject({ day: today, speed: 5, live: 0 });
    // Aynı hız yeniden: kayıt yazılmaz.
    expect((await setSpeed(today, 5)).statusCode).toBe(200);
    const logged = await audits();
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      target: today,
      before: { speed: 1 },
      after: { speed: 5, liveFixtures: 0 },
    });

    await runMatchday(db, { now: at(-30 * MINUTE), broadcast: true });
    const summary = await runMatchday(db, { now: at(-MINUTE), broadcast: true });
    expect(summary.started.sort()).toEqual([match, botMatch].sort());
    expect(await storedChanges(match)).toEqual([{ realMs: 0, speed: 5 }]);
    expect(await storedChanges(botMatch)).toEqual([{ realMs: 0, speed: 5 }]);

    at(MINUTE);
    const r = await room(match);
    const home = collector();
    app.liveRooms.subscribe(r, "home", home.sink);
    expect(home.states().at(-1)).toMatchObject({ phase: "live", speed: 5, adminSpeed: 5 });
    // 5x'te 1 gerçek dakika = 15 maç dakikası.
    const all = await db
      .select()
      .from(matchEvents)
      .where(eq(matchEvents.fixtureId, match))
      .orderBy(asc(matchEvents.seq));
    const goals = all.filter((e) => e.type === "goal").map((e) => e.t);
    const clockOf = {
      speedChanges: [{ realMs: 0, speed: 5 as const }],
      endMatchSeconds: all.at(-1)!.t,
    };
    const horizon = liveRevealedSeconds(clockOf, MINUTE, goals);
    expect(home.events().length).toBe(all.filter((e) => e.t <= horizon).length);

    // Menajer hız işlemleri kapalı; seyirci yine 403.
    const locked = await managerSpeed(match, "request", cookieA);
    expect(locked.statusCode).toBe(409);
    expect(locked.json().error.code).toBe("speed_locked");
    expect((await managerSpeed(botMatch, "reset", cookieC)).json().error.code).toBe("speed_locked");
    expect((await managerSpeed(match, "request", cookieC)).statusCode).toBe(403);
    r.connections.clear();
  });

  it("maç sırasında 60x: yayındaki maçlar hemen geçer, daha ileri gönderilir, canlı taktik daha geç devreye girer", async () => {
    const r = await room(match);
    const home = collector();
    app.liveRooms.subscribe(r, "home", home.sink);
    at(2 * MINUTE);
    const res = await setSpeed(today, 60);
    expect(MatchdaySpeedSchema.parse(res.json())).toMatchObject({ speed: 60, live: 2 });
    expect((await audits()).at(-1)).toMatchObject({
      before: { speed: 5 },
      after: { speed: 60, liveFixtures: 2 },
    });
    const expected: SpeedChange[] = [
      { realMs: 0, speed: 5 },
      { realMs: 2 * MINUTE, speed: 60 },
    ];
    expect(await storedChanges(match)).toEqual(expected);
    // Bot maçı birkaç ms sonra başladı: kendi saatine göre aynı an.
    const bot = await storedChanges(botMatch);
    expect(bot).toMatchObject([{ realMs: 0, speed: 5 }, { speed: 60 }]);
    expect(Math.abs(bot[1]!.realMs - 2 * MINUTE)).toBeLessThan(1000);
    const state = home.states().at(-1)!;
    expect(state).toMatchObject({ speed: 60, adminSpeed: 60 });
    expect(state.clock.speedChanges).toEqual(expected);

    // 60x'te saatin 360 maç saniyesi ilerisi gönderilir.
    at(2 * MINUTE + 1000);
    app.liveRooms.tick();
    const all = await db.select().from(matchEvents).where(eq(matchEvents.fixtureId, match));
    const goals = all
      .filter((e) => e.type === "goal")
      .map((e) => e.t)
      .sort((x, y) => x - y);
    const end = Math.max(...all.map((e) => e.t));
    const now = app.liveRooms.clock(r).matchSeconds;
    const horizon = app.liveRooms.revealed(r);
    expect(horizon).toBeCloseTo(now + 360);
    expect(horizon).toBeCloseTo(
      liveRevealedSeconds(
        { speedChanges: expected, endMatchSeconds: end },
        2 * MINUTE + 1000,
        goals,
      ),
    );
    expect(home.events().length).toBe(all.filter((e) => e.t <= horizon).length);

    // Canlı taktik: değişiklik önden gönderilen kısmın sonrasında devreye girer.
    const tactic = LiveTacticStatusSchema.parse(
      (await call("GET", `/matches/${match}/live/tactic`, undefined, cookieA)).json(),
    );
    expect(tactic.nextMinute * 60).toBeGreaterThanOrEqual(horizon + 30);
    // İlk yarıya eklenen süre (uzatma dakikaları) seed'e göre değişir; dakika oyun saatine göre.
    const firstHalfEnd = liveFirstHalfEnd(
      [...all]
        .sort((x, y) => x.seq - y.seq)
        .map((e) => ({ type: e.type as MatchEvent["type"], t: e.t, added: e.added ?? undefined })),
    );
    expect(tactic.nextMinute).toBe(liveOrderMinute(now, 90 + 330 + 330, firstHalfEnd));

    // Canlı iddia: oran, dakikanın sonundan 360 maç saniyesi sonraki ana göre (önden bilinen gol
    // fiyattadır).
    const priced = await liveBet(match);
    // Fiyat anı geçen dakikanın sonundan 360 sn ileride; en geç normal sürenin beklenen bitişi.
    const ahead = (Math.floor(now / 60) + 1) * 60 + 360;
    const sorted = [...all]
      .sort((x, y) => x.seq - y.seq)
      .map((e) => ({ type: e.type as MatchEvent["type"], t: e.t, added: e.added ?? undefined }));
    expect(priced.afterSeconds).toBe(Math.min(expectedRegulationEnd(sorted, ahead), ahead));
    expect(priced.afterSeconds).toBeGreaterThanOrEqual(horizon);
    r.connections.clear();
  });

  it("1x'e dönüş: menajer hız istekleri yeniden açılır", async () => {
    at(2 * MINUTE + 2000);
    const res = await setSpeed(today, 1);
    expect(MatchdaySpeedSchema.parse(res.json()).speed).toBe(1);
    expect((await storedChanges(match)).at(-1)).toEqual({ realMs: 2 * MINUTE + 2000, speed: 1 });
    // 60x'te önden gönderilen kısım geri alınmaz: oran yine o ana göre verilir.
    const revealed = app.liveRooms.revealed(await room(match));
    const priced = await liveBet(match);
    expect(revealed).toBeGreaterThan((priced.minute + 1) * 60 + 30);
    expect(priced.afterSeconds).toBe(Math.ceil(revealed));
    const asked = LiveStateSchema.parse((await managerSpeed(match, "request", cookieA)).json());
    expect(asked).toMatchObject({ speed: 1, adminSpeed: 1, speedRequest: { by: "home" } });
    // Bot maçında 2x hemen geçer.
    expect(
      LiveStateSchema.parse((await managerSpeed(botMatch, "request", cookieC)).json()).speed,
    ).toBe(2);
  });

  it("günün maçları bitince liste dışında kalır, hız seçilemez", async () => {
    await setSpeed(today, 60);
    const summary = await runMatchday(db, { now: at(10 * MINUTE), broadcast: true });
    expect(summary.played.map((p) => p.fixtureId).sort()).toEqual([match, botMatch].sort());
    const list = MatchdaySpeedsSchema.parse(
      (await call("GET", "/admin/matchday-speeds", undefined, adminCookie)).json(),
    );
    expect(list.days.map((d) => d.day)).toEqual([laterDay]);
    const finished = await setSpeed(today, 5);
    expect(finished.statusCode).toBe(409);
    expect(finished.json().error.code).toBe("matchday_finished");
    expect(
      await db
        .select()
        .from(fixtures)
        .where(and(eq(fixtures.id, laterMatch), eq(fixtures.status, "scheduled"))),
    ).toHaveLength(1);
  });
});

import {
  LIVE_LOOKAHEAD_MATCH_SECONDS,
  LiveMessageSchema,
  LiveStateSchema,
  SHOOTOUT_INTRO_MS,
  StandingsSchema,
  liveEndMs,
  liveMatchTime,
  shootoutDurationMs,
  shootoutKickMs,
  type Fixture,
  type LiveMessage,
  type LiveState,
  type MatchDetail,
} from "@kagz/shared";
import { asc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { clubs, fixtures, matchEvents, matches, players } from "../db/schema";
import { finishLiveFixture, runMatchday } from "../jobs/matchday";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import type { LiveSink } from "./rooms";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let B: TestClub;
let C: TestClub;
let D: TestClub;
let cookieA: string;
let cookieB: string;
let cookieC: string;
/** A–B (iki menajer) ve C–D (D bot); ikisi de 30 dakika sonra. */
let match: string;
let botMatch: string;
let kickoff: number;
/** Sunucu saati (test ilerletir). */
let clock = Date.now();

const MINUTE = 60_000;
const at = (msAfterKickoff: number) => {
  clock = kickoff + msAfterKickoff;
  return new Date(clock);
};

/** Akışı toplayan sahte bağlantı. */
function collector() {
  const messages: LiveMessage[] = [];
  let closed = false;
  const sink: LiveSink = {
    send: (chunk) => {
      for (const line of chunk.split("\n")) {
        if (line.startsWith("data: ")) {
          messages.push(LiveMessageSchema.parse(JSON.parse(line.slice(6))));
        }
      }
    },
    close: () => {
      closed = true;
    },
  };
  const states = () =>
    messages.flatMap((m) => (m.type === "state" ? [m.state] : [])) as LiveState[];
  const events = () => messages.flatMap((m) => (m.type === "events" ? m.events : []));
  const frames = () => messages.flatMap((m) => (m.type === "frames" ? m.frames : []));
  const condition = () => messages.flatMap((m) => (m.type === "condition" ? m.samples : []));
  return { sink, messages, states, events, frames, condition, isClosed: () => closed };
}

describe.runIf(HAS_TEST_DB)("canlı maç yayını (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C, D] = (await seedTestLeague(db, 4)) as [TestClub, TestClub, TestClub, TestClub];
    await db.update(clubs).set({ isBot: true, ownerUserId: null }).where(eq(clubs.id, D.id));
    app = await buildApp({
      db,
      config: testConfig,
      now: () => new Date(clock),
      liveTickMs: 0,
      // Bu testler izleme durumunu denemez (`tactic.int.test.ts` dener): maç yeniden simüle edilmesin.
      liveWatchPresence: false,
    });
    cookieA = await login(app, A.email);
    cookieB = await login(app, B.email);
    cookieC = await login(app, C.email);
    match = await addFixture(db, A.id, B.id, 30);
    botMatch = await addFixture(db, C.id, D.id, 30);
    kickoff = (
      await db.select().from(fixtures).where(eq(fixtures.id, match))
    )[0]!.scheduledAt.getTime();
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const get = (url: string, cookie?: string) =>
    app.inject({ method: "GET", url, headers: cookie ? { cookie } : {} });
  const speed = (id: string, action: string, cookie?: string) =>
    app.inject({
      method: "POST",
      url: `/api/matches/${id}/live/speed`,
      headers: cookie ? { cookie } : {},
      payload: { action },
    });
  const status = async (id: string) =>
    (await db.select().from(fixtures).where(eq(fixtures.id, id)))[0]!.status;
  const allEvents = (id: string) =>
    db
      .select()
      .from(matchEvents)
      .where(eq(matchEvents.fixtureId, id))
      .orderBy(asc(matchEvents.seq));
  const room = async (id: string) => {
    const opened = await app.liveRooms.open(id);
    if (typeof opened === "string") throw new Error(`Oda açılamadı: ${opened}`);
    return opened;
  };

  it("maç saatinden az önce simüle edilir ve yayına girer; sonuç hiçbir yanıta sızmaz", async () => {
    expect((await runMatchday(db, { now: at(-30 * MINUTE), broadcast: true })).locked).toHaveLength(
      2,
    );
    // Saatine 2 dakika var: henüz başlamaz.
    expect((await runMatchday(db, { now: at(-2 * MINUTE), broadcast: true })).started).toEqual([]);
    const summary = await runMatchday(db, { now: at(-MINUTE), broadcast: true });
    expect(summary.started.sort()).toEqual([match, botMatch].sort());
    expect(summary.played).toEqual([]);
    expect(await status(match)).toBe("live");
    const [stored] = await db.select().from(matches).where(eq(matches.fixtureId, match));
    expect(stored!.liveStartedAt?.getTime()).toBe(kickoff);
    expect(stored!.liveSpeedChanges).toEqual([]);

    // Fikstür: canlı, skor yok. Maç ayrıntısı: yalnızca kadrolar.
    const listed = (await get("/api/fixtures")).json<Fixture[]>().find((f) => f.id === match)!;
    expect(listed).toMatchObject({ status: "live", score: null });
    const detail = (await get(`/api/matches/${match}`)).json<MatchDetail>();
    expect(detail.fixture).toMatchObject({ status: "live", score: null });
    expect(detail).toMatchObject({ seed: null, stats: null, events: [] });
    expect(detail.lineups!.home).toHaveLength(11);
    expect(detail.ratings).toBeUndefined();
    // Tekrar, doğrulama ve puan tablosu yayın bitene kadar kapalı.
    const replay = await get(`/api/matches/${match}/replay`);
    expect(replay.statusCode).toBe(409);
    expect(replay.json().error.code).toBe("match_live");
    expect((await get(`/api/matches/${match}/verification`)).statusCode).toBe(409);
    const table = StandingsSchema.parse((await get("/api/standings")).json());
    expect(table.rows.every((r) => r.played === 0)).toBe(true);
    // Oyunculara etkisi (kondisyon, kart, sakatlık) da yayın bitince işlenir.
    const squad = await db.select().from(players).where(eq(players.clubId, A.id));
    expect(
      squad.every((p) => p.conditionAt === null && p.injuredMatches === 0 && !p.injuredUntil),
    ).toBe(true);
    // Canlı maç da taktiği kilitler.
    const save = await app.inject({
      method: "PUT",
      url: `/api/clubs/${A.id}/tactic`,
      headers: { cookie: cookieA },
      payload: stored!.engineInput.home
        ? (stored!.engineInput as { home: { tactic: object } }).home.tactic
        : {},
    });
    expect(save.statusCode).toBe(409);
  });

  it("akış: giriş gerekir; canlı olmayan maçta 409; başlıklar ve ilk mesaj", async () => {
    expect((await get(`/api/matches/${match}/live`)).statusCode).toBe(401);
    const unknown = await get("/api/matches/00000000-0000-4000-8000-000000000000/live", cookieA);
    expect(unknown.statusCode).toBe(404);
    const later = await addFixture(db, A.id, C.id, 3 * 24 * 60, "scheduled", 2);
    const notLive = await get(`/api/matches/${later}/live`, cookieA);
    expect(notLive.statusCode).toBe(409);
    expect(notLive.json().error.code).toBe("match_not_live");
    expect((await speed(later, "request", cookieA)).json().error.code).toBe("match_not_live");

    // Gerçek HTTP bağlantısı: SSE başlıkları ve ilk `state` mesajı.
    const address = await app.listen({ port: 0, host: "127.0.0.1" });
    const controller = new AbortController();
    const res = await fetch(`${address}/api/matches/${match}/live`, {
      headers: { cookie: cookieA },
      signal: controller.signal,
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = res.body!.getReader();
    let text = "";
    while (!text.includes("\n\n")) {
      const { value, done } = await reader.read();
      if (done) break;
      text += new TextDecoder().decode(value);
    }
    const first = LiveMessageSchema.parse(
      JSON.parse(text.split("\n\n")[0]!.replace(/^data: /, "")),
    );
    expect(first).toMatchObject({
      type: "state",
      state: { fixtureId: match, phase: "waiting", role: "home", speed: 1 },
    });
    controller.abort();
  });

  it("oda: olaylar yalnızca ortak saatin 30 maç saniyesi ilerisine kadar açılır", async () => {
    const r = await room(match);
    const home = collector();
    const leave = app.liveRooms.subscribe(r, "home", home.sink);
    // Başlamadan önce: bekleme, 0-0, rakip yok.
    expect(home.states().at(-1)).toMatchObject({
      phase: "waiting",
      role: "home",
      score: { home: 0, away: 0 },
      connected: { home: true, away: false },
      speedRequest: null,
    });
    expect(home.events().every((e) => e.t <= LIVE_LOOKAHEAD_MATCH_SECONDS)).toBe(true);
    // Beklerken hız seçilemez.
    expect((await speed(match, "request", cookieA)).statusCode).toBe(409);

    // Rakip ve bir seyirci bağlanır: ev sahibi rakibin geldiğini görür.
    const away = collector();
    app.liveRooms.subscribe(r, "away", away.sink);
    const watcher = collector();
    app.liveRooms.subscribe(r, "spectator", watcher.sink);
    expect(home.states().at(-1)!.connected).toEqual({ home: true, away: true });
    expect(watcher.states().at(-1)!.role).toBe("spectator");

    // 1x: gerçek 1 saniye = 2,7 maç saniyesi. 5 dakika sonra maçın 13–14. dakikası.
    at(5 * MINUTE);
    app.liveRooms.tick();
    const state = home.states().at(-1)!;
    expect(state.phase).toBe("live");
    const all = await allEvents(match);
    const goals = all.filter((e) => e.type === "goal").map((e) => e.t);
    const time = liveMatchTime(state.clock, 5 * MINUTE, goals);
    expect(time.matchSeconds).toBeGreaterThan(760);
    expect(time.matchSeconds).toBeLessThanOrEqual(811);
    const horizon = time.matchSeconds + LIVE_LOOKAHEAD_MATCH_SECONDS;
    for (const seen of [home, away, watcher]) {
      const sent = seen.events();
      expect(sent.length).toBe(all.filter((e) => e.t <= horizon).length);
      expect(sent.every((e) => e.t <= horizon)).toBe(true);
      expect(seen.frames().every((f) => f.t <= horizon + 0.5)).toBe(true);
      expect(seen.frames().length).toBeGreaterThan(1500);
      // Kondisyon: açılmış dakikalar, sırayla ve tekrarsız (Kadrolar paneli).
      const minutes = seen.condition().map((c) => c.minute);
      expect(minutes.length).toBeGreaterThan(10);
      expect(minutes.every((m) => m * 60 <= horizon)).toBe(true);
      expect(minutes).toEqual([...new Set(minutes)].sort((a, b) => a - b));
    }
    // Skor yalnızca saatin vardığı gollerden.
    const shown = all.filter((e) => e.type === "goal" && e.t <= time.matchSeconds);
    expect(state.score.home + state.score.away).toBe(shown.length);
    leave();
    // Ev sahibi ayrıldı: kalanlar görür.
    expect(away.states().at(-1)!.connected).toEqual({ home: false, away: true });
    r.connections.clear();
  });

  it("hız: 2x isteği rakibin onayıyla geçer, herkes anında görür; her taraf 1x'e döndürebilir", async () => {
    const r = await room(match);
    const watcher = collector();
    app.liveRooms.subscribe(r, "spectator", watcher.sink);
    at(6 * MINUTE);

    expect((await speed(match, "request")).statusCode).toBe(401);
    expect((await speed(match, "request", cookieC)).statusCode).toBe(403);
    expect((await speed(match, "hızlan", cookieA)).statusCode).toBe(400);
    const asked = await speed(match, "request", cookieA);
    expect(asked.statusCode).toBe(200);
    expect(LiveStateSchema.parse(asked.json())).toMatchObject({
      role: "home",
      speed: 1,
      speedRequest: { by: "home", speed: 2 },
    });
    expect(watcher.states().at(-1)!.speedRequest).toMatchObject({ by: "home" });
    // İsteyen kendi isteğini kabul edemez.
    const own = await speed(match, "accept", cookieA);
    expect(own.statusCode).toBe(409);
    expect(own.json().error.code).toBe("speed_conflict");

    at(6 * MINUTE + 5000);
    const accepted = LiveStateSchema.parse((await speed(match, "accept", cookieB)).json());
    expect(accepted).toMatchObject({ role: "away", speed: 2, speedRequest: null });
    expect(accepted.clock.speedChanges).toEqual([{ realMs: 6 * MINUTE + 5000, speed: 2 }]);
    expect(watcher.states().at(-1)).toMatchObject({ speed: 2, speedRequest: null });
    // Kalıcı: sunucu yeniden başlasa da saat kaymaz.
    const [stored] = await db.select().from(matches).where(eq(matches.fixtureId, match));
    expect(stored!.liveSpeedChanges).toEqual(accepted.clock.speedChanges);

    at(7 * MINUTE);
    const reset = LiveStateSchema.parse((await speed(match, "reset", cookieA)).json());
    expect(reset.speed).toBe(1);
    expect(reset.clock.speedChanges).toHaveLength(2);
    // Süresi dolan istek düşer.
    await speed(match, "request", cookieB);
    at(7 * MINUTE + 31_000);
    app.liveRooms.tick();
    expect(watcher.states().at(-1)!.speedRequest).toBeNull();
    r.connections.clear();
  });

  it("yayın bitince sonuç kesinleşir: `finished` bildirilir, rapor ve puan tablosu açılır", async () => {
    const r = await room(match);
    const home = collector();
    app.liveRooms.subscribe(r, "home", home.sink);
    const all = await allEvents(match);

    // Maç sürerken kesinleşmez.
    expect(await finishLiveFixture(db, match, at(20 * MINUTE))).toBe("not_due");
    app.liveRooms.tick();
    await app.liveRooms.settled();
    expect(await status(match)).toBe("live");
    expect(home.states().at(-1)!.phase).toBe("live");

    at(45 * MINUTE);
    app.liveRooms.tick();
    await app.liveRooms.settled();
    const last = home.states().at(-1)!;
    expect(last.phase).toBe("finished");
    expect(home.isClosed()).toBe(true);
    expect(home.events()).toHaveLength(all.length);
    expect(await status(match)).toBe("played");

    const [stored] = await db.select().from(matches).where(eq(matches.fixtureId, match));
    expect(last.score).toEqual({ home: stored!.homeScore, away: stored!.awayScore });
    expect(home.frames()).toHaveLength(stored!.positions.length);
    // "finished" geldiği anda rapor hazır.
    const detail = (await get(`/api/matches/${match}`)).json<MatchDetail>();
    expect(detail.fixture).toMatchObject({ status: "played", score: last.score });
    expect(detail.events).toHaveLength(all.length);
    expect(detail.seed).not.toBeNull();
    expect((await get(`/api/matches/${match}/replay`)).statusCode).toBe(200);
    const table = StandingsSchema.parse((await get("/api/standings")).json());
    expect(
      table.rows
        .filter((row) => row.played === 1)
        .map((row) => row.clubId)
        .sort(),
    ).toEqual([A.id, B.id].sort());
    // Oyunculara etkisi şimdi işlendi.
    const starters = detail.lineups!.home.map((p) => p.playerId);
    const squad = await db.select().from(players).where(eq(players.clubId, A.id));
    expect(squad.filter((p) => starters.includes(p.id)).every((p) => p.conditionAt !== null)).toBe(
      true,
    );
    // Oda kapandı: yeni bağlantı 409.
    expect((await get(`/api/matches/${match}/live`, cookieA)).statusCode).toBe(409);
  });

  it("rakip bot ise 2x hemen geçer; izleyen olmasa da maç günü işi yayını kesinleştirir", async () => {
    at(MINUTE);
    const state = LiveStateSchema.parse((await speed(botMatch, "request", cookieC)).json());
    expect(state).toMatchObject({ role: "home", speed: 2, speedRequest: null });
    // Botun tarafı her zaman "odada".
    expect(state.connected.away).toBe(true);

    // 2x'te maç yaklaşık 15 dakika sürer: 1x'te bitmeyecek bir anda biter.
    const all = await allEvents(botMatch);
    const end = all.at(-1)!.t;
    const goals = all.filter((e) => e.type === "goal").map((e) => e.t);
    const realAt = (ms: number) =>
      liveMatchTime({ speedChanges: state.clock.speedChanges, endMatchSeconds: end }, ms, goals);
    expect(realAt(12 * MINUTE).finished).toBe(false);
    expect(realAt(20 * MINUTE).finished).toBe(true);
    expect(
      liveMatchTime({ speedChanges: [], endMatchSeconds: end }, 20 * MINUTE, goals).finished,
    ).toBe(false);

    expect((await runMatchday(db, { now: at(12 * MINUTE), broadcast: true })).played).toEqual([]);
    expect(await status(botMatch)).toBe("live");
    const summary = await runMatchday(db, { now: at(20 * MINUTE), broadcast: true });
    expect(summary.played.map((p) => p.fixtureId)).toEqual([botMatch]);
    expect(summary.played[0]!.score).toMatch(/^\d+-\d+$/);
    expect(await status(botMatch)).toBe("played");
    // İkinci çağrı zararsız.
    expect(await finishLiveFixture(db, botMatch, at(21 * MINUTE))).toBeNull();
  });

  it("penaltı atışları: sırayla açılır, son atıştan önce maç kesinleşmez, raporda listelenir", async () => {
    const id = await addFixture(db, B.id, A.id, 24 * 60);
    const [row] = await db.select().from(fixtures).where(eq(fixtures.id, id));
    kickoff = row!.scheduledAt.getTime();
    await runMatchday(db, { now: at(-30 * MINUTE), broadcast: true });
    await runMatchday(db, { now: at(-MINUTE), broadcast: true });
    const [stored] = await db.select().from(matches).where(eq(matches.fixtureId, id));
    const kick = (side: "home" | "away", slot: number, scored: boolean) => ({
      side,
      playerId: stored!.lineups[side][slot]!.playerId,
      scored,
    });
    const kicks = [
      kick("home", 9, true),
      kick("away", 9, false),
      kick("home", 8, true),
      kick("away", 8, false),
      kick("home", 7, true),
      kick("away", 7, false),
    ];
    await db
      .update(matches)
      .set({ shootout: kicks, penaltiesHome: 3, penaltiesAway: 0 })
      .where(eq(matches.fixtureId, id));
    const all = await allEvents(id);
    const end = liveEndMs(
      { speedChanges: [], endMatchSeconds: all.at(-1)!.t },
      all.filter((e) => e.type === "goal").map((e) => e.t),
    );
    const r = await room(id);
    const viewer = collector();
    app.liveRooms.subscribe(r, "spectator", viewer.sink);
    const shown = (ms: number) => {
      at(ms);
      app.liveRooms.tick();
      return viewer.states().at(-1)!;
    };
    // Son düdükten önce penaltılara gittiği belli değildir.
    expect(shown(end - 1000).shootout).toBeUndefined();
    expect(shown(end + 100).shootout).toEqual([]);
    expect(shown(end + SHOOTOUT_INTRO_MS + 100).shootout).toEqual(kicks.slice(0, 1));
    expect(shown(end + SHOOTOUT_INTRO_MS + 2 * shootoutKickMs(1) + 100)).toMatchObject({
      phase: "live",
      shootout: kicks.slice(0, 3),
    });
    const total = shootoutDurationMs(kicks.length, 1);
    expect(await finishLiveFixture(db, id, at(end + total - 100))).toBe("not_due");
    const hidden = (await get(`/api/matches/${id}`)).json<MatchDetail>();
    expect(hidden.shootout).toBeUndefined();
    shown(end + total + 100);
    await app.liveRooms.settled();
    expect(viewer.states().at(-1)!.phase).toBe("finished");
    const detail = (await get(`/api/matches/${id}`)).json<MatchDetail>();
    expect(detail.shootout).toEqual({ score: { home: 3, away: 0 }, kicks });
  });
});

import { liveRatings, replayVerification } from "@kagz/engine";
import {
  LIVE_LOOKAHEAD_MATCH_SECONDS,
  LiveTacticStatusSchema,
  MatchVerificationSchema,
  type LiveTacticChange,
  type LiveTacticStatus,
} from "@kagz/shared";
import { asc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { fixtures, matchEvents, matches } from "../db/schema";
import { finishLiveFixture, runMatchday } from "../jobs/matchday";
import { toMatchEvent } from "../routes/matches";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, login, seedTestLeague, testConfig, type TestClub } from "../test/league";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let B: TestClub;
let C: TestClub;
let cookieA: string;
let cookieC: string;
let match: string;
let kickoff: number;
let clock = Date.now();

const MINUTE = 60_000;
const at = (msAfterKickoff: number) => {
  clock = kickoff + msAfterKickoff;
  return new Date(clock);
};

describe.runIf(HAS_TEST_DB)("canlı taktik değişikliği (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
    app = await buildApp({ db, config: testConfig, now: () => new Date(clock), liveTickMs: 0 });
    cookieA = await login(app, A.email);
    cookieC = await login(app, C.email);
    match = await addFixture(db, A.id, B.id, 30);
    kickoff = (
      await db.select().from(fixtures).where(eq(fixtures.id, match))
    )[0]!.scheduledAt.getTime();
    await runMatchday(db, { now: at(-30 * MINUTE), broadcast: true });
    const summary = await runMatchday(db, { now: at(-MINUTE), broadcast: true });
    expect(summary.started).toEqual([match]);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const url = () => `/api/matches/${match}/live/tactic`;
  const get = (cookie?: string) =>
    app.inject({ method: "GET", url: url(), headers: cookie ? { cookie } : {} });
  const post = (change: LiveTacticChange | object, cookie?: string) =>
    app.inject({
      method: "POST",
      url: url(),
      headers: cookie ? { cookie } : {},
      payload: change,
    });
  const events = () =>
    db
      .select()
      .from(matchEvents)
      .where(eq(matchEvents.fixtureId, match))
      .orderBy(asc(matchEvents.seq));
  const matchSeconds = () => {
    const opened = app.liveRooms.open(match);
    return opened.then((r) => {
      if (typeof r === "string") throw new Error(r);
      return app.liveRooms.clock(r).matchSeconds;
    });
  };

  it("yalnızca maçın menajerleri; başlamadan kapalı", async () => {
    expect((await get()).statusCode).toBe(401);
    const spectator = await get(cookieC);
    expect(spectator.statusCode).toBe(403);
    expect(spectator.json().error.code).toBe("not_match_manager");
    at(-30_000);
    const waiting = LiveTacticStatusSchema.parse((await get(cookieA)).json());
    expect(waiting).toMatchObject({ side: "home", open: false, closedReason: "notLive" });
    expect(waiting.lineup).toHaveLength(11);
    expect(waiting.bench.length).toBeGreaterThan(0);
    // Başlamadan herkes maça giriş kondisyonuyla.
    for (const id of [...waiting.lineup.map((l) => l.playerId), ...waiting.bench]) {
      expect(waiting.condition?.[id]).toBeTypeOf("number");
    }
    // Maç başlamadan kimsenin maç puanı yok.
    expect(waiting.rating).toEqual({});
    const rejected = await post({ instructions: waiting.instructions }, cookieA);
    expect(rejected.statusCode).toBe(409);
    expect(rejected.json().error.code).toBe("live_tactic_closed");
  });

  it("değişiklik bir sonraki dakikalarda devreye girer; yayında gösterilen kısım aynı kalır", async () => {
    at(2 * MINUTE);
    const now = await matchSeconds();
    const before = LiveTacticStatusSchema.parse((await get(cookieA)).json());
    expect(before).toMatchObject({
      open: true,
      closedReason: null,
      windows: { used: 0, total: null },
    });
    expect(before.nextMinute * 60).toBeGreaterThanOrEqual(now + 60);

    const out = before.lineup.find((s) => s.slot === 9)!.playerId;
    const incoming = before.bench[0]!;
    const shown = (await events()).filter((e) => e.t <= now + LIVE_LOOKAHEAD_MATCH_SECONDS);

    // Seyirci değiştiremez; geçersiz değişiklik reddedilir.
    expect((await post({ instructions: before.instructions }, cookieC)).statusCode).toBe(403);
    const bad = await post(
      { substitutions: [{ outPlayerId: incoming, inPlayerId: out }] },
      cookieA,
    );
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error.code).toBe("invalid_live_tactic");

    const res = await post(
      {
        substitutions: [{ outPlayerId: out, inPlayerId: incoming }],
        instructions: { ...before.instructions, mentality: 5 },
      },
      cookieA,
    );
    expect(res.statusCode).toBe(200);
    const after: LiveTacticStatus = LiveTacticStatusSchema.parse(res.json());
    expect(after).toMatchObject({ open: false, closedReason: "pending", windows: { used: 1 } });
    expect(after.pending!.minute).toBe(before.nextMinute);

    // Gösterilen olaylar aynı; değişiklik emrin dakikasından sonra.
    const stored = await events();
    const same = stored.filter((e) => e.t <= now + LIVE_LOOKAHEAD_MATCH_SECONDS);
    expect(same.map(({ snapshot: _s, id: _id, ...e }) => e)).toEqual(
      shown.map(({ snapshot: _s, id: _id, ...e }) => e),
    );
    const sub = stored.find((e) => e.type === "substitution" && e.playerId === incoming);
    expect(sub?.targetPlayerId).toBe(out);
    expect(sub!.t).toBeGreaterThanOrEqual(before.nextMinute * 60);
    const [row] = await db.select().from(matches).where(eq(matches.fixtureId, match));
    expect(row!.liveOrders).toHaveLength(1);

    // Bekleyen değişiklik varken yenisi gönderilemez.
    const again = await post({ instructions: before.instructions }, cookieA);
    expect(again.statusCode).toBe(409);
  });

  it("devreye girince durum yeni kadroyu gösterir; pencere sayılır", async () => {
    at(5 * MINUTE);
    const s = LiveTacticStatusSchema.parse((await get(cookieA)).json());
    expect(s).toMatchObject({ open: true, pending: null, windows: { used: 1, total: null } });
    expect(s.applied).toHaveLength(1);
    expect(s.instructions.mentality).toBe(5);
    const incoming = s.applied[0]!.change!.substitutions![0]!.inPlayerId;
    expect(s.lineup.some((p) => p.playerId === incoming)).toBe(true);
    expect(s.bench).not.toContain(incoming);
    expect(s.substitutions.used).toBeGreaterThanOrEqual(1);
  });

  it("durum oyuncuların o anki kondisyonunu verir: sahadakiler örnekten, yedekler girişten", async () => {
    at(5 * MINUTE);
    const now = await matchSeconds();
    const s = LiveTacticStatusSchema.parse((await get(cookieA)).json());
    const [row] = await db.select().from(matches).where(eq(matches.fixtureId, match));
    const sample = (row!.condition ?? []).filter((c) => c.minute <= Math.floor(now / 60)).at(-1)!;
    // Hâlâ sahada olan ilk 11 oyuncusu kendi sırasındaki örnek değeriyle görünür.
    const starter = row!.lineups.home.find((p) => s.lineup.some((l) => l.playerId === p.playerId))!;
    expect(s.condition?.[starter.playerId]).toBe(sample.home[starter.slot]);
    for (const id of [...s.lineup.map((l) => l.playerId), ...s.bench]) {
      expect(s.condition?.[id]).toBeGreaterThanOrEqual(0);
      expect(s.condition?.[id]).toBeLessThanOrEqual(100);
    }
    const { outPlayerId, inPlayerId } = s.applied[0]!.change!.substitutions![0]!;
    expect(s.condition?.[outPlayerId]).toBeUndefined();
    expect(s.condition?.[inPlayerId]).toBeTypeOf("number");
    // Maç puanı: yalnızca yayında gösterilen olaylardan, "Puanlar" panelindeki canlı puanla aynı.
    const shown = (await events()).map(toMatchEvent).filter((e) => e.t <= now);
    const panel = liveRatings(shown, row!.lineups).home;
    expect(panel.length).toBeGreaterThan(0);
    expect(s.rating).toEqual(Object.fromEntries(panel.map((r) => [r.playerId, r.rating])));
    expect(s.rating?.[starter.playerId]).toBeGreaterThanOrEqual(1);
    // Oyuna girmemiş yedeğin ve rakibin puanı listede yok.
    for (const id of s.bench) expect(s.rating?.[id]).toBeUndefined();
    for (const p of row!.lineups.away) expect(s.rating?.[p.playerId]).toBeUndefined();
  });

  it("menajer izlerken antrenör karışmaz; ayrılınca 1 dakika sonra devralır", async () => {
    const orders = async () =>
      (await db.select().from(matches).where(eq(matches.fixtureId, match)))[0]!.liveOrders;
    const watching = async () =>
      (await orders()).filter((o) => o.side === "home" && o.managerWatching !== undefined);
    at(6 * MINUTE);
    const r = await app.liveRooms.open(match);
    if (typeof r === "string") throw new Error(r);
    const leave = app.liveRooms.subscribe(r, "home", { send: () => {}, close: () => {} });
    await app.liveRooms.settled();
    const now = await matchSeconds();
    const on = await watching();
    expect(on).toHaveLength(1);
    expect(on[0]).toMatchObject({ managerWatching: true });
    expect(on[0]!.minute * 60).toBeGreaterThan(now);
    // İzleme emri değişiklik hakkı saymaz.
    const s = LiveTacticStatusSchema.parse((await get(cookieA)).json());
    expect(s).toMatchObject({ open: true, windows: { used: 1 } });
    expect(s.applied).toHaveLength(1);
    // Motor: izleme emrinden sonra ev sahibinin otomatik değişikliği yok.
    const autoSubs = (await events()).filter(
      (e) => e.type === "substitution" && e.side === "home" && e.t >= on[0]!.minute * 60,
    );
    expect(autoSubs).toHaveLength(0);

    leave();
    at(6 * MINUTE + 30_000);
    app.liveRooms.tick();
    await app.liveRooms.settled();
    expect(await watching()).toHaveLength(1);
    at(6 * MINUTE + 61_000);
    app.liveRooms.tick();
    await app.liveRooms.settled();
    const off = await watching();
    expect(off).toHaveLength(2);
    expect(off[1]).toMatchObject({ managerWatching: false });
  });

  it("pencere sınırı yok (varsayılan 0): her değişiklik devreye girince yenisi yapılabilir", async () => {
    for (const [i, mentality] of [2, 4, 3].entries()) {
      at((7 + i) * MINUTE);
      const s = LiveTacticStatusSchema.parse((await get(cookieA)).json());
      expect(s).toMatchObject({ open: true, closedReason: null, windows: { total: null } });
      expect(s.windows.used).toBe(1 + i);
      const res = await post({ instructions: { ...s.instructions, mentality } }, cookieA);
      expect(res.statusCode).toBe(200);
    }
    at(10 * MINUTE);
    const s = LiveTacticStatusSchema.parse((await get(cookieA)).json());
    expect(s).toMatchObject({ open: true, windows: { used: 4, total: null } });
    expect(s.instructions.mentality).toBe(3);
  });

  it("maç bitince doğrulama paketi emirleri içerir ve yeniden oynatma tutar", async () => {
    at(45 * MINUTE);
    expect(await finishLiveFixture(db, match, new Date(clock))).not.toBe("not_due");
    const res = await app.inject({
      method: "GET",
      url: `/api/matches/${match}/verification`,
      headers: { cookie: cookieA },
    });
    expect(res.statusCode).toBe(200);
    const v = MatchVerificationSchema.parse(res.json());
    expect(v.liveOrders).toHaveLength(6);
    expect(replayVerification(v).ok).toBe(true);
    expect(replayVerification({ ...v, liveOrders: [] }).ok).toBe(false);
  });
});

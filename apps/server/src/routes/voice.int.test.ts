import {
  LEAGUE_VOICE_ROOM_ID,
  VoiceRoomsSchema,
  VoiceTokenSchema,
  matchVoiceRoomId,
  type VoiceRoom,
} from "@kagz/shared";
import { desc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { auditLog, fixtures, matches, voiceKicks, voiceNotices } from "../db/schema";
import { runMatchday } from "../jobs/matchday";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import {
  addAdmin,
  addFixture,
  login,
  seedTestLeague,
  testConfig,
  type TestClub,
} from "../test/league";
import type { VoiceBackend } from "../voice/livekit";
import { liveKitFromConfig } from "../voice/livekit";
import { closeEndedMatchRooms } from "../voice/rooms";

const MIN = 60_000;

/**
 * Sahte LiveKit: verilen token'ları, çıkarılanları, paylaşımı durdurulanları ve silinen odaları saklar; odada `people.count`
 * kişi var (varsayılan 2, testler değiştirir). `active` ses sunucusunda o an açık duran odalardır
 * (testler doldurur; silinen oda düşer).
 */
function fakeVoice() {
  const tokens: Parameters<VoiceBackend["token"]>[0][] = [];
  const removed: [string, string][] = [];
  const stopped: [string, string][] = [];
  const active = new Set<string>();
  const closed: string[] = [];
  const people = { count: 2 };
  const backend: VoiceBackend = {
    url: "wss://ses.test",
    async token(input) {
      tokens.push(input);
      return `jwt-${input.roomId}-${input.identity}`;
    },
    async participantCount() {
      return people.count;
    },
    async remove(roomId, identity) {
      removed.push([roomId, identity]);
    },
    async stopShare(roomId, identity) {
      stopped.push([roomId, identity]);
    },
    async activeRooms() {
      return [...active];
    },
    async close(roomId) {
      closed.push(roomId);
      active.delete(roomId);
    },
  };
  return { backend, tokens, removed, stopped, active, closed, people };
}

describe.runIf(HAS_TEST_DB)("sesli lobiler (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let silent: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let C: TestClub;
  let cookieA: string;
  let cookieC: string;
  let adminCookie: string;
  let clock = new Date();
  const voice = fakeVoice();

  const rooms = async (cookie: string, server = app): Promise<VoiceRoom[]> => {
    const res = await server.inject({
      method: "GET",
      url: "/api/voice/rooms",
      headers: { cookie },
    });
    expect(res.statusCode).toBe(200);
    return VoiceRoomsSchema.parse(res.json());
  };
  const join = (roomId: string, cookie: string, server = app) =>
    server.inject({
      method: "POST",
      url: `/api/voice/rooms/${roomId}/token`,
      headers: { cookie },
    });
  const kick = (roomId: string, userId: string, cookie = adminCookie) =>
    app.inject({
      method: "POST",
      url: `/api/admin/voice/rooms/${roomId}/kick`,
      headers: { cookie },
      payload: { userId, reason: "Küfür etti, bir saat dinlensin" },
    });
  const errorCode = (res: { json: () => unknown }) =>
    (res.json() as { error: { code: string } }).error.code;
  const userIdOf = async (cookie: string) =>
    (
      (await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie } })).json() as {
        user: { id: string };
      }
    ).user.id;

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
    const admin = await addAdmin(db);
    app = await buildApp({ db, config: testConfig, voice: voice.backend, now: () => clock });
    silent = await buildApp({ db, config: testConfig, voice: null });
    cookieA = await login(app, A.email);
    cookieC = await login(app, C.email);
    adminCookie = await login(app, admin);
  });

  afterAll(async () => {
    await app?.close();
    await silent?.close();
    await close?.();
  });

  it("menajer etkinliği giriş gerektirir, zaman damgası paylaşmaz", async () => {
    const url = "/api/voice/managers";
    expect((await app.inject({ method: "GET", url })).statusCode).toBe(401);
    const start = clock;
    try {
      await userIdOf(cookieA);
      clock = new Date(start.getTime() + 125_000);
      const res = await app.inject({ method: "GET", url, headers: { cookie: cookieC } });
      expect(res.json()).toEqual(
        expect.arrayContaining([
          { clubId: A.id, minutesAgo: 2, hidden: false },
          { clubId: B.id, minutesAgo: null, hidden: false },
          { clubId: C.id, minutesAgo: 0, hidden: false },
        ]),
      );
    } finally {
      clock = start;
    }
  });

  it("menajer kendi son görülmesini gizler: adminler dahil kimse saati görmez, geri açılabilir", async () => {
    const list = async (cookie: string) =>
      (await app.inject({ method: "GET", url: "/api/voice/managers", headers: { cookie } })).json();
    const hide = (cookie: string | undefined, hidden: boolean) =>
      app.inject({
        method: "PUT",
        url: "/api/me/last-seen",
        headers: cookie ? { cookie } : {},
        payload: { hidden },
      });
    expect((await hide(undefined, true)).statusCode).toBe(401);
    expect((await hide(cookieA, true)).json()).toEqual({ hidden: true });
    for (const cookie of [cookieA, cookieC, adminCookie]) {
      const rows = await list(cookie);
      // Gizlediğini yalnızca kendisi görür; ötekilerde hiç girmemiş gibi boştur.
      expect(rows).toContainEqual({ clubId: A.id, minutesAgo: null, hidden: cookie === cookieA });
      // Yalnız kendi satırı değişir.
      expect(rows).toContainEqual({ clubId: C.id, minutesAgo: 0, hidden: false });
    }
    await hide(cookieA, false);
    expect(await list(cookieC)).toContainEqual({ clubId: A.id, minutesAgo: 0, hidden: false });
  });

  it("ses sunucusu yoksa odalar kapalı görünür, token verilmez", async () => {
    expect(liveKitFromConfig({})).toBeNull();
    expect(
      liveKitFromConfig({ LIVEKIT_URL: "wss://x", LIVEKIT_API_KEY: "k", LIVEKIT_API_SECRET: "s" })
        ?.url,
    ).toBe("wss://x");
    const list = await rooms(cookieA, silent);
    expect(list[0]).toMatchObject({ id: LEAGUE_VOICE_ROOM_ID, open: false, participantCount: 0 });
    const res = await join(LEAGUE_VOICE_ROOM_ID, cookieA, silent);
    expect(res.statusCode).toBe(409);
    expect(errorCode(res)).toBe("room_closed");
  });

  it("lig odası her zaman açık, herkes konuşur; token kısa ömürlü", async () => {
    const list = await rooms(cookieC);
    expect(list[0]).toEqual({
      id: LEAGUE_VOICE_ROOM_ID,
      kind: "league",
      fixtureId: null,
      homeClubId: null,
      awayClubId: null,
      opensAt: null,
      closesAt: null,
      open: true,
      canSpeak: true,
      participantCount: 2,
    });
    const res = await join(LEAGUE_VOICE_ROOM_ID, cookieC);
    expect(res.statusCode).toBe(200);
    const token = VoiceTokenSchema.parse(res.json());
    const me = await userIdOf(cookieC);
    expect(token).toEqual({
      roomId: LEAGUE_VOICE_ROOM_ID,
      url: "wss://ses.test",
      token: `jwt-league-${me}`,
      identity: me,
      canSpeak: true,
      expiresAt: new Date(clock.getTime() + 240 * MIN).toISOString(),
    });
    expect(voice.tokens.at(-1)).toMatchObject({
      roomId: "league",
      canSpeak: true,
      ttlSeconds: 14_400,
    });
  });

  it("maç odası: 15 dk önce açılır, herkes konuşur; 24 saatten uzaksa listede yok", async () => {
    const soon = await addFixture(db, A.id, B.id, 10, "scheduled", 1);
    const later = await addFixture(db, B.id, C.id, 60, "scheduled", 2);
    const far = await addFixture(db, C.id, A.id, 3 * 24 * 60, "scheduled", 3);

    const list = await rooms(cookieC);
    const ids = list.map((r) => r.id);
    expect(ids).toContain(matchVoiceRoomId(soon));
    expect(ids).toContain(matchVoiceRoomId(later));
    expect(ids).not.toContain(matchVoiceRoomId(far));
    const open = list.find((r) => r.id === matchVoiceRoomId(soon))!;
    expect(open).toMatchObject({ kind: "match", open: true, canSpeak: true, participantCount: 2 });
    expect(list.find((r) => r.id === matchVoiceRoomId(later))).toMatchObject({
      open: false,
      participantCount: 0,
    });
    // Açık odalar önce.
    expect(list.slice(1).map((r) => r.open)).toEqual([true, false]);

    const manager = VoiceTokenSchema.parse((await join(matchVoiceRoomId(soon), cookieA)).json());
    expect(manager.canSpeak).toBe(true);
    const spectator = VoiceTokenSchema.parse((await join(matchVoiceRoomId(soon), cookieC)).json());
    expect(spectator.canSpeak).toBe(true);
    expect(voice.tokens.at(-1)).toMatchObject({ canSpeak: true });

    const closed = await join(matchVoiceRoomId(later), cookieA);
    expect(closed.statusCode).toBe(409);
    expect(errorCode(closed)).toBe("room_closed");
    for (const bad of [
      "oda",
      matchVoiceRoomId("00000000-0000-4000-8000-000000000000"),
      "match-x",
      `match-${"-".repeat(36)}`,
    ]) {
      expect((await join(bad, cookieA)).statusCode).toBe(404);
    }
  });

  it("maç bitince 15 dk daha açık kalır, sonra kapanır", async () => {
    const id = await addFixture(db, C.id, B.id, -1, "scheduled", 4);
    await runMatchday(db);
    const [m] = await db.select().from(matches).where(eq(matches.fixtureId, id));
    expect(m!.finishedAt).not.toBeNull();
    clock = new Date(m!.finishedAt!.getTime() + 10 * MIN);
    const room = (await rooms(cookieC)).find((r) => r.id === matchVoiceRoomId(id))!;
    expect(room).toMatchObject({
      open: true,
      canSpeak: true,
      closesAt: new Date(m!.finishedAt!.getTime() + 15 * MIN).toISOString(),
    });
    clock = new Date(m!.finishedAt!.getTime() + 16 * MIN);
    expect((await rooms(cookieC)).map((r) => r.id)).not.toContain(matchVoiceRoomId(id));
    expect((await join(matchVoiceRoomId(id), cookieC)).statusCode).toBe(404);
    clock = new Date();
    await db.update(fixtures).set({ status: "played" }).where(eq(fixtures.id, id));
  });

  it("admin çıkarır: odadan düşer, süre dolana kadar giremez; işlem kaydına yazılır", async () => {
    const target = await userIdOf(cookieC);
    expect((await kick(LEAGUE_VOICE_ROOM_ID, target, cookieA)).statusCode).toBe(403);

    const res = await kick(LEAGUE_VOICE_ROOM_ID, target);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    expect(voice.removed).toContainEqual([LEAGUE_VOICE_ROOM_ID, target]);
    const [audit] = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "voice.kick"))
      .orderBy(desc(auditLog.id))
      .limit(1);
    expect(audit).toMatchObject({ target: LEAGUE_VOICE_ROOM_ID });
    expect(audit!.after).toMatchObject({
      userId: target,
      reason: "Küfür etti, bir saat dinlensin",
      minutes: 60,
    });

    const blocked = await join(LEAGUE_VOICE_ROOM_ID, cookieC);
    expect(blocked.statusCode).toBe(403);
    expect(errorCode(blocked)).toBe("voice_kicked");
    // Başka odaya girebilir; süre dolunca bu odaya da.
    clock = new Date(clock.getTime() + 61 * MIN);
    expect((await join(LEAGUE_VOICE_ROOM_ID, cookieC)).statusCode).toBe(200);
    clock = new Date();

    expect((await kick("oda-yok", target)).statusCode).toBe(404);
    expect(
      (await kick(LEAGUE_VOICE_ROOM_ID, "00000000-0000-4000-8000-000000000000")).statusCode,
    ).toBe(404);
  });

  it("admin ekran paylaşımını durdurur: kişi odada kalır, işlem kaydına yazılır", async () => {
    const target = await userIdOf(cookieC);
    const stop = (roomId: string, userId: string, cookie = adminCookie) =>
      app.inject({
        method: "POST",
        url: `/api/admin/voice/rooms/${roomId}/stop-share`,
        headers: { cookie },
        payload: { userId, reason: "Uygunsuz görüntü paylaştı" },
      });
    expect((await stop(LEAGUE_VOICE_ROOM_ID, target, cookieA)).statusCode).toBe(403);

    const removedBefore = voice.removed.length;
    const kicksBefore = (await db.select().from(voiceKicks)).length;
    const res = await stop(LEAGUE_VOICE_ROOM_ID, target);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    expect(voice.stopped).toContainEqual([LEAGUE_VOICE_ROOM_ID, target]);
    expect(voice.removed).toHaveLength(removedBefore);
    const [audit] = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "voice.stopShare"))
      .orderBy(desc(auditLog.id))
      .limit(1);
    expect(audit).toMatchObject({ target: LEAGUE_VOICE_ROOM_ID });
    expect(audit!.after).toMatchObject({ userId: target, reason: "Uygunsuz görüntü paylaştı" });
    // Giriş yasağı yok: odadan çıkarılmaz, yasak kaydı düşmez.
    expect(await db.select().from(voiceKicks)).toHaveLength(kicksBefore);

    expect((await stop("oda-yok", target)).statusCode).toBe(404);
    expect(
      (await stop(LEAGUE_VOICE_ROOM_ID, "00000000-0000-4000-8000-000000000000")).statusCode,
    ).toBe(404);
  });

  it("kapanan maç odası ses sunucusunda silinir: açıkken değil, kapanınca; yeniden açılırsa yine", async () => {
    const id = await addFixture(db, A.id, C.id, -1, "scheduled", 5);
    await runMatchday(db);
    const [m] = await db.select().from(matches).where(eq(matches.fixtureId, id));
    const finishedAt = m!.finishedAt!;
    const room = matchVoiceRoomId(id);
    // Ses sunucusunda açık duranlar: bu maçın odası, lig odası, bu veritabanında olmayan bir
    // maçın odası (aynı ses sunucusunu kullanan başka kurulum) ve ilgisiz bir oda.
    const foreign = matchVoiceRoomId("00000000-0000-4000-8000-000000000000");
    // Biçimi uuid olmayan `match-…` adı da sorguyu bozmaz.
    const odd = `match-${"-".repeat(36)}`;
    const others = [LEAGUE_VOICE_ROOM_ID, foreign, "baska-oda", odd];
    for (const r of [room, ...others]) voice.active.add(r);

    // Maç bitti ama oda 15 dk daha açık: silinmez.
    expect(
      await closeEndedMatchRooms(db, voice.backend, new Date(finishedAt.getTime() + 14 * MIN)),
    ).toEqual([]);
    expect(voice.closed).toEqual([]);

    // Kapanış anı geçince silinir; lig odasına ve tanımadığı odalara dokunmaz.
    const after = new Date(finishedAt.getTime() + 15 * MIN);
    expect(await closeEndedMatchRooms(db, voice.backend, after)).toEqual([room]);
    expect(voice.closed).toEqual([room]);
    expect([...voice.active].sort()).toEqual([...others].sort());

    // Oda ses sunucusunda yokken yeniden silmeye çalışmaz.
    expect(await closeEndedMatchRooms(db, voice.backend, new Date(after.getTime() + MIN))).toEqual(
      [],
    );
    expect(voice.closed).toEqual([room]);

    // Eski token'la dönen biri odayı yeniden açarsa sonraki çalışmada yine silinir.
    voice.active.add(room);
    expect(
      await closeEndedMatchRooms(db, voice.backend, new Date(after.getTime() + 2 * MIN)),
    ).toEqual([room]);
    expect(voice.closed).toEqual([room, room]);

    // Ses sunucusu yoksa hiçbir şey yapmaz.
    expect(await closeEndedMatchRooms(db, null, after)).toEqual([]);
    voice.active.clear();
    voice.closed.length = 0;
  });

  it("dakikalık iş: ertelenen, iptal edilen ve henüz açılmamış maçın açık kalan odası silinir", async () => {
    const postponed = await addFixture(db, A.id, B.id, 5, "postponed", 6);
    const cancelled = await addFixture(db, B.id, C.id, 5, "cancelled", 6);
    // Saati ileri alınmış maç: oda açıkken girenler içeride kalmış.
    const moved = await addFixture(db, C.id, A.id, 20 * 60, "scheduled", 6);
    // Odası açık maç (20 dk sonra kilitlenmez, oynanmaz): dokunulmaz.
    const open = await addFixture(db, A.id, B.id, 14, "scheduled", 7);
    for (const f of [postponed, cancelled, moved, open]) voice.active.add(matchVoiceRoomId(f));

    // Ses sunucusu verilmezse (testler, `seed`) adım çalışmaz.
    expect((await runMatchday(db)).voiceRoomsClosed).toEqual([]);
    expect(voice.closed).toEqual([]);

    const summary = await runMatchday(db, { voice: voice.backend });
    expect(summary.failed).toEqual([]);
    expect([...summary.voiceRoomsClosed].sort()).toEqual(
      [postponed, cancelled, moved].map(matchVoiceRoomId).sort(),
    );
    expect([...voice.active]).toEqual([matchVoiceRoomId(open)]);
    voice.active.clear();
    voice.closed.length = 0;
    await db.update(fixtures).set({ status: "cancelled" }).where(eq(fixtures.id, open));
    await db.update(fixtures).set({ status: "cancelled" }).where(eq(fixtures.id, moved));
  });

  it("kesinleşmeyen (takılıp kalan) maçın odası başlama saatinden 180 dk sonra kapanır", async () => {
    // Takılıp `live` kalmış iki maç: biri 100 dk önce başlamış (oda açık), biri 200 dk önce.
    const recent = await addFixture(db, A.id, B.id, -100, "live", 8);
    const stuck = await addFixture(db, B.id, C.id, -200, "live", 8);
    const ids = (await rooms(cookieC)).map((r) => r.id);
    expect(ids).toContain(matchVoiceRoomId(recent));
    expect(ids).not.toContain(matchVoiceRoomId(stuck));
    expect((await join(matchVoiceRoomId(recent), cookieA)).statusCode).toBe(200);
    expect((await join(matchVoiceRoomId(stuck), cookieA)).statusCode).toBe(404);
    // Kesinleşmeyen maçın kapanış saati yanıtta yok (bilinmiyor); oda süresi dolunca listeden düşer.
    expect(
      (await rooms(cookieC)).find((r) => r.id === matchVoiceRoomId(recent))!.closesAt,
    ).toBeNull();

    voice.active.add(matchVoiceRoomId(recent));
    voice.active.add(matchVoiceRoomId(stuck));
    expect(await closeEndedMatchRooms(db, voice.backend, clock)).toEqual([matchVoiceRoomId(stuck)]);

    // Süre fikstür saatinden değil yayının başladığı andan sayılır (maç geç başladıysa).
    await db.insert(matches).values({
      fixtureId: stuck,
      homeScore: 0,
      awayScore: 0,
      stats: {} as never,
      lineups: {} as never,
      engineInput: {},
      positions: [],
      liveStartedAt: new Date(clock.getTime() - 30 * MIN),
    });
    expect((await rooms(cookieC)).map((r) => r.id)).toContain(matchVoiceRoomId(stuck));

    await db.delete(matches).where(eq(matches.fixtureId, stuck));
    for (const f of [recent, stuck]) {
      await db.update(fixtures).set({ status: "cancelled" }).where(eq(fixtures.id, f));
    }
    voice.active.clear();
    voice.closed.length = 0;
  });

  it("boş odaya giren telefon bildirimi için kaydedilir; oda doluysa ya da 30 dk içinde yeniden kaydedilmez", async () => {
    const start = clock;
    const notices = () =>
      db
        .select({ roomId: voiceNotices.roomId, userId: voiceNotices.userId })
        .from(voiceNotices)
        .orderBy(voiceNotices.id);
    // C önceki testte lig odasından çıkarıldı (60 dk); lig odasına B girer.
    const cookieB = await login(app, B.email);
    const userA = await userIdOf(cookieA);
    const userB = await userIdOf(cookieB);
    const userC = await userIdOf(cookieC);
    // Bir günden eski kayıt yeni kayıt yazılırken silinir.
    await db.insert(voiceNotices).values({
      roomId: LEAGUE_VOICE_ROOM_ID,
      userId: userC,
      createdAt: new Date(start.getTime() - 25 * 60 * MIN),
    });

    // Oda dolu (2 kişi): kayıt yok.
    expect((await join(LEAGUE_VOICE_ROOM_ID, cookieA)).statusCode).toBe(200);
    expect(await notices()).toHaveLength(1);

    voice.people.count = 0;
    expect((await join(LEAGUE_VOICE_ROOM_ID, cookieA)).statusCode).toBe(200);
    expect(await notices()).toEqual([{ roomId: LEAGUE_VOICE_ROOM_ID, userId: userA }]);
    // 30 dk içinde aynı odaya başkası girse de ikinci kayıt yok; başka oda ayrı sayılır.
    clock = new Date(start.getTime() + 29 * MIN);
    expect((await join(LEAGUE_VOICE_ROOM_ID, cookieB)).statusCode).toBe(200);
    const fixtureId = await addFixture(db, A.id, C.id, 10, "scheduled", 9);
    expect((await join(matchVoiceRoomId(fixtureId), cookieC)).statusCode).toBe(200);
    expect(await notices()).toEqual([
      { roomId: LEAGUE_VOICE_ROOM_ID, userId: userA },
      { roomId: matchVoiceRoomId(fixtureId), userId: userC },
    ]);
    // Süre dolunca yine.
    clock = new Date(start.getTime() + 31 * MIN);
    expect((await join(LEAGUE_VOICE_ROOM_ID, cookieB)).statusCode).toBe(200);
    expect((await notices()).at(-1)).toEqual({ roomId: LEAGUE_VOICE_ROOM_ID, userId: userB });

    voice.people.count = 2;
    clock = start;
    await db.update(fixtures).set({ status: "cancelled" }).where(eq(fixtures.id, fixtureId));
  });
});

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
import { auditLog, fixtures, matches } from "../db/schema";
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

const MIN = 60_000;

/** Sahte LiveKit: verilen token'ları ve çıkarılanları saklar, odada hep 2 kişi var. */
function fakeVoice() {
  const tokens: Parameters<VoiceBackend["token"]>[0][] = [];
  const removed: [string, string][] = [];
  const backend: VoiceBackend = {
    url: "wss://ses.test",
    async token(input) {
      tokens.push(input);
      return `jwt-${input.roomId}-${input.identity}`;
    },
    async participantCount() {
      return 2;
    },
    async remove(roomId, identity) {
      removed.push([roomId, identity]);
    },
  };
  return { backend, tokens, removed };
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

  it("maç odası: 15 dk önce açılır, iki menajer konuşur, diğerleri dinler; 24 saatten uzaksa listede yok", async () => {
    const soon = await addFixture(db, A.id, B.id, 10, "scheduled", 1);
    const later = await addFixture(db, B.id, C.id, 60, "scheduled", 2);
    const far = await addFixture(db, C.id, A.id, 3 * 24 * 60, "scheduled", 3);

    const list = await rooms(cookieC);
    const ids = list.map((r) => r.id);
    expect(ids).toContain(matchVoiceRoomId(soon));
    expect(ids).toContain(matchVoiceRoomId(later));
    expect(ids).not.toContain(matchVoiceRoomId(far));
    const open = list.find((r) => r.id === matchVoiceRoomId(soon))!;
    expect(open).toMatchObject({ kind: "match", open: true, canSpeak: false, participantCount: 2 });
    expect(list.find((r) => r.id === matchVoiceRoomId(later))).toMatchObject({
      open: false,
      participantCount: 0,
    });
    // Açık odalar önce.
    expect(list.slice(1).map((r) => r.open)).toEqual([true, false]);

    const manager = VoiceTokenSchema.parse((await join(matchVoiceRoomId(soon), cookieA)).json());
    expect(manager.canSpeak).toBe(true);
    const listener = VoiceTokenSchema.parse((await join(matchVoiceRoomId(soon), cookieC)).json());
    expect(listener.canSpeak).toBe(false);
    expect(voice.tokens.at(-1)).toMatchObject({ canSpeak: false });

    const closed = await join(matchVoiceRoomId(later), cookieA);
    expect(closed.statusCode).toBe(409);
    expect(errorCode(closed)).toBe("room_closed");
    for (const bad of [
      "oda",
      matchVoiceRoomId("00000000-0000-4000-8000-000000000000"),
      "match-x",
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
});

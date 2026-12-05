import { autoPickTactic } from "@kagz/engine";
import {
  ClubDetailSchema,
  PlayerProfileSchema,
  SECRET_PLAYER_FIELDS,
  type Attributes,
  type ClubDetail,
  type Tactic,
} from "@kagz/shared";
import { eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { LOGIN_LIMITS, LoginLimiter } from "../auth/login-limiter";
import type { Db } from "../db/client";
import { fixtures, matches, playerHistory, players, tactics } from "../db/schema";
import { runMatchday } from "../jobs/matchday";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import {
  TEST_PASSWORD,
  addFixture,
  login,
  seedTestLeague,
  testConfig,
  type TestClub,
} from "../test/league";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let B: TestClub;

describe.runIf(HAS_TEST_DB)("API (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    app = await buildApp({ db, config: testConfig });
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const get = (url: string, cookie?: string) =>
    app.inject({ method: "GET", url, headers: cookie ? { cookie } : {} });
  const put = (url: string, payload: unknown, cookie?: string) =>
    app.inject({
      method: "PUT",
      url,
      payload: payload as object,
      headers: cookie ? { cookie } : {},
    });

  /** Kulübün A takımından otomatik dizilim (geçerli bir taktik). */
  const autoTactic = async (club: TestClub): Promise<Tactic> => {
    const detail = (await get(`/api/clubs/${club.id}`)).json<ClubDetail>();
    return autoPickTactic(
      detail.players.map((p) => ({
        id: p.id,
        position: p.position,
        currentAbility: p.currentAbility,
      })),
    );
  };

  // --- Kimlik doğrulama ---

  it("giriş, oturum ve çıkış", async () => {
    const cookie = await login(app, A.email.toUpperCase());
    const me = (await get("/api/auth/me", cookie)).json();
    expect(me.user).toMatchObject({ email: A.email, clubId: A.id, role: "player" });

    const out = await app.inject({ method: "POST", url: "/api/auth/logout", headers: { cookie } });
    expect(out.statusCode).toBe(200);
    expect((await get("/api/auth/me", cookie)).json().user).toBeNull();
  });

  it("yanlış şifre 401", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: B.email, password: "yanlis-sifre-1" },
    });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe("invalid_credentials");
  });

  it("çok sayıda hatalı girişten sonra doğru şifre de 429; pencere geçince açılır", async () => {
    let now = Date.now();
    const limited = await buildApp({
      db,
      config: testConfig,
      loginLimiter: new LoginLimiter(LOGIN_LIMITS, () => now),
    });
    const attempt = (email: string, password: string) =>
      limited.inject({ method: "POST", url: "/api/auth/login", payload: { email, password } });
    for (let i = 0; i < LOGIN_LIMITS.perEmail; i++) {
      expect((await attempt(A.email, "yanlis-sifre-1")).statusCode).toBe(401);
    }
    const blocked = await attempt(A.email, TEST_PASSWORD);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().error.code).toBe("too_many_attempts");
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);
    // Başka hesap aynı IP'den hâlâ girebilir (IP sınırı daha geniş).
    expect((await attempt(B.email, TEST_PASSWORD)).statusCode).toBe(200);

    now += LOGIN_LIMITS.windowMs + 1000;
    expect((await attempt(A.email, TEST_PASSWORD)).statusCode).toBe(200);
    await limited.close();
  });

  it("IP başına sınır: farklı e-postalarla deneme de durdurulur", async () => {
    const limited = await buildApp({ db, config: testConfig, loginLimiter: new LoginLimiter() });
    for (let i = 0; i < LOGIN_LIMITS.perIp; i++) {
      const res = await limited.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: { email: `yok${i}@test.local`, password: "yanlis-sifre-1" },
      });
      expect(res.statusCode).toBe(401);
    }
    const res = await limited.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: A.email, password: TEST_PASSWORD },
    });
    expect(res.statusCode).toBe(429);
    await limited.close();
  });

  // --- Kulüp ve kadro ---

  it("kulüp listesi ve kadro: yalnızca A takım, gizli değer yok", async () => {
    const list = (await get("/api/clubs")).json();
    expect(list.map((c: { id: string }) => c.id).sort()).toEqual([A.id, B.id].sort());

    const res = await get(`/api/clubs/${A.id}`);
    expect(res.statusCode).toBe(200);
    const detail = ClubDetailSchema.parse(res.json());
    expect(detail.players.map((p) => p.id).sort()).toEqual([...A.first].sort());
    for (const secret of SECRET_PLAYER_FIELDS) expect(res.body).not.toContain(`"${secret}"`);

    expect((await get("/api/clubs/00000000-0000-4000-8000-000000000000")).statusCode).toBe(404);
  });

  // --- Taktik ---

  it("taktik yalnızca kulübün sahibine açık", async () => {
    expect((await get(`/api/clubs/${A.id}/tactic`)).statusCode).toBe(401);
    const cookie = await login(app, B.email);
    expect((await get(`/api/clubs/${A.id}/tactic`, cookie)).statusCode).toBe(403);
    expect((await put(`/api/clubs/${A.id}/tactic`, await autoTactic(A), cookie)).statusCode).toBe(
      403,
    );
  });

  describe("taktik kaydetme ve kilit", () => {
    beforeEach(async () => {
      await db.delete(fixtures);
    });

    it("geçerli taktik kaydedilir ve okunur", async () => {
      const cookie = await login(app, A.email);
      const tactic = await autoTactic(A);
      const saved = await put(`/api/clubs/${A.id}/tactic`, tactic, cookie);
      expect(saved.statusCode).toBe(200);
      const read = (await get(`/api/clubs/${A.id}/tactic`, cookie)).json();
      expect(read.tactic.tactic).toEqual(tactic);
    });

    it("A takımda olmayan oyuncu (PAF, başka kulüp) reddedilir", async () => {
      const cookie = await login(app, A.email);
      const tactic = await autoTactic(A);
      for (const intruder of [A.paf, B.first[0]!]) {
        const bad = {
          ...tactic,
          lineup: tactic.lineup.map((s, i) => (i === 5 ? { ...s, playerId: intruder } : s)),
        };
        const res = await put(`/api/clubs/${A.id}/tactic`, bad, cookie);
        expect(res.statusCode).toBe(400);
        expect(res.json().error.details.playerIds).toEqual([intruder]);
      }
    });

    it("maça 1 saatten az kala kilitli (409); daha erken açık", async () => {
      const cookie = await login(app, A.email);
      const tactic = await autoTactic(A);
      await addFixture(db, A.id, B.id, 180);
      expect((await put(`/api/clubs/${A.id}/tactic`, tactic, cookie)).statusCode).toBe(200);

      await db.delete(fixtures);
      const fixtureId = await addFixture(db, B.id, A.id, 30);
      const res = await put(`/api/clubs/${A.id}/tactic`, tactic, cookie);
      expect(res.statusCode).toBe(409);
      expect(res.json().error).toMatchObject({ code: "tactic_locked", details: { fixtureId } });
      // Okuma kilitte de açık.
      expect((await get(`/api/clubs/${A.id}/tactic`, cookie)).statusCode).toBe(200);
    });

    it("maç saati geçmiş ama oynanmamış maç ve `locked` durumu kilitli", async () => {
      const cookie = await login(app, A.email);
      const tactic = await autoTactic(A);
      await addFixture(db, A.id, B.id, -10);
      expect((await put(`/api/clubs/${A.id}/tactic`, tactic, cookie)).statusCode).toBe(409);

      await db.delete(fixtures);
      await addFixture(db, A.id, B.id, 300, "locked");
      expect((await put(`/api/clubs/${A.id}/tactic`, tactic, cookie)).statusCode).toBe(409);
    });

    it("oynanmış ya da ertelenmiş maç kilitlemez; sıradaki maç belirler", async () => {
      const cookie = await login(app, A.email);
      const tactic = await autoTactic(A);
      await addFixture(db, A.id, B.id, -120, "played", 1);
      await addFixture(db, B.id, A.id, 20, "postponed", 2);
      await addFixture(db, A.id, B.id, 600, "scheduled", 3);
      expect((await put(`/api/clubs/${A.id}/tactic`, tactic, cookie)).statusCode).toBe(200);
    });

    it("kilit süresi ayardan okunur", async () => {
      const cookie = await login(app, A.email);
      const tactic = await autoTactic(A);
      await addFixture(db, A.id, B.id, 90);
      expect((await put(`/api/clubs/${A.id}/tactic`, tactic, cookie)).statusCode).toBe(200);
      await db.execute(
        sql`insert into settings (key, value) values ('league.tacticLockMinutes', '120'::jsonb)`,
      );
      expect((await put(`/api/clubs/${A.id}/tactic`, tactic, cookie)).statusCode).toBe(409);
      await db.execute(sql`delete from settings where key = 'league.tacticLockMinutes'`);
    });
  });

  // --- Maç günü: son taktik ---

  it("maç günü son kaydedilen taktiği oynar; kadrodan çıkan oyuncunun yeri doldurulur", async () => {
    await db.delete(fixtures);
    const cookie = await login(app, A.email);
    const tactic = await autoTactic(A);
    const custom: Tactic = {
      ...tactic,
      instructions: { ...tactic.instructions, pressing: 5, width: 1 },
    };
    expect((await put(`/api/clubs/${A.id}/tactic`, custom, cookie)).statusCode).toBe(200);
    // Kayıttan sonra bir ilk 11 oyuncusu PAF'a iner (kilitten önce, kadro değişti).
    const moved = custom.lineup[6]!.playerId;
    await db.update(players).set({ squad: "paf" }).where(eq(players.id, moved));

    const fixtureId = await addFixture(db, A.id, B.id, -1);
    const summary = await runMatchday(db);
    expect(summary.played.map((p) => p.fixtureId)).toEqual([fixtureId]);
    const [match] = await db
      .select({ input: matches.engineInput, lineups: matches.lineups })
      .from(matches)
      .where(eq(matches.fixtureId, fixtureId));
    const home = (match!.input as { home: { tactic: Tactic } }).home.tactic;
    expect(home.formation).toBe(custom.formation);
    expect(home.instructions).toEqual(custom.instructions);
    expect(home.lineup.map((s) => s.playerId)).not.toContain(moved);
    expect(match!.lineups.home.map((l) => l.playerId)).not.toContain(moved);
    // Diğer 10 yuva aynı.
    expect(home.lineup.filter((s) => s.slot !== 6)).toEqual(
      custom.lineup.filter((s) => s.slot !== 6),
    );

    await db.update(players).set({ squad: "first" }).where(eq(players.id, moved));
    await db.delete(tactics);
  });

  // --- Oyuncu profili ---

  it("oyuncu profili: girişli kullanıcıya açık, gizli değer yok, sezon sezon MY", async () => {
    const playerId = A.first[3]!;
    expect((await get(`/api/players/${playerId}`)).statusCode).toBe(401);
    const cookie = await login(app, B.email);

    // 2. sezondayız; 1. sezonun son haftası 34.
    await db.delete(fixtures);
    await addFixture(db, A.id, B.id, 600);
    await db.execute(sql`update fixtures set season = 2`);
    const [{ attributes }] = (await db
      .select({ attributes: players.attributes })
      .from(players)
      .where(eq(players.id, playerId))) as [{ attributes: Attributes }];
    await db.insert(playerHistory).values([
      { playerId, season: 1, week: 10, currentAbility: 40, attributes },
      { playerId, season: 1, week: 34, currentAbility: 44, attributes },
    ]);

    const res = await get(`/api/players/${playerId}`, cookie);
    expect(res.statusCode).toBe(200);
    const profile = PlayerProfileSchema.parse(res.json());
    expect(profile.player.id).toBe(playerId);
    expect(profile.history).toEqual([
      { season: 1, age: profile.player.age - 1, currentAbility: 44 },
      { season: 2, age: profile.player.age, currentAbility: profile.player.currentAbility },
    ]);
    for (const secret of SECRET_PLAYER_FIELDS) expect(res.body).not.toContain(`"${secret}"`);

    expect(
      (await get("/api/players/00000000-0000-4000-8000-000000000000", cookie)).statusCode,
    ).toBe(404);
  });
});

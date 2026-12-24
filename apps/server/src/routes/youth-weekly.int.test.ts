import { YouthProspectsSchema, YouthSquadSchema, YOUTH_SQUAD_MAX } from "@kagz/shared";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { clubs, fixtures, players, scouts, settings, youthProspects } from "../db/schema";
import { startSeason } from "../league/service";
import { youthIntake } from "../league/youth";
import { runYouthWeek } from "../league/youth-weekly";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { login, seedTestLeague, testConfig, type TestClub } from "../test/league";

const DAY = 86_400_000;
const inDays = (d: number) => new Date(Date.now() + d * DAY).toISOString().slice(0, 10);

/** GAME_DESIGN › PAF takım ve altyapı › Haftalık geliş. */
describe.runIf(HAS_TEST_DB)("PAF'ın haftalık gelişi (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let cookieA: string;
  let cookieB: string;
  let botId: string;
  const now = new Date();

  const call = (method: "GET" | "POST", url: string, cookie: string, payload?: object) =>
    app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
  const paf = (clubId: string) =>
    db
      .select()
      .from(players)
      .where(and(eq(players.clubId, clubId), eq(players.squad, "paf")));
  const row = async (id: string) => (await db.select().from(players).where(eq(players.id, id)))[0];
  const list = async () => {
    const res = await call("GET", `/api/clubs/${A.id}/youth/prospects`, cookieA);
    expect(res.statusCode).toBe(200);
    return YouthProspectsSchema.parse(res.json());
  };
  const accept = (prospectId: string, releasePlayerId: string | null = null, cookie = cookieA) =>
    call("POST", `/api/clubs/${A.id}/youth/prospects/${prospectId}`, cookie, { releasePlayerId });
  const errorCode = (res: { json: () => unknown }) =>
    (res.json() as { error: { code: string } }).error.code;
  /** Lig haftasının bütün maçları biter: yeni hafta. */
  const finishRound = (round: number) =>
    db.update(fixtures).set({ status: "played" }).where(eq(fixtures.round, round));

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    await db.insert(settings).values({ key: "league.teams", value: 4 });
    app = await buildApp({ db, config: testConfig });
    cookieA = await login(app, A.email);
    cookieB = await login(app, B.email);
    await startSeason(db, { startsOn: inDays(10), actor: null });
    botId = (await db.select().from(clubs).where(eq(clubs.isBot, true)))[0]!.id;
    // A'nın avcısı var (yetenek 15: haftada 4 öneri), B'nin yok.
    await db.insert(scouts).values({
      clubId: A.id,
      firstName: "Test",
      lastName: "Avcı",
      age: 40,
      ability: 15,
      contractUntilSeason: 3,
    });
  });
  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("başlangıç kadrosunun kurulduğu hafta geliş olmaz", async () => {
    expect(await runYouthWeek(db, now)).toBe(0);
    expect(await paf(A.id)).toHaveLength(12);
    expect(await list()).toMatchObject({ prospects: [], hasScout: true });
  });

  it("hafta bitince eksik kadro 15'e dolar; öneri yalnızca avcısı olan kulübe gelir", async () => {
    // Kullanıcının durumu: PAF'ta 4 kişi.
    for (const p of (await paf(A.id)).slice(4))
      await db.delete(players).where(eq(players.id, p.id));
    await finishRound(1);
    // Aynı anda iki çalışma bile çift oyuncu üretmez.
    const ran = await Promise.all([runYouthWeek(db, now), runYouthWeek(db, now)]);
    expect(ran[0]! + ran[1]!).toBe(4);
    expect(await runYouthWeek(db, now)).toBe(0);

    for (const id of [A.id, B.id, botId]) {
      const squad = await paf(id);
      expect(squad).toHaveLength(YOUTH_SQUAD_MAX);
      const fillers = squad.filter((p) => p.youthFiller);
      expect(fillers).toHaveLength(id === A.id ? 11 : 3);
      expect(fillers.every((p) => p.potential <= 65 && p.age <= 17)).toBe(true);
    }
    const all = await db.select().from(youthProspects);
    expect(all).toHaveLength(4);
    expect(all.every((p) => p.clubId === A.id)).toBe(true);
  });

  it("öneriler yalnızca sahibine görünür ve gizli değer taşımaz", async () => {
    const res = await call("GET", `/api/clubs/${A.id}/youth/prospects`, cookieA);
    expect(res.body).not.toMatch(/"potential"|growthRate|agingProfile|rangeSeed|attributeProgress/);
    expect((await list()).prospects).toHaveLength(4);
    const other = await call("GET", `/api/clubs/${A.id}/youth/prospects`, cookieB);
    expect(other.statusCode).toBe(403);
    const [first] = (await list()).prospects;
    expect((await accept(first!.player.id, null, cookieB)).statusCode).toBe(403);
  });

  it("dolu kadroda yerine gidecek seçilir; aynı hafta hepsi alınabilir", async () => {
    const { prospects } = await list();
    const full = await accept(prospects[0]!.player.id);
    expect(full.statusCode).toBe(409);
    expect(errorCode(full)).toBe("youth_full");
    // Reddedilen istek öneriyi düşürmez; başkasının oyuncusu bırakılamaz.
    expect((await list()).prospects).toHaveLength(4);
    expect((await accept(prospects[0]!.player.id, B.paf)).statusCode).toBe(404);
    expect((await list()).prospects).toHaveLength(4);

    for (const { player } of prospects) {
      const leaving = (await paf(A.id)).find((p) => p.youthFiller)!;
      const res = await accept(player.id, leaving.id);
      expect(res.statusCode).toBe(200);
      const squad = YouthSquadSchema.parse(res.json());
      expect(squad.players).toHaveLength(YOUTH_SQUAD_MAX);
      const joined = squad.players.find((y) => y.player.id === player.id)!;
      expect(joined).toMatchObject({ isWeekly: true, isFiller: false, isNew: true });
      // Ekranda görülen genç aynen gelir (potansiyel aralığı ve özellikleri dahil).
      expect(joined.player.potentialRange).toEqual(player.potentialRange);
      expect(joined.player.attributes).toEqual(player.attributes);
      expect(await row(leaving.id)).toMatchObject({ clubId: null, retiredSeason: 1 });
    }
    expect((await list()).prospects).toEqual([]);
    const gone = await accept(prospects[0]!.player.id);
    expect(gone.statusCode).toBe(404);
    expect(errorCode(gone)).toBe("prospect_not_found");
  });

  it("yer varsa kimse bırakılmaz; haftalık genç lige satılamaz ve havuza düşmez", async () => {
    const weekly = (await paf(A.id)).filter((p) => p.youthWeekly);
    const release = await call(
      "POST",
      `/api/clubs/${A.id}/players/${weekly[0]!.id}/release`,
      cookieA,
    );
    expect(release.statusCode).toBe(200);
    expect(await row(weekly[0]!.id)).toMatchObject({ clubId: null, retiredSeason: 1 });

    await db.update(players).set({ squad: "first" }).where(eq(players.id, weekly[1]!.id));
    const sale = await call("POST", `/api/clubs/${A.id}/players/${weekly[1]!.id}/sale`, cookieA);
    expect(errorCode(sale)).toBe("youth_weekly");

    // Yeni hafta: eksik iki kişi dolar, dolu kadroya da öneri gelir.
    await finishRound(2);
    await runYouthWeek(db, now);
    expect(await paf(A.id)).toHaveLength(YOUTH_SQUAD_MAX);
    const { prospects } = await list();
    expect(prospects).toHaveLength(4);
    const spare = (await paf(A.id)).filter((p) => p.youthFiller);
    await db.delete(players).where(eq(players.id, spare[0]!.id));
    const kept = spare[1]!;
    expect((await accept(prospects[0]!.player.id, kept.id)).statusCode).toBe(200);
    expect((await row(kept.id))!.clubId).toBe(A.id);
  });

  it("alınmayan öneriler sonraki hafta düşer; sezonlukta sığmayanlar listede bekler", async () => {
    const before = (await list()).prospects.map((p) => p.player.id);
    expect(before).toHaveLength(3);
    await finishRound(3);
    await runYouthWeek(db, now);
    const after = (await list()).prospects.map((p) => p.player.id);
    expect(after).toHaveLength(4);
    expect(after.some((id) => before.includes(id))).toBe(false);

    // Kadroda dolgu yok: sezonluk gelişte avcının 3 genci (altyapı 1) kadroya sığmaz.
    await db.update(players).set({ youthFiller: false }).where(eq(players.squad, "paf"));
    await youthIntake(db, 2, now);
    expect(await paf(A.id)).toHaveLength(YOUTH_SQUAD_MAX);
    const { prospects } = await list();
    expect(prospects.filter((p) => p.fromSeasonIntake)).toHaveLength(3);
    // Bot kulübün sığmayan gençleri listeye yazılmaz.
    const bots = await db.select().from(youthProspects).where(eq(youthProspects.clubId, botId));
    expect(bots).toEqual([]);

    // Sezonluk genç satış kilidi taşımaz.
    const leaving = (await paf(A.id))[0]!;
    const seasonal = prospects.find((p) => p.fromSeasonIntake)!.player.id;
    expect((await accept(seasonal, leaving.id)).statusCode).toBe(200);
    expect(await row(seasonal)).toMatchObject({ youthWeekly: false, youthFiller: false });
  });

  it("sezon dışında 7 günde bir yenilenir", async () => {
    await db.update(fixtures).set({ status: "played" });
    await runYouthWeek(db, now);
    expect(await runYouthWeek(db, new Date(now.getTime() + 6 * DAY))).toBe(0);
    expect(await runYouthWeek(db, new Date(now.getTime() + 7 * DAY))).toBe(4);
  });
});

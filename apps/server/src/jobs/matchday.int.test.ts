import { createHash } from "node:crypto";
import {
  DEFAULT_ENGINE_CONFIG,
  ENGINE_VERSION,
  autoPickTactic,
  replayVerification,
} from "@kagz/engine";
import {
  shotPowers,
  MatchVerificationSchema,
  SECRET_PLAYER_FIELDS,
  visibleAttributes,
  type Fixture,
  type MatchDetail,
  type Tactic,
} from "@kagz/shared";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { fixtures, matchInputs, matches, players, tactics } from "../db/schema";
import { hashMatchInput } from "../domain/match-input";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { runMatchday } from "./matchday";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let B: TestClub;
let C: TestClub;
let D: TestClub;

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
const inMinutes = (m: number) => new Date(Date.now() + m * 60_000);

describe.runIf(HAS_TEST_DB)("maç günü işi (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C, D] = (await seedTestLeague(db, 4)) as [TestClub, TestClub, TestClub, TestClub];
    app = await buildApp({ db, config: testConfig });
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  beforeEach(async () => {
    await db.delete(fixtures);
    await db.delete(tactics);
  });

  const get = (url: string) => app.inject({ method: "GET", url });
  const fixtureRow = async (id: string) =>
    (await db.select().from(fixtures).where(eq(fixtures.id, id)))[0]!;
  const lockedInput = async (id: string) =>
    (await db.select().from(matchInputs).where(eq(matchInputs.fixtureId, id)))[0]?.input;
  /** Kulübün A takımından otomatik dizilim; talimatlar verilebilir. */
  const saveTactic = async (club: TestClub, pressing: number): Promise<Tactic> => {
    const squad = await db
      .select({
        id: players.id,
        position: players.position,
        currentAbility: players.currentAbility,
      })
      .from(players)
      .where(and(eq(players.clubId, club.id), eq(players.squad, "first")));
    const auto = autoPickTactic(squad);
    const tactic = { ...auto, instructions: { ...auto.instructions, pressing } };
    await db
      .insert(tactics)
      .values({ clubId: club.id, tactic })
      .onConflictDoUpdate({ target: tactics.clubId, set: { tactic } });
    return tactic;
  };

  it("kilit anı gelen maç kilitlenir, girdi özeti yayımlanır; saati gelmeden oynanmaz", async () => {
    const soon = await addFixture(db, A.id, B.id, 30);
    const later = await addFixture(db, C.id, D.id, 120, "scheduled", 2);

    const summary = await runMatchday(db);
    expect(summary).toMatchObject({
      locked: [soon],
      started: [],
      played: [],
      developed: [],
      skipped: 0,
      failed: [],
    });

    const row = await fixtureRow(soon);
    const input = await lockedInput(soon);
    expect(row.status).toBe("locked");
    expect(input).toBeDefined();
    expect(row.inputHash).toBe(hashMatchInput(row.seed, input!));
    expect(input!.home.players).toHaveLength(20);
    expect(input!.home.tactic.lineup).toHaveLength(11);
    expect(await fixtureRow(later)).toMatchObject({ status: "scheduled", inputHash: null });
    expect(await lockedInput(later)).toBeUndefined();

    // Özet herkese açık; seed ve girdi gizli.
    const list = await get("/api/fixtures");
    const published = list.json<Fixture[]>();
    expect(published.find((f) => f.id === soon)).toMatchObject({
      status: "locked",
      inputHash: row.inputHash,
    });
    expect(published.find((f) => f.id === later)!.inputHash).toBeNull();
    expect(list.body).not.toContain(row.seed);
    const hidden = await get(`/api/matches/${soon}/verification`);
    expect(hidden.statusCode).toBe(409);
    expect(hidden.json().error.code).toBe("match_not_played");
    expect((await get(`/api/matches/${soon}`)).json<MatchDetail>().seed).toBeNull();

    // Yeniden çalışınca hiçbir şey değişmez.
    expect(await runMatchday(db)).toMatchObject({
      locked: [],
      started: [],
      played: [],
      developed: [],
      skipped: 0,
      failed: [],
    });
    expect((await fixtureRow(soon)).inputHash).toBe(row.inputHash);
  });

  it("maç dondurulan girdiyle oynanır: kilitten sonraki taktik, kadro ve ayar değişikliği yansımaz", async () => {
    const tactic = await saveTactic(A, 5);
    const id = await addFixture(db, A.id, B.id, 30);
    expect((await runMatchday(db)).locked).toEqual([id]);

    // Kilitten sonra: taktik değişir, bir ilk 11 oyuncusu PAF'a iner, ev sahibi avantajı değişir.
    await saveTactic(A, 1);
    const moved = tactic.lineup[5]!.playerId;
    await db.update(players).set({ squad: "paf" }).where(eq(players.id, moved));
    await db.execute(
      sql`insert into settings (key, value) values ('engine.homeAdvantage', '0.09'::jsonb)`,
    );

    const summary = await runMatchday(db, { now: inMinutes(31) });
    expect(summary.played.map((p) => p.fixtureId)).toEqual([id]);
    expect(summary.failed).toEqual([]);

    const [match] = await db.select().from(matches).where(eq(matches.fixtureId, id));
    const used = match!.engineInput as unknown as {
      home: { tactic: Tactic };
      config: { homeAdvantage: number };
    };
    expect(used.home.tactic.instructions.pressing).toBe(5);
    expect(used.home.tactic.lineup.map((s) => s.playerId)).toContain(moved);
    expect(match!.lineups.home.map((l) => l.playerId)).toContain(moved);
    expect(used.config.homeAdvantage).toBe(0.015);
    expect((await fixtureRow(id)).status).toBe("played");

    await db.update(players).set({ squad: "first" }).where(eq(players.id, moved));
    await db.execute(sql`delete from settings where key = 'engine.homeAdvantage'`);
  });

  it("doğrulama paketi: özetler tutar, yeniden oynatma aynı sonucu verir, gizli değer yok", async () => {
    await saveTactic(B, 4);
    // Ara puanlar (GAME_DESIGN › Ara puanlar): ev sahibinin oyuncularında kayıtlı ilerleme var.
    await db
      .update(players)
      .set({ attributeProgress: { passing: 0.45, pace: 0.999, reflexes: 0.2, vision: 0.19 } })
      .where(eq(players.clubId, A.id));
    const id = await addFixture(db, A.id, B.id, 30);
    await runMatchday(db);
    const committed = (await get("/api/fixtures")).json<Fixture[]>().find((f) => f.id === id)!;
    await runMatchday(db, { now: inMinutes(31) });

    const res = await get(`/api/matches/${id}/verification`);
    expect(res.statusCode).toBe(200);
    const packet = MatchVerificationSchema.parse(res.json());
    // Maçtan önce yayımlanan iki özet, açıklanan seed ve girdiyle yeniden hesaplanabilir.
    expect(packet.seedHash).toBe(committed.seedHash);
    expect(packet.inputHash).toBe(committed.inputHash);
    expect(sha256(packet.seed)).toBe(packet.seedHash);
    expect(hashMatchInput(packet.seed, packet.input)).toBe(packet.inputHash);
    expect(packet.engineVersion).toBe(ENGINE_VERSION);
    expect(packet.input.away.tactic.instructions.pressing).toBe(4);

    // Yeniden oynatma: aynı skor ve istatistikler.
    const detail = (await get(`/api/matches/${id}`)).json<MatchDetail>();
    expect(detail.seed).toBe(packet.seed);
    expect(packet.score).toEqual(detail.fixture.score);
    // Şut hızı gösterimi: vuruş gücü yalnızca maç kadrosu için, girdideki açık özelliklerden.
    const squad = [...detail.lineups!.home, ...detail.lineups!.away].map((p) => p.playerId);
    const powers = shotPowers([...packet.input.home.players, ...packet.input.away.players]);
    expect(detail.shotPowers).toMatchObject(
      Object.fromEntries(squad.map((id) => [id, powers[id]])),
    );
    expect(replayVerification(packet)).toMatchObject({ ok: true, sameEngineVersion: true });
    expect(replayVerification({ ...packet, seed: `${packet.seed}x` }).ok).toBe(false);

    // Vuruş tipi (GAME_DESIGN › Vuruş tipi): oranlar girdiyle dondurulur, her şut olayında tip var.
    // Gol ortalamasını düşüren deneysel karar yolu gerçek maçlarda kapalıdır.
    expect(packet.input.config.tacticalMovement).toBeUndefined();
    expect(packet.input.config.aerialShots).toEqual(DEFAULT_ENGINE_CONFIG.aerialShots);
    // Kaptan ve kişilik (GAME_DESIGN › Vurucular ve kaptan, Kişilik maçta): ayarlar ve her
    // oyuncunun kişiliği girdiyle dondurulur; sıradan lig maçı büyük maç değildir (hırslı artısı 0).
    expect(packet.input.config.captainMaxRelief).toBe(1);
    expect(packet.input.config.personality).toEqual({ ambitiousBonus: 0, lazyLateDrain: 0.15 });
    const kinds = new Map(
      (await db.select({ id: players.id, personality: players.personality }).from(players)).map(
        (r) => [r.id, r.personality],
      ),
    );
    for (const p of [...packet.input.home.players, ...packet.input.away.players]) {
      expect(p.personality).toBe(kinds.get(p.id));
    }
    // Ara puan maçta sayılır: girdideki özellik ekranda görünen değerdir (tam puan + ara puan);
    // ham ilerleme girdide yoktur.
    const rows = new Map((await db.select().from(players)).map((r) => [r.id, r]));
    let stepped = 0;
    for (const p of [...packet.input.home.players, ...packet.input.away.players]) {
      const row = rows.get(p.id)!;
      expect(p.attributes).toEqual(visibleAttributes(row.attributes, row.attributeProgress));
      if (row.clubId !== A.id) continue;
      if (row.attributes.technical.passing < 20) {
        expect(p.attributes.technical.passing).toBe(row.attributes.technical.passing + 0.4);
        stepped++;
      }
      // Adımı dolmamış ilerleme (0,19) görünmez.
      expect(p.attributes.mental.vision).toBe(row.attributes.mental.vision);
    }
    expect(stepped).toBeGreaterThan(0);
    const shots = detail.events.filter((e) => e.type === "shot");
    expect(shots.length).toBeGreaterThan(0);
    for (const e of shots) expect(e.shotKind).toBeDefined();
    expect(detail.events.some((e) => e.type !== "shot" && e.shotKind !== undefined)).toBe(false);

    for (const secret of SECRET_PLAYER_FIELDS) expect(res.body).not.toContain(`"${secret}"`);
    expect(
      (await get("/api/matches/00000000-0000-4000-8000-000000000000/verification")).statusCode,
    ).toBe(404);
  });

  it("kaptan ve kişilik ayarları kilit anındaki değerleriyle girdiye yazılır", async () => {
    await db.execute(
      sql`insert into settings (key, value) values
        ('engine.captain.maxRelief', '0.2'::jsonb),
        ('engine.personality.lazyLateDrain', '0.3'::jsonb),
        ('engine.personality.ambitiousBigMatch', '1'::jsonb)`,
    );
    const id = await addFixture(db, A.id, B.id, 30);
    expect((await runMatchday(db)).locked).toEqual([id]);
    await db.execute(
      sql`delete from settings where key in
        ('engine.captain.maxRelief', 'engine.personality.lazyLateDrain', 'engine.personality.ambitiousBigMatch')`,
    );
    const [row] = await db.select().from(matchInputs).where(eq(matchInputs.fixtureId, id));
    // Sıradan lig maçı büyük maç değil: hırslı artısı ayar ne olursa olsun 0 yazılır.
    expect(row!.input.config).toMatchObject({
      captainMaxRelief: 0.2,
      personality: { ambitiousBonus: 0, lazyLateDrain: 0.3 },
    });
    const summary = await runMatchday(db, { now: inMinutes(31) });
    expect(summary.played.map((p) => p.fixtureId)).toEqual([id]);
    expect(summary.failed).toEqual([]);
  });

  it("geciken maç tek çalışmada kilitlenip oynatılır (sunucu kapalı kaldıysa telafi)", async () => {
    const id = await addFixture(db, A.id, B.id, -5);
    const summary = await runMatchday(db);
    expect(summary.locked).toEqual([id]);
    expect(summary.played.map((p) => p.fixtureId)).toEqual([id]);
    const row = await fixtureRow(id);
    expect(row.status).toBe("played");
    expect(row.inputHash).toBe(hashMatchInput(row.seed, (await lockedInput(id))!));
  });

  it("tarihe bakmadan haftaya göre oynatma (seed --play)", async () => {
    const first = await addFixture(db, A.id, B.id, 5000, "scheduled", 1);
    const second = await addFixture(db, C.id, D.id, 9000, "scheduled", 2);
    const summary = await runMatchday(db, { upToRound: 1 });
    expect(summary.played.map((p) => p.fixtureId)).toEqual([first]);
    expect((await fixtureRow(second)).status).toBe("scheduled");
  });

  it("bir maçtaki hata diğerlerini durdurmaz; sorun düzelince maç oynanır", async () => {
    const ok = await addFixture(db, A.id, B.id, -5);
    const broken = await addFixture(db, C.id, D.id, -5);
    // C'nin oyuncusu kalmaz (PAF dahil): 11 kişi çıkaramaz.
    const squad = [...C.first, C.paf];
    await db.update(players).set({ clubId: null }).where(inArray(players.id, squad));

    const summary = await runMatchday(db);
    expect(summary.played.map((p) => p.fixtureId)).toEqual([ok]);
    expect(summary.failed).toHaveLength(1);
    expect(summary.failed[0]).toMatchObject({ fixtureId: broken, step: "lock" });
    expect(summary.failed[0]!.error).toContain("11 oyuncusu yok");
    expect(await fixtureRow(broken)).toMatchObject({ status: "scheduled", inputHash: null });

    await db.update(players).set({ clubId: C.id }).where(inArray(players.id, squad));
    const retry = await runMatchday(db);
    expect(retry.played.map((p) => p.fixtureId)).toEqual([broken]);
    expect(retry.failed).toEqual([]);
  });

  it("kilitten sonra girdi değiştirilirse özet tutmaz ve maç oynanmaz", async () => {
    const id = await addFixture(db, A.id, B.id, 30);
    await runMatchday(db);
    await db.execute(
      sql`update match_inputs set input = jsonb_set(input, '{home,tactic,instructions,pressing}', '5') where fixture_id = ${id}`,
    );
    const summary = await runMatchday(db, { now: inMinutes(31) });
    expect(summary.played).toEqual([]);
    expect(summary.failed).toHaveLength(1);
    expect(summary.failed[0]).toMatchObject({ fixtureId: id, step: "play" });
    expect(summary.failed[0]!.error).toContain("Girdi özeti uyuşmuyor");
    expect((await fixtureRow(id)).status).toBe("locked");
    expect(await db.select().from(matches).where(eq(matches.fixtureId, id))).toHaveLength(0);
  });
});

import { autoPickTactic } from "@kagz/engine";
import { PlayerPublicSchema, TacticSchema } from "@kagz/shared";
import { and, eq, isNotNull, isNull, ne, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  auditLog,
  budgetTransactions,
  clubs,
  developmentDays,
  fixtures,
  playerHistory,
  players,
  seasons,
  settings,
  tactics,
} from "../db/schema";
import { runMatchday } from "../jobs/matchday";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { divisionTable } from "./divisions";
import { runSeasonEnd } from "./season-end";
import { startSeason } from "./service";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let B: TestClub;
let adminCookie: string;

type Row = typeof players.$inferSelect;
const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
const row = async (id: string): Promise<Row> =>
  (await db.select().from(players).where(eq(players.id, id)))[0]!;
const firstTeam = (clubId: string) =>
  db
    .select()
    .from(players)
    .where(and(eq(players.clubId, clubId), eq(players.squad, "first")));
const finishSeason = (season: number) =>
  db.update(fixtures).set({ status: "played" }).where(eq(fixtures.season, season));
/**
 * Bu dosya yaşlanma ve emekliliği sınar: sözleşmeler uzun tutulur ki sezon sonunda sözleşmesi
 * biten oyuncuların serbest kalması (ayrı testte: contracts.int.test.ts) sayımlara karışmasın.
 */
const longContracts = () =>
  db.update(players).set({ contractUntilSeason: 99 }).where(isNotNull(players.clubId));

/** Test oyuncuları (hepsi A kulübünden, yaşları ve profilleri sabitlenir). */
let veteran: string; // 35 yaşında: sezon sonunda bırakacağını açıklar
let old: string; // 34 yaşında saha oyuncusu: hızlı fiziksel düşüş
let young: string; // 22 yaşında: yaşlanmaz
let keeper: string; // 34 yaşında kaleci: 3 yaş geç yaşlanır
let leaving: string; // bu sezon sonunda bırakacağını açıklamış, ilk 11'de
let bot: { id: string; name: string };
let botLeaving: Row;
let before: Map<string, Row>;

describe.runIf(HAS_TEST_DB)("sezon sonu: yaşlanma ve emeklilik (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
    // Küçük lig (3 kulüp + 1 bot): sezon 6 hafta, testler hızlı kalsın. Duyuru zarı kesinleşir.
    await db.insert(settings).values([
      { key: "league.teams", value: 4 },
      { key: "retirement.baseChance", value: 1 },
      { key: "retirement.maxChance", value: 1 },
      // Transfer dönemleri kapalı: havuzdaki oyuncular bu dosyanın sayımlarına karışmasın.
      { key: "auction.enabled", value: false },
    ]);
    app = await buildApp({ db, config: testConfig });
    adminCookie = await login(app, await addAdmin(db));

    const squad = await firstTeam(A.id);
    const tactic = autoPickTactic(
      squad.map((p) => ({ id: p.id, position: p.position, currentAbility: p.currentAbility })),
    );
    await db.insert(tactics).values({ clubId: A.id, tactic });
    const lineup = tactic.lineup.map((s) => s.playerId);
    keeper = squad.find((p) => p.position === "GK" && lineup.includes(p.id))!.id;
    const outfield = squad.filter((p) => p.position !== "GK");
    leaving = outfield.find((p) => lineup.includes(p.id))!.id;
    [veteran, old, young] = outfield.filter((p) => p.id !== leaving).map((p) => p.id) as [
      string,
      string,
      string,
    ];
    const set = (id: string, values: Partial<Row>) =>
      db
        .update(players)
        .set({ agingProfile: "normal", ...values })
        .where(eq(players.id, id));
    await set(veteran, { age: 35 });
    await set(old, { age: 34 });
    await set(young, { age: 22 });
    await set(keeper, { age: 34 });
    await set(leaving, { age: 37, retiresAfterSeason: 1 });
    // Diğer herkes genç: duyuru yalnızca seçtiğimiz oyunculardan gelsin. PAF oyuncularına
    // dokunulmaz (21'i geçen PAF oyuncusu sezon sonunda A takıma alınır, sayımlara karışır).
    await db
      .update(players)
      .set({ age: 24 })
      .where(
        sql`${players.squad} = 'first' and ${players.id} not in (${veteran}, ${old}, ${young}, ${keeper}, ${leaving})`,
      );
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("sezon başlar; maçlar bitmeden sezon kapanmaz", async () => {
    const started = await startSeason(db, { startsOn: inDays(2), actor: null });
    await longContracts();
    expect(started).toMatchObject({ season: 1, fixtureCount: 12 });
    expect(started.botsCreated).toHaveLength(1);
    const [botClub] = await db.select().from(clubs).where(eq(clubs.isBot, true));
    bot = { id: botClub!.id, name: botClub!.name };
    // Bot kulübün bir oyuncusu bu sezon sonunda bırakıyor; kayıtlardaki en iyi dönemi bugünden iyi.
    const botSquad = await firstTeam(bot.id);
    await db
      .update(players)
      .set({ age: 24 })
      .where(and(eq(players.clubId, bot.id), eq(players.squad, "first")));
    const target = botSquad.find((p) => p.position !== "GK")!;
    await db
      .update(players)
      .set({ age: 37, retiresAfterSeason: 1 })
      .where(eq(players.id, target.id));
    await db.insert(playerHistory).values({
      playerId: target.id,
      season: 1,
      week: 0,
      currentAbility: Math.min(95, target.currentAbility + 6),
      attributes: target.attributes,
    });
    botLeaving = await row(target.id);

    expect((await runMatchday(db)).seasonEnded).toBeNull();
    expect(await runSeasonEnd(db, 1)).toBeNull();
    before = new Map((await db.select().from(players)).map((p) => [p.id, p]));
  });

  it("son maç bitince sezon bir kez kapanır: herkes bir yaş büyür, işlem kaydına geçer", async () => {
    await finishSeason(1);
    const summary = await runMatchday(db);
    expect(summary.failed).toEqual([]);
    expect(summary.seasonEnded).toBe(1);
    // Günlük gelişimin kalanı sezon kapanırken işlenir: sezonun toplamı 6 haftalık gelişim.
    const [credit] = await db
      .select({ sum: sql<number>`coalesce(sum(${developmentDays.scale}), 0)::float8` })
      .from(developmentDays)
      .where(eq(developmentDays.season, 1));
    expect(credit!.sum).toBeCloseTo(6, 6);
    const [season] = await db.select().from(seasons).where(eq(seasons.season, 1));
    expect(season!.endedAt).not.toBeNull();

    // Sıralama ödülü: ilk 3'e 5 M / 3 M / 1 M €, bir kez (sezon yeniden kapanmaz).
    const prizes = () =>
      db
        .select()
        .from(budgetTransactions)
        .where(
          and(
            eq(budgetTransactions.season, 1),
            sql`${budgetTransactions.description} like '%sıralama ödülü%'`,
          ),
        );
    const top = (await divisionTable(db, 1, null)).slice(0, 3).map((r) => r.clubId);
    const paid = await prizes();
    expect(paid).toHaveLength(3);
    const prizeOf = new Map(paid.map((t) => [t.clubId, t]));
    expect(top.map((id) => prizeOf.get(id)?.amount)).toEqual([5_000_000, 3_000_000, 1_000_000]);
    expect(prizeOf.get(top[0]!)).toMatchObject({
      kind: "performance",
      description: "Lig sıralama ödülü (1. bitirdi)",
    });
    expect(await runSeasonEnd(db, 1)).toBeNull();
    expect(await prizes()).toHaveLength(3);

    const after = await db.select().from(players).where(isNull(players.retiredSeason));
    for (const p of after) {
      const was = before.get(p.id);
      if (was) expect(p.age).toBe(was.age + 1);
    }
    const [entry] = await db.select().from(auditLog).where(eq(auditLog.action, "season.end"));
    expect(entry).toMatchObject({ target: "1", actorUserId: null });
    const log = entry!.after as { retired: string[]; announced: string[]; replaced: number };
    expect(log.retired).toHaveLength(2);
    expect(log.retired.some((name) => name.includes(bot.name))).toBe(true);
    expect(log.replaced).toBe(1);

    // İkinci kez çalışmaz.
    expect((await runMatchday(db)).seasonEnded).toBeNull();
    expect(await runSeasonEnd(db, 1)).toBeNull();
    expect((await row(young)).age).toBe(23);
  }, 60_000);

  it("yaşlanma özellik bazında: 34 yaşında hız, kondisyon ve çeviklik düşer; genç ve kaleci etkilenmez", async () => {
    const was = before.get(old)!;
    const now = await row(old);
    for (const key of ["pace", "stamina", "agility"] as const) {
      expect(now.attributes.physical[key]).toBeLessThanOrEqual(
        Math.max(1, was.attributes.physical[key] - 1),
      );
    }
    expect(now.attributes.physical.strength).toBe(was.attributes.physical.strength);
    expect(now.attributes.mental).toEqual(was.attributes.mental);
    expect(now.currentAbility).toBeLessThanOrEqual(was.currentAbility);

    // 22 yaşındaki oyuncu yaşlanmaz (yalnızca gelişir).
    const kid = await row(young);
    for (const group of ["technical", "mental", "physical"] as const) {
      for (const [key, value] of Object.entries(kid.attributes[group])) {
        expect(value).toBeGreaterThanOrEqual(
          (before.get(young)!.attributes[group] as Record<string, number>)[key]!,
        );
      }
    }
    // 34 yaşındaki kaleci 31 yaşında sayılır: kalecilik özellikleri düşmez, emeklilik gündemde değil.
    const gk = await row(keeper);
    expect(gk.attributes.goalkeeping).toEqual(before.get(keeper)!.attributes.goalkeeping);
    expect(gk.retiresAfterSeason).toBeNull();
  });

  it("emeklilik bir sezon önceden duyurulur ve herkese açıktır", async () => {
    const announced = await row(veteran);
    expect(announced).toMatchObject({ age: 36, retiresAfterSeason: 2, retiredSeason: null });
    expect(announced.clubId).toBe(A.id);
    const res = await app.inject({
      method: "GET",
      url: `/api/players/${veteran}`,
      headers: { cookie: adminCookie },
    });
    expect(PlayerPublicSchema.parse(res.json().player).retiresAfterSeason).toBe(2);
    // 35'ine giren oyuncu (etkin yaş 35) henüz açıklamaz.
    expect((await row(old)).retiresAfterSeason).toBeNull();
    const [entry] = await db.select().from(auditLog).where(eq(auditLog.action, "season.end"));
    expect((entry!.after as { announced: string[] }).announced).toHaveLength(1);
  });

  it("gerçek kulüpte emekli olanın yeri boş kalır; kayıtlı taktikten çıkar", async () => {
    const gone = await row(leaving);
    expect(gone).toMatchObject({ clubId: null, retiredSeason: 1, shirtNumber: null });
    expect(await firstTeam(A.id)).toHaveLength(19);
    const [saved] = await db.select().from(tactics).where(eq(tactics.clubId, A.id));
    const tactic = TacticSchema.parse(saved!.tactic);
    const ids = tactic.lineup.map((s) => s.playerId);
    expect(ids).not.toContain(leaving);
    expect(new Set(ids).size).toBe(11);
    // Profili geçmiş için durur: emekli olduğu sezon görünür.
    const res = await app.inject({
      method: "GET",
      url: `/api/players/${leaving}`,
      headers: { cookie: adminCookie },
    });
    expect(PlayerPublicSchema.parse(res.json().player)).toMatchObject({
      clubId: null,
      retiredSeason: 1,
    });
    // Emekli oyuncu düzeltilemez (başka kulübe yazılamaz).
    const fix = await app.inject({
      method: "PUT",
      url: `/api/admin/players/${leaving}`,
      headers: { cookie: adminCookie },
      payload: { changes: { clubId: A.id }, reason: "Geri dönsün diye deneme" },
    });
    expect(fix.statusCode).toBe(409);
    expect(fix.json().error.code).toBe("player_retired");
  });

  it("bot kulüpte yerine aynı mevkide, en iyi dönemindeki gücünde genç bir oyuncu gelir", async () => {
    expect(await row(botLeaving.id)).toMatchObject({ clubId: null, retiredSeason: 1 });
    const squad = await firstTeam(bot.id);
    expect(squad).toHaveLength(20);
    const fresh = squad.filter((p) => !before.has(p.id));
    expect(fresh).toHaveLength(1);
    const peak = Math.min(95, botLeaving.currentAbility + 6);
    expect(fresh[0]).toMatchObject({
      position: botLeaving.position,
      shirtNumber: botLeaving.shirtNumber,
      squad: "first",
    });
    expect(fresh[0]!.age).toBeGreaterThanOrEqual(19);
    expect(fresh[0]!.age).toBeLessThanOrEqual(22);
    expect(Math.abs(fresh[0]!.currentAbility - peak)).toBeLessThanOrEqual(3);
    // Bot kendiliğinden güçlenmesin: potansiyeli gücünün en çok 3 üstünde.
    expect(fresh[0]!.potential - fresh[0]!.currentAbility).toBeLessThanOrEqual(3);
  });

  it("kapanan sezonun maçı yeniden oynatılamaz", async () => {
    const [fixture] = await db.select().from(fixtures).where(eq(fixtures.season, 1)).limit(1);
    const res = await app.inject({
      method: "POST",
      url: `/api/admin/fixtures/${fixture!.id}/replay`,
      headers: { cookie: adminCookie },
      payload: {
        scheduledAt: new Date(Date.now() + 86_400_000).toISOString(),
        reason: "Deneme amaçlı",
      },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("fixture_not_replayable");
  });

  it("yeni sezon: A takımı 18'in altındaki kulüp önce PAF'tan, sonra üretimle tamamlanır", async () => {
    // B'nin 5 oyuncusu ayrılır: 15 A takım + 1 PAF. A (19) ve diğerleri dokunulmaz. B'nin sezon
    // başında kurulan PAF kadrosu silinir ki güvenlik ağının iki adımı da (PAF, sonra üretim) görülsün.
    await db
      .delete(players)
      .where(and(eq(players.clubId, B.id), eq(players.squad, "paf"), ne(players.id, B.paf)));
    const squadB = await firstTeam(B.id);
    for (const p of squadB.slice(0, 5)) {
      await db.update(players).set({ clubId: null }).where(eq(players.id, p.id));
    }
    // B.paf altyapıdan gelen gençler gibi numarasız ve PAF ilk 11'inde: A takıma alınınca numara
    // almalı ve PAF kadrosundan düşmeli.
    await db.update(players).set({ shirtNumber: null }).where(eq(players.id, B.paf));
    await db
      .update(clubs)
      .set({ youthLineup: { starters: [B.paf], bench: [] } })
      .where(eq(clubs.id, B.id));
    const known = new Set((await db.select({ id: players.id }).from(players)).map((p) => p.id));
    const leagueAverage = (await db.select().from(players).where(eq(players.squad, "first")))
      .filter((p) => p.clubId !== null)
      .reduce((s, p, _, list) => s + p.currentAbility / list.length, 0);

    const started = await startSeason(db, { startsOn: inDays(60), actor: null });
    await longContracts();
    expect(started.season).toBe(2);
    const now = await firstTeam(B.id);
    expect(now).toHaveLength(18);
    expect((await row(B.paf)).squad).toBe("first");
    const generated = now.filter((p) => !known.has(p.id));
    expect(generated).toHaveLength(2);
    for (const p of generated) {
      expect(p.age).toBeGreaterThanOrEqual(18);
      expect(p.age).toBeLessThanOrEqual(20);
      // Zayıf oyuncu: lig ortalamasının 12 MY altı (üretim ±3 sapar).
      expect(Math.abs(p.currentAbility - (leagueAverage - 12))).toBeLessThanOrEqual(3.5);
    }
    // PAF'tan alınan da dahil herkesin farklı bir forma numarası var.
    expect(now.every((p) => p.shirtNumber !== null)).toBe(true);
    expect(new Set(now.map((p) => p.shirtNumber)).size).toBe(18);
    const [clubB] = await db.select().from(clubs).where(eq(clubs.id, B.id));
    expect(clubB?.youthLineup).toBeNull();
    expect(await firstTeam(A.id)).toHaveLength(19);

    const entries = await db.select().from(auditLog).where(eq(auditLog.action, "season.start"));
    const fill = (entries.at(-1)!.after as { squadFill: unknown[] }).squadFill;
    expect(fill).toEqual([{ club: "Test Kulübü 2", promoted: 1, generated: 2 }]);
  });

  it("açıklayan oyuncu sonraki sezonun sonunda emekli olur; maç günü işi çalışmadıysa yeni sezon kapatır", async () => {
    // 45 yaşına gelen oyuncu duyuru olmasa da bırakır (yaş sınırı).
    await db.update(players).set({ age: 45 }).where(eq(players.id, old));
    // PAF'ta 21'i geçecek oyuncu kalmasın: A takıma alınıp sayımı değiştirmesin (ayrı testte).
    await db.update(players).set({ age: 17 }).where(eq(players.squad, "paf"));
    await finishSeason(2);
    const started = await startSeason(db, { startsOn: inDays(120), actor: null });
    await longContracts();
    expect(started.season).toBe(3);
    const [closed] = await db.select().from(seasons).where(eq(seasons.season, 2));
    expect(closed!.endedAt).not.toBeNull();
    expect(await row(veteran)).toMatchObject({ clubId: null, retiredSeason: 2, age: 36 });
    expect(await row(old)).toMatchObject({ clubId: null, retiredSeason: 2 });
    // 17 kişiye düşen A takımı yeni sezon başında yeniden 18'e tamamlanır.
    expect(await firstTeam(A.id)).toHaveLength(18);
  }, 60_000);
});

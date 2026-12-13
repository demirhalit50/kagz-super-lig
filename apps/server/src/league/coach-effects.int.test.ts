import { ATTRIBUTE_GROUPS } from "@kagz/engine";
import {
  COACH_ATTRIBUTES,
  FORMATIONS,
  SquadConditionSchema,
  contract,
  type Attributes,
  type CoachAttributes,
} from "@kagz/shared";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  auditLog,
  coaches,
  developmentRuns,
  fixtures,
  matchInputs,
  matches,
  playerHistory,
  players,
  seasons,
  settings,
} from "../db/schema";
import { entryCondition, recoveryRules } from "../domain/condition";
import { runMatchday } from "../jobs/matchday";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { teamStaff } from "./coach-effects";
import { runWeeklyDevelopment } from "./development";
import { runSeasonEnd } from "./season-end";

const DAY_MS = 86_400_000;
const flat = (value: number, over: Partial<CoachAttributes> = {}): CoachAttributes => ({
  ...(Object.fromEntries(COACH_ATTRIBUTES.map((k) => [k, value])) as CoachAttributes),
  ...over,
});

describe.runIf(HAS_TEST_DB)("antrenörün etkileri (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let C: TestClub;
  let cookieB: string;

  /** Kulübün antrenörünü değiştirir (null: antrenörsüz). */
  const setCoach = async (
    clubId: string,
    attributes: CoachAttributes | null,
    over: Partial<typeof coaches.$inferInsert> = {},
  ) => {
    await db.delete(coaches).where(eq(coaches.clubId, clubId));
    if (!attributes) return null;
    const [row] = await db
      .insert(coaches)
      .values({
        clubId,
        firstName: "Deneme",
        lastName: "Antrenör",
        age: 45,
        attributes,
        salary: 200_000,
        contractUntilSeason: 9,
        ...over,
      })
      .returning();
    return row!;
  };
  const coachRow = async (id: string) =>
    (await db.select().from(coaches).where(eq(coaches.id, id)))[0];

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    // Kondisyoner testinin sayıları günde 10 puanlık toparlanmaya göre (varsayılan 2026-12-13'te 30
    // oldu; 30'la herkes tama çıkıp fark görünmüyor); mekanizma aynı.
    await db.insert(settings).values({ key: "condition.recoveryPerDay", value: 10 });
    [A, B, C] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
    app = await buildApp({ db, config: testConfig });
    cookieB = await login(app, B.email);
    // Sonuçlar yalnızca antrenöre bağlı olsun.
    await db.insert(settings).values({ key: "bigMoments.baseChance", value: 0 });
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  describe("haftalık gelişim (T çarpanı)", () => {
    type Snapshot = (typeof players.$inferSelect)[];
    let before: Snapshot;

    /** Bir grubun (ya da hepsinin) özellik + biriken ilerleme toplamı: gelişimin sürekli ölçüsü. */
    const total = (rows: Snapshot, group?: keyof Attributes) =>
      rows.reduce((sum, p) => {
        const groups = group ? [group] : (Object.keys(ATTRIBUTE_GROUPS) as (keyof Attributes)[]);
        for (const g of groups) {
          for (const key of ATTRIBUTE_GROUPS[g]) {
            sum +=
              (p.attributes[g] as Record<string, number>)[key]! + (p.attributeProgress[key] ?? 0);
          }
        }
        return sum;
      }, 0);

    /** A'nın oyuncularını başa alır, haftayı verilen antrenörle yeniden hesaplar. */
    const develop = async (attributes: CoachAttributes | null, age = 25): Promise<Snapshot> => {
      for (const p of before) {
        await db
          .update(players)
          .set({
            age,
            attributes: p.attributes,
            attributeProgress: {},
            currentAbility: p.currentAbility,
            potential: 99,
          })
          .where(eq(players.id, p.id));
      }
      await db.delete(developmentRuns);
      await db.delete(playerHistory);
      await setCoach(A.id, attributes);
      expect(await runWeeklyDevelopment(db, 1, 1)).not.toBeNull();
      return db.select().from(players).where(eq(players.clubId, A.id)).orderBy(asc(players.id));
    };

    beforeAll(async () => {
      before = await db
        .select()
        .from(players)
        .where(eq(players.clubId, A.id))
        .orderBy(asc(players.id));
    });

    it("iyi antrenör gelişimi hızlandırır, kötü antrenör yavaşlatır; antrenörsüz nötr", async () => {
      const none = total(await develop(null));
      const best = total(await develop(flat(20)));
      const worst = total(await develop(flat(1)));
      expect(best).toBeGreaterThan(none);
      expect(worst).toBeLessThan(none);
      // Antrenörsüz sonuç yeniden hesaplanınca aynıdır (sapma tohumu sezon + hafta + oyuncu).
      expect(total(await develop(null))).toBe(none);
    });

    it("her antrenman özelliği kendi alanını geliştirir", async () => {
      const none = await develop(null);
      const fitness = await develop(flat(10, { fitnessCoaching: 20, attackingTraining: 1 }));
      expect(total(fitness, "physical")).toBeGreaterThan(total(none, "physical"));
      expect(total(fitness, "technical")).toBeLessThan(total(none, "technical"));
    });

    it("21 yaş altında genç geliştirme de sayılır; yetişkinde sayılmaz", async () => {
      const mentor = flat(10, { youthDevelopment: 20 });
      const plain = flat(10, { youthDevelopment: 1 });
      expect(total(await develop(mentor, 18))).toBeGreaterThan(total(await develop(plain, 18)));
      expect(total(await develop(mentor, 25))).toBe(total(await develop(plain, 25)));
    });
  });

  describe("kondisyoner: maçlar arası toparlanma", () => {
    let fixtureId: string;

    const condition = async () => {
      const res = await app.inject({
        method: "GET",
        url: `/api/clubs/${B.id}/condition`,
        headers: { cookie: cookieB },
      });
      expect(res.statusCode).toBe(200);
      return new Map(
        SquadConditionSchema.parse(res.json()).players.map((p) => [p.playerId, p.condition]),
      );
    };

    beforeAll(async () => {
      await setCoach(A.id, null);
      fixtureId = await addFixture(db, B.id, C.id, 30, "scheduled", 1);
      // B'nin oyuncuları iki gün önce yorgun bıraktı.
      await db
        .update(players)
        .set({ condition: 50, conditionAt: new Date(Date.now() - 2 * DAY_MS) })
        .where(eq(players.clubId, B.id));
    });

    it("iyi kondisyoner hızlı, kötü kondisyoner yavaş toparlar; kilitlenen girdide de öyle", async () => {
      const none = await condition();
      await setCoach(B.id, flat(10, { fitnessCoaching: 1 }));
      const poor = await condition();
      await setCoach(B.id, flat(10, { fitnessCoaching: 20 }));
      const good = await condition();
      for (const [id, value] of none) {
        expect(good.get(id)!).toBeGreaterThan(value);
        expect(poor.get(id)!).toBeLessThan(value);
      }
      // Sayı: toparlanma hızı ×1,1.
      const [player] = await db.select().from(players).where(eq(players.id, B.first[0]!));
      const [fixture] = await db.select().from(fixtures).where(eq(fixtures.id, fixtureId));
      const state = {
        condition: player!.condition,
        conditionAt: player!.conditionAt,
        age: player!.age,
        stamina: player!.attributes.physical.stamina,
      };
      const rules = await recoveryRules(db);
      expect(good.get(player!.id)).toBe(entryCondition(state, fixture!.scheduledAt, rules, 1.1));
      expect(none.get(player!.id)).toBe(entryCondition(state, fixture!.scheduledAt, rules));

      // B'nin önceki iki maçı başka bir formasyonla oynanmış: bu maçta düzenine yabancı.
      for (const [i, minutes] of [-3000, -6000].entries()) {
        const past = await addFixture(db, B.id, A.id, minutes, "played", 7 + i);
        const team = { players: [], tactic: { formation: "eski-düzen" } };
        await db
          .insert(matchInputs)
          .values({ fixtureId: past, input: { config: {}, home: team, away: team } as never });
      }

      // Maç kilitlenince aynı değerler girdiyle dondurulur.
      await runMatchday(db, { now: new Date(fixture!.scheduledAt.getTime() - 60_000) });
      const [locked] = await db
        .select()
        .from(matchInputs)
        .where(eq(matchInputs.fixtureId, fixtureId));
      for (const p of locked!.input.home.players) expect(p.condition).toBe(good.get(p.id));
      // Kondisyoner 20: sakatlık riski −%15. Taktik bilgisi 10: alışma 3 maç, ilk maçta tam kayıp.
      expect(locked!.input.home.staff).toEqual({ injuryRisk: 0.85, unfamiliarity: 0.06 });
      // C'nin antrenörü ve geçmişi yok: etkisiz, alan hiç yazılmaz.
      expect("staff" in locked!.input.away).toBe(false);
    });

    it("alışılan formasyonda kayıp yoktur; iyi taktisyen süreyi kısaltır", async () => {
      const [fixture] = await db.select().from(fixtures).where(eq(fixtures.id, fixtureId));
      const formation = (
        await db.select().from(matchInputs).where(eq(matchInputs.fixtureId, fixtureId))
      )[0]!.input.home.tactic.formation;
      const staffAt = async (
        attributes: CoachAttributes | null,
        history: string[],
        scenarios: Record<string, string> = {},
      ) => {
        await db.delete(fixtures).where(eq(fixtures.status, "played"));
        for (const [i, used] of history.entries()) {
          const past = await addFixture(db, B.id, A.id, -3000 * (i + 1), "played", 7 + i);
          const team = { players: [], tactic: { formation: used } };
          await db
            .insert(matchInputs)
            .values({ fixtureId: past, input: { config: {}, home: team, away: team } as never });
        }
        await setCoach(B.id, attributes);
        return teamStaff(db, B.id, fixture!, formation, scenarios);
      };
      // Hep bu formasyonla oynamış, antrenörsüz: tamamen etkisiz.
      expect(await staffAt(null, [formation, formation])).toBeUndefined();
      // Yeni düzende bir maç oynamış: antrenörsüz 4 maçta alışır (kalan 3/4), kötü taktisyenle 5.
      const once = [formation, "eski-düzen", "eski-düzen"];
      expect(await staffAt(null, once)).toEqual({ unfamiliarity: 0.045 });
      expect((await staffAt(flat(10, { tacticalKnowledge: 1 }), once))!.unfamiliarity).toBe(0.048);
      // İyi taktisyen tek maçta alıştırır; kötü kondisyoner sakatlık riskini artırır.
      expect(await staffAt(flat(10, { tacticalKnowledge: 20, fitnessCoaching: 1 }), once)).toEqual({
        injuryRisk: 1.15,
      });
      // Senaryo formasyonları (paket 2) aynı kuralla: bir kez oynanan 3/4, hiç oynanmayan tam
      // kayıp; asıl formasyonla aynı olan yazılmaz.
      expect(
        await staffAt(null, [formation, "5-4-1", formation], {
          losing: "5-4-1",
          downToTen: "3-4-3",
          winning: formation,
        }),
      ).toEqual({ scenarioUnfamiliarity: { losing: 0.045, downToTen: 0.06 } });

      // Taktik ekranı aynı geçmişten benimseme oranını gösterir (sıradaki maç: bu maç).
      const res = await app.inject({
        method: "GET",
        url: `/api/clubs/${B.id}/tactic`,
        headers: { cookie: cookieB },
      });
      expect(res.statusCode).toBe(200);
      const { familiarity } = contract.getTactic.response.parse(res.json());
      expect(familiarity).toMatchObject({ matchesNeeded: 4, window: 10 });
      expect(familiarity.formations.map((f) => f.formation)).toEqual([...FORMATIONS]);
      const of = (f: string) => familiarity.formations.find((x) => x.formation === f);
      expect(of(formation)).toMatchObject({ percent: 100, loss: 0, matchesLeft: 0 });
      expect(of("5-4-1")).toMatchObject({ percent: 25, loss: 0.045, matchesLeft: 3 });
      expect(of("3-4-3")).toMatchObject({ percent: 0, loss: 0.06, matchesLeft: 4 });
    });
  });

  describe("sezon sonu: antrenörün gelişimi, yaşlanması ve emekliliği", () => {
    /** A şampiyon olur ve gençlerini oynatır; B yaşlı antrenörle, C emekli olacak antrenörle. */
    let coachA: string;
    let coachB: string;
    let coachC: string;
    let free: string;

    const lineup = (ids: readonly string[]) =>
      ids.slice(0, 11).map((playerId, slot) => ({
        slot,
        playerId,
        shirtNumber: slot + 1,
        name: "Oyuncu",
        position: "CM",
      }));

    beforeAll(async () => {
      // Önceki testlerin maçı ve kayıtları temizlenir; sezon 1 yalnızca iki maçtan oluşur.
      await db.delete(fixtures);
      await db.delete(developmentRuns);
      await db.insert(seasons).values({ season: 1, drawSeed: "test", startsOn: "2027-01-01" });
      // A'nın ilk 11'inden beşi 21 yaş altı: dakikaların 5/11'i gençlerde.
      await db.update(players).set({ age: 27, potential: 99 }).where(eq(players.clubId, A.id));
      await db
        .update(players)
        .set({ age: 19 })
        .where(inArray(players.id, A.first.slice(0, 5)));
      await db
        .update(players)
        .set({ age: 27 })
        .where(inArray(players.clubId, [B.id, C.id]));
      const play = async (
        home: TestClub,
        away: TestClub,
        round: number,
        score: [number, number],
      ) => {
        const id = await addFixture(db, home.id, away.id, -1000 + round, "played", round);
        await db.insert(matches).values({
          fixtureId: id,
          homeScore: score[0],
          awayScore: score[1],
          stats: {} as never,
          lineups: { home: lineup(home.first), away: lineup(away.first) } as never,
          engineInput: {},
          positions: [],
        });
      };
      await play(A, B, 1, [3, 0]);
      await play(C, A, 2, [0, 2]);
      await play(B, C, 3, [1, 0]);
      await db.insert(settings).values({
        key: "coach.growth",
        value: { topPositions: 1, youthMinutesShare: 0.2, declineFromAge: 60, retireAge: 70 },
      });

      coachA = (await setCoach(A.id, flat(10, { tacticalKnowledge: 12, youthDevelopment: 20 })))!
        .id;
      coachB = (await setCoach(B.id, flat(10), { age: 63 }))!.id;
      coachC = (await setCoach(C.id, flat(10), { age: 69 }))!.id;
      const [row] = await db
        .insert(coaches)
        .values({
          firstName: "Serbest",
          lastName: "Antrenör",
          age: 50,
          attributes: flat(8),
          freeSinceSeason: 1,
        })
        .returning();
      free = row!.id;
    });

    it("şampiyonun antrenörü gelişir, yaşlı antrenör geriler, 70 yaşına gelen emekli olur", async () => {
      const summary = await runSeasonEnd(db, 1);
      expect(summary).not.toBeNull();

      // A: şampiyon → taktik bilgisi +1; genç oynattı ama genç geliştirme zaten 20.
      const a = (await coachRow(coachA))!;
      expect(a.age).toBe(46);
      expect(a.attributes).toEqual(flat(10, { tacticalKnowledge: 13, youthDevelopment: 20 }));
      expect(summary!.coaches.improved).toEqual([
        expect.stringMatching(/^Deneme Antrenör \(.+\): Taktik bilgisi \+1$/),
      ]);

      // B: ikinci, genç oynatmadı; 64 yaşında: rastgele bir özelliği bir düşer.
      const b = (await coachRow(coachB))!;
      expect(b.age).toBe(64);
      const values = COACH_ATTRIBUTES.map((k) => b.attributes[k]);
      expect(values.filter((v) => v === 9)).toHaveLength(1);
      expect(values.filter((v) => v === 10)).toHaveLength(5);
      expect(summary!.coaches.declined).toEqual([
        expect.stringMatching(/^Deneme Antrenör: .+ −1$/),
      ]);

      // C: 70 yaşına geldi, emekli; kulübü antrenörsüz kalır.
      expect(await coachRow(coachC)).toBeUndefined();
      expect(summary!.coaches.retired).toEqual([expect.stringMatching(/^Deneme Antrenör \(.+\)$/)]);
      expect(await db.select().from(coaches).where(eq(coaches.clubId, C.id))).toEqual([]);

      // Serbest antrenör de yaş alır; başarı ve genç payı ona yazılmaz.
      expect(await coachRow(free)).toMatchObject({ age: 51, attributes: flat(8) });

      const [audit] = await db.select().from(auditLog).where(eq(auditLog.action, "season.end"));
      expect(audit!.after).toMatchObject({
        coachesImproved: summary!.coaches.improved,
        coachesDeclined: summary!.coaches.declined,
        coachesRetired: summary!.coaches.retired,
      });
    });

    it("gençlere süre veren kulübün antrenörünün genç geliştirmesi artar", async () => {
      // Aynı sezon yeniden kapatılır: genç geliştirmesi 10 olan antrenörle.
      await db.update(seasons).set({ endedAt: null }).where(eq(seasons.season, 1));
      await db.update(players).set({ age: 27 }).where(eq(players.clubId, A.id));
      await db
        .update(players)
        .set({ age: 19 })
        .where(and(eq(players.clubId, A.id), inArray(players.id, A.first.slice(0, 5))));
      const mentor = (await setCoach(A.id, flat(10)))!.id;
      const summary = await runSeasonEnd(db, 1);
      expect((await coachRow(mentor))!.attributes).toEqual(
        flat(10, { tacticalKnowledge: 11, youthDevelopment: 11 }),
      );
      expect(summary!.coaches.improved).toHaveLength(2);
      // B genç oynatmadı: genç geliştirmesi değişmez.
      expect((await coachRow(coachB))!.attributes.youthDevelopment).toBeLessThanOrEqual(10);
    });
  });
});

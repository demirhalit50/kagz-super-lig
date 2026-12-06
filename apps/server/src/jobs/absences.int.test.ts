import { simulateMatch } from "@kagz/engine";
import {
  ClubDetailSchema,
  MatchVerificationSchema,
  SECRET_PLAYER_FIELDS,
  type MatchInput,
} from "@kagz/shared";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { fixtures, matchInputs, matches, players, seasons } from "../db/schema";
import { addYellow, injuryDays, matchAftermath } from "../domain/discipline";
import { startSeason } from "../league/service";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { runMatchday } from "./matchday";
import { SETTINGS } from "../settings/defaults";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let B: TestClub;

const RULES = { directRedBan: 2, secondYellowBan: 1, yellowLimit: 4, yellowBan: 1 };

describe.runIf(HAS_TEST_DB)("sakatlık ve kart cezaları (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    app = await buildApp({ db, config: testConfig });
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  beforeEach(async () => {
    await db.delete(fixtures);
    await db.delete(seasons);
    await db.update(players).set({
      injuredMatches: 0,
      injuredUntil: null,
      suspendedMatches: 0,
      yellowCards: 0,
      squad: "first",
    });
    await db
      .update(players)
      .set({ squad: "paf" })
      .where(inArray(players.id, [A.paf, B.paf]));
  });

  const state = async (id: string) =>
    (
      await db
        .select({
          injuredMatches: players.injuredMatches,
          suspendedMatches: players.suspendedMatches,
          yellowCards: players.yellowCards,
        })
        .from(players)
        .where(eq(players.id, id))
    )[0]!;
  const lockedInput = async (id: string): Promise<MatchInput> =>
    (await db.select().from(matchInputs).where(eq(matchInputs.fixtureId, id)))[0]!.input;
  const homeIds = (input: MatchInput) => input.home.players.map((p) => p.id);

  it("sakat ve cezalı oyuncu maç kadrosuna girmez; oynamadığı her maçta süresi bir azalır", async () => {
    const [injured, banned, fit] = [A.first[1]!, A.first[2]!, A.first[3]!];
    await db.update(players).set({ injuredMatches: 2 }).where(eq(players.id, injured));
    await db.update(players).set({ suspendedMatches: 1 }).where(eq(players.id, banned));

    const first = await addFixture(db, A.id, B.id, -5, "scheduled", 1);
    expect((await runMatchday(db)).played).toHaveLength(1);
    const input = await lockedInput(first);
    expect(input.home.players).toHaveLength(18);
    expect(homeIds(input)).not.toContain(injured);
    expect(homeIds(input)).not.toContain(banned);
    expect(homeIds(input)).toContain(fit);
    expect(input.home.tactic.lineup).toHaveLength(11);
    const used = [...input.home.tactic.lineup.map((s) => s.playerId), ...input.home.tactic.bench];
    expect(used).not.toContain(injured);
    expect(used).not.toContain(banned);
    // Bir maç geçti.
    expect((await state(injured)).injuredMatches).toBe(1);
    expect((await state(banned)).suspendedMatches).toBe(0);

    // İkinci maç: cezası biten oyuncu kadroda, sakat hâlâ dışarıda; üçüncüde o da döner.
    const second = await addFixture(db, B.id, A.id, -5, "scheduled", 2);
    await runMatchday(db);
    const away = (await lockedInput(second)).away.players.map((p) => p.id);
    expect(away).toContain(banned);
    expect(away).not.toContain(injured);
    expect((await state(injured)).injuredMatches).toBe(0);
  });

  it("11 kişi çıkmıyorsa PAF'tan tamamlanır", async () => {
    // A takımda 10 sağlam oyuncu kalır.
    await db
      .update(players)
      .set({ injuredMatches: 3 })
      .where(inArray(players.id, A.first.slice(10)));
    const id = await addFixture(db, A.id, B.id, -5);
    const summary = await runMatchday(db);
    expect(summary.failed).toEqual([]);
    const ids = homeIds(await lockedInput(id));
    expect(ids).toHaveLength(11);
    expect(ids).toContain(A.paf);
    for (const out of A.first.slice(10)) expect(ids).not.toContain(out);
  });

  it("PAF da yetmezse sakat oyuncu son çare olarak oynar ve süresi azalmaz", async () => {
    await db
      .update(players)
      .set({ injuredMatches: 3 })
      .where(inArray(players.id, A.first.slice(9)));
    const id = await addFixture(db, A.id, B.id, -5);
    await runMatchday(db);
    const ids = homeIds(await lockedInput(id));
    expect(ids).toHaveLength(11);
    expect(ids).toContain(A.paf);
    const forced = A.first.slice(9).filter((p) => ids.includes(p));
    expect(forced).toHaveLength(1);
    // Oynayan sakat oyuncunun süresi azalmaz (maçta yeniden sakatlanmış olabilir: en az 3).
    expect((await state(forced[0]!)).injuredMatches).toBeGreaterThanOrEqual(3);
    // Oynamayanlar bir maç eksiltir.
    const rested = A.first.slice(9).find((p) => !ids.includes(p))!;
    expect((await state(rested)).injuredMatches).toBe(2);
  });

  it("canlı yayın sürerken sakatlanan oyuncu sonraki maçta oynamaz; yorgunluğu taşınır", async () => {
    const MINUTE = 60_000;
    const first = await addFixture(db, A.id, B.id, 30, "scheduled", 1);
    const second = await addFixture(db, B.id, A.id, 35, "scheduled", 2);
    const kickoff = (
      await db.select().from(fixtures).where(eq(fixtures.id, first))
    )[0]!.scheduledAt.getTime();

    // İlk maç yayına girer; ikinci maçın girdisi ilk maç oynatılmadan dondurulmaz.
    const start = await runMatchday(db, { now: new Date(kickoff - MINUTE), broadcast: true });
    expect(start.started).toEqual([first]);
    expect(start.locked).not.toContain(second);

    // Yayındaki maçın (henüz kesinleşmemiş) sonucu: bir sakatlık ve yorgun bir oyuncu.
    const lineup = (await lockedInput(first)).home.tactic.lineup.map((s) => s.playerId);
    const [injured, tired] = [lineup[3]!, lineup[5]!];
    const [stored] = await db.select().from(matches).where(eq(matches.fixtureId, first));
    const aftermath = stored!.aftermath!;
    await db
      .update(matches)
      .set({
        aftermath: {
          injuries: [{ playerId: injured, matches: 2 }],
          finalCondition: { ...aftermath.finalCondition, home: { [tired]: 30 } },
        },
      })
      .where(eq(matches.fixtureId, first));
    // Kart sonucu olmasın (sayaçlar yalnızca bu testin sakatlığına baksın).
    await db.execute(
      sql`delete from match_events where fixture_id = ${first} and type in ('yellowCard', 'redCard')`,
    );

    const next = await runMatchday(db, { now: new Date(kickoff + 4 * MINUTE), broadcast: true });
    expect(next.started).toEqual([second]);
    const input = await lockedInput(second);
    const awayIds = input.away.players.map((p) => p.id);
    expect(awayIds).not.toContain(injured);
    const tiredIn = input.away.players.find((p) => p.id === tired);
    if (tiredIn) expect(tiredIn.condition).toBeLessThan(50);

    // İki maç sırayla kesinleşir: sakatlık zamanla yazılır (ilk maçın saati + 2. ağırlığın günü).
    await runMatchday(db, { now: new Date(kickoff + 600 * MINUTE), broadcast: true });
    const statuses = await db
      .select({ status: fixtures.status })
      .from(fixtures)
      .where(inArray(fixtures.id, [first, second]));
    expect(statuses.map((s) => s.status)).toEqual(["played", "played"]);
    const [row] = await db.select().from(players).where(eq(players.id, injured));
    expect(row!.injuredMatches).toBe(0);
    expect(row!.injuredUntil?.getTime()).toBe(
      kickoff + injuryDays(2, SETTINGS["injury.days"].default) * 86_400_000,
    );
  });

  it("maçtaki kartlar ve sakatlıklar oyunculara yazılır (yeniden oynatmayla karşılaştırma)", async () => {
    let cards = 0;
    // Birkaç maç: her birinde veritabanı, maçın yeniden oynatılmasından hesaplanan sonuçla aynı olmalı.
    for (let round = 1; round <= 4; round++) {
      await db
        .update(players)
        .set({ injuredMatches: 0, injuredUntil: null, suspendedMatches: 0, yellowCards: 0 });
      const id = await addFixture(
        db,
        round % 2 ? A.id : B.id,
        round % 2 ? B.id : A.id,
        -5,
        "scheduled",
        round,
        `kartlar-${round}`,
      );
      await runMatchday(db);
      const packet = MatchVerificationSchema.parse(
        (await app.inject({ method: "GET", url: `/api/matches/${id}/verification` })).json(),
      );
      const replay = simulateMatch(packet.input.home, packet.input.away, packet.seed, {
        ...packet.input.config,
        recordFrames: false,
      });
      const expected = matchAftermath(replay.events, replay.injuries, RULES);
      cards += expected.countedYellows.length + expected.bans.size;

      const kickoff = (await db.select().from(fixtures).where(eq(fixtures.id, id)))[0]!.scheduledAt;
      const rows = await db
        .select({
          id: players.id,
          injuredMatches: players.injuredMatches,
          injuredUntil: players.injuredUntil,
          suspendedMatches: players.suspendedMatches,
          yellowCards: players.yellowCards,
        })
        .from(players);
      for (const p of rows) {
        // Sakatlık zamanla: maç saati + `injury.days` tablosundaki gün.
        const injured = expected.injuries.get(p.id);
        expect(p.injuredMatches).toBe(0);
        expect(p.injuredUntil?.getTime() ?? null).toBe(
          injured === undefined
            ? null
            : kickoff.getTime() + injuryDays(injured, SETTINGS["injury.days"].default) * 86_400_000,
        );
        expect(p.suspendedMatches).toBe(expected.bans.get(p.id) ?? 0);
        expect(p.yellowCards).toBe(expected.countedYellows.includes(p.id) ? 1 : 0);
      }
    }
    // Test gerçekten kart görmüş olmalı (maç başı ~3,5 sarı; 4 maçta hiç kart çıkmaması ~10⁻⁶).
    expect(cards).toBeGreaterThan(0);
  }, 120_000);

  it("sarı kart sınırı: dördüncü sarıda 1 maç ceza ve sayaç sıfırlanır", async () => {
    expect(addYellow(3, RULES)).toEqual({ yellowCards: 0, ban: 1 });
    // Maç, oyuncu kimliklerine (günün formu, eşit MY'de dizilim) de bağlıdır; kimlikler her
    // koşuda farklı olduğundan sabit seed aynı maçı vermez. Sarı kartlı bir maç çıkana kadar oynanır
    // (kartsız maç ~%3).
    let expected = matchAftermath([], [], RULES);
    for (let round = 1; round <= 10 && expected.countedYellows.length === 0; round++) {
      // Herkes sınırın bir altında: bu maçta sarı gören herkes cezalı olur.
      await db.update(players).set({ yellowCards: 3, suspendedMatches: 0, injuredMatches: 0 });
      const id = await addFixture(db, A.id, B.id, -5, "scheduled", round, `sari-siniri-${round}`);
      await runMatchday(db);
      const packet = MatchVerificationSchema.parse(
        (await app.inject({ method: "GET", url: `/api/matches/${id}/verification` })).json(),
      );
      const replay = simulateMatch(packet.input.home, packet.input.away, packet.seed, {
        ...packet.input.config,
        recordFrames: false,
      });
      expected = matchAftermath(replay.events, replay.injuries, RULES);
    }
    expect(expected.countedYellows.length).toBeGreaterThan(0);
    for (const playerId of expected.countedYellows) {
      const s = await state(playerId);
      expect(s.yellowCards).toBe(0);
      expect(s.suspendedMatches).toBe(1 + (expected.bans.get(playerId) ?? 0));
    }
  });

  it("yeni sezonda sarı kart birikimi sıfırlanır; sakatlık ve ceza süresi devreder", async () => {
    const p = A.first[4]!;
    await db
      .update(players)
      .set({ yellowCards: 3, injuredMatches: 2, suspendedMatches: 1 })
      .where(eq(players.id, p));
    await startSeason(db, { startsOn: "2027-01-05", actor: null });
    expect(await state(p)).toEqual({ injuredMatches: 2, suspendedMatches: 1, yellowCards: 0 });
  });

  it("kadro yanıtında sakatlık ve ceza görünür; gizli değer yok", async () => {
    const p = A.first[0]!;
    await db
      .update(players)
      .set({
        injuredMatches: 2,
        injuredUntil: new Date("2030-01-01T00:00:00Z"),
        suspendedMatches: 1,
        yellowCards: 3,
      })
      .where(and(eq(players.id, p), sql`true`));
    const res = await app.inject({ method: "GET", url: `/api/clubs/${A.id}` });
    const detail = ClubDetailSchema.parse(res.json());
    expect(detail.players.find((x) => x.id === p)).toMatchObject({
      injuredMatches: 2,
      injuredUntil: "2030-01-01T00:00:00.000Z",
      suspendedMatches: 1,
      yellowCards: 3,
    });
    expect(detail.players.find((x) => x.id === A.first[5])).toMatchObject({
      injuredMatches: 0,
      suspendedMatches: 0,
    });
    for (const secret of SECRET_PLAYER_FIELDS) expect(res.body).not.toContain(`"${secret}"`);
  });
});

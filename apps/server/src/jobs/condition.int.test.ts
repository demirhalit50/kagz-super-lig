import { createHash } from "node:crypto";
import { autoPickTactic, effectiveForm } from "@kagz/engine";
import {
  MatchVerificationSchema,
  NextOpponentSchema,
  SquadConditionSchema,
  dayFormFromDigest,
  dayFormPreimage,
  type Tactic,
} from "@kagz/shared";
import { and, eq, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { fixtures, matchInputs, players, tactics } from "../db/schema";
import { entryCondition, recoveryRules } from "../domain/condition";
import { dayForm } from "../domain/day-form";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { runMatchday } from "./matchday";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let B: TestClub;
let C: TestClub;
let cookieA: string;
let cookieB: string;
let cookieC: string;
/** İlk maç (A–B, 30 dk sonra) ve rövanş (B–A, 3 gün sonra). */
let first: string;
let second: string;

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
const inMinutes = (m: number) => new Date(Date.now() + m * 60_000);
const DAY = 24 * 60;

describe.runIf(HAS_TEST_DB)("günün formu, kondisyon ve rakip dizilimi (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
    app = await buildApp({ db, config: testConfig });
    cookieA = await login(app, A.email);
    cookieB = await login(app, B.email);
    cookieC = await login(app, C.email);
    first = await addFixture(db, A.id, B.id, 30);
    second = await addFixture(db, B.id, A.id, 3 * DAY, "scheduled", 2);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const get = (url: string, cookie?: string) =>
    app.inject({ method: "GET", url, headers: cookie ? { cookie } : {} });
  const condition = async (club: TestClub, cookie: string) => {
    const res = await get(`/api/clubs/${club.id}/condition`, cookie);
    expect(res.statusCode).toBe(200);
    return SquadConditionSchema.parse(res.json());
  };
  const opponent = async (club: TestClub, cookie: string) => {
    const res = await get(`/api/clubs/${club.id}/next-opponent`, cookie);
    expect(res.statusCode).toBe(200);
    return NextOpponentSchema.nullable().parse(res.json());
  };
  const fixtureRow = async (id: string) =>
    (await db.select().from(fixtures).where(eq(fixtures.id, id)))[0]!;
  const input = async (id: string) =>
    (await db.select().from(matchInputs).where(eq(matchInputs.fixtureId, id)))[0]!.input;
  const personalities = async (club: TestClub) =>
    new Map(
      (
        await db
          .select({ id: players.id, personality: players.personality })
          .from(players)
          .where(eq(players.clubId, club.id))
      ).map((r) => [r.id, r.personality]),
    );
  const saveTactic = async (club: TestClub): Promise<Tactic> => {
    const squad = await db
      .select({
        id: players.id,
        position: players.position,
        currentAbility: players.currentAbility,
      })
      .from(players)
      .where(and(eq(players.clubId, club.id), eq(players.squad, "first")));
    const tactic = autoPickTactic(squad);
    await db
      .insert(tactics)
      .values({ clubId: club.id, tactic })
      .onConflictDoUpdate({ target: tactics.clubId, set: { tactic } });
    return tactic;
  };

  it("yalnızca kulübün sahibi görür; maçı olmayan kulüpte form yok", async () => {
    for (const path of ["condition", "next-opponent"]) {
      expect((await get(`/api/clubs/${A.id}/${path}`)).statusCode).toBe(401);
      expect((await get(`/api/clubs/${A.id}/${path}`, cookieB)).statusCode).toBe(403);
    }
    const idle = await condition(C, cookieC);
    expect(idle.fixtureId).toBeNull();
    expect(idle.players).toHaveLength(C.first.length);
    expect(idle.players.every((p) => p.form === 0 && p.condition === 100)).toBe(true);
    expect(await opponent(C, cookieC)).toBeNull();
  });

  it("form sıradaki maçın seed'inden türetilir: her istekte aynı, herkes yeniden hesaplayabilir", async () => {
    const { seed } = await fixtureRow(first);
    const squad = await condition(A, cookieA);
    expect(squad.fixtureId).toBe(first);
    // A takımın bütün oyuncuları (PAF yok), ilk maçtan önce tam kondisyonda.
    expect(squad.players.map((p) => p.playerId).sort()).toEqual([...A.first].sort());
    expect(squad.players.every((p) => p.condition === 100)).toBe(true);
    // Ekrandaki form maçta geçerli olandır: profesyonelde "çok kötü" yerine "kötü".
    const kinds = await personalities(A);
    for (const p of squad.players) {
      const drawn = dayFormFromDigest(sha256(dayFormPreimage(seed, p.playerId)));
      expect(p.form).toBe(effectiveForm(drawn, kinds.get(p.playerId)));
    }
    expect(await condition(A, cookieA)).toEqual(squad);
    // Formlar tek düze değil (20 oyuncuda en az iki farklı seviye).
    expect(new Set(squad.players.map((p) => p.form)).size).toBeGreaterThan(1);
  });

  it("rakip dizilimi: kayıtlı taktik yoksa null; varsa yalnızca formasyon ve ilk 11", async () => {
    const none = await opponent(A, cookieA);
    expect(none).toMatchObject({ opponentClubId: B.id, lineup: null });
    expect(none!.fixture).toMatchObject({ id: first, status: "scheduled", score: null });

    const tactic = await saveTactic(B);
    // Dizilimdeki bir oyuncu sakat: maça çıkamayacağı için yerine başkası görünür.
    const injured = tactic.lineup[5]!.playerId;
    await db.update(players).set({ injuredMatches: 2 }).where(eq(players.id, injured));
    const res = await get(`/api/clubs/${A.id}/next-opponent`, cookieA);
    const seen = NextOpponentSchema.parse(res.json());
    expect(seen.lineup!.formation).toBe(tactic.formation);
    const ids = seen.lineup!.starters.map((s) => s.playerId);
    expect(new Set(ids).size).toBe(11);
    expect(ids).not.toContain(injured);
    expect(ids.every((id) => B.first.includes(id))).toBe(true);
    expect(seen.lineup!.starters.every((s) => s.name.length > 0)).toBe(true);
    // Roller, talimatlar ve yedekler yanıtta yok.
    for (const hidden of ["role", "instructions", "bench", "scenarios", "pressing"]) {
      expect(res.body).not.toContain(`"${hidden}"`);
    }
    await db.update(players).set({ injuredMatches: 0 }).where(eq(players.id, injured));

    // Zamanla sakatlık maç saatine göre: maçtan önce iyileşen (ya da çoktan iyileşmiş) oyuncu
    // dizilimde görünür, maçtan sonra iyileşecek olan görünmez.
    const [healed, healsBefore, healsAfter] = [2, 6, 9].map((i) => tactic.lineup[i]!.playerId);
    const until = async (id: string, minutes: number) =>
      db
        .update(players)
        .set({ injuredUntil: inMinutes(minutes) })
        .where(eq(players.id, id));
    await until(healed!, -DAY);
    await until(healsBefore!, 10);
    await until(healsAfter!, DAY);
    const timed = (await opponent(A, cookieA))!.lineup!.starters.map((s) => s.playerId);
    expect(timed).toContain(healed);
    expect(timed).toContain(healsBefore);
    expect(timed).not.toContain(healsAfter);
    await db
      .update(players)
      .set({ injuredUntil: null })
      .where(inArray(players.id, [healed!, healsBefore!, healsAfter!]));
  });

  it("kilitte form ve kondisyon girdiyle dondurulur; rakip dizilimi kesinleşir", async () => {
    const before = await condition(A, cookieA);
    const summary = await runMatchday(db);
    expect(summary.locked).toEqual([first]);
    const { seed } = await fixtureRow(first);
    const frozen = await input(first);
    for (const p of [...frozen.home.players, ...frozen.away.players]) {
      expect(p.form).toBe(dayForm(seed, p.id));
      expect(p.condition).toBe(100);
    }
    // Sahibin gördüğü değerler kilitten sonra da aynı.
    expect(await condition(A, cookieA)).toEqual(before);

    const seen = await opponent(A, cookieA);
    expect(seen!.fixture.status).toBe("locked");
    expect(seen!.lineup!.starters.map((s) => s.playerId)).toEqual(
      frozen.away.tactic.lineup.map((s) => s.playerId),
    );
    // Kayıtlı taktiği olmayan rakibin (A) otomatik dizilimi de kilitle birlikte görünür.
    const other = await opponent(B, cookieB);
    expect(other!.lineup!.starters.map((s) => s.playerId)).toEqual(
      frozen.home.tactic.lineup.map((s) => s.playerId),
    );
  });

  it("maçtan sonra oynayanların kondisyonu düşer; doğrulama paketindeki formlar seed'le uyuşur", async () => {
    const playedAt = inMinutes(31);
    const summary = await runMatchday(db, { now: playedAt });
    expect(summary.played.map((p) => p.fixtureId)).toEqual([first]);

    const frozen = await input(first);
    const starters = frozen.home.tactic.lineup.map((s) => s.playerId);
    const rows = await db.select().from(players).where(eq(players.clubId, A.id));
    for (const row of rows.filter((r) => starters.includes(r.id))) {
      expect(row.condition).toBeLessThan(100);
      expect(row.condition).toBeGreaterThan(0);
      expect(row.conditionAt?.getTime()).toBe(playedAt.getTime());
    }
    // Maç kadrosunda olmayan oyuncu (PAF) dinlenmiş kalır.
    const rested = rows.find((r) => r.id === A.paf)!;
    expect(rested.condition).toBe(100);
    expect(rested.conditionAt).toBeNull();

    const packet = MatchVerificationSchema.parse(
      (await get(`/api/matches/${first}/verification`)).json(),
    );
    const all = [...packet.input.home.players, ...packet.input.away.players];
    expect(all.length).toBeGreaterThanOrEqual(22);
    for (const p of all) {
      expect(p.form).toBe(dayFormFromDigest(sha256(dayFormPreimage(packet.seed, p.id))));
    }
  });

  it("sonraki maça giriş kondisyonu toparlanarak hesaplanır; form yeni maçın seed'inden gelir", async () => {
    const next = await fixtureRow(second);
    const rules = await recoveryRules(db);
    const rows = await db.select().from(players).where(eq(players.clubId, A.id));
    const squad = await condition(A, cookieA);
    expect(squad.fixtureId).toBe(second);
    for (const p of squad.players) {
      const row = rows.find((r) => r.id === p.playerId)!;
      expect(p.form).toBe(effectiveForm(dayForm(next.seed, p.playerId), row.personality));
      expect(p.condition).toBe(
        entryCondition(
          { ...row, stamina: row.attributes.physical.stamina },
          next.scheduledAt,
          rules,
        ),
      );
    }
    // 3 gün sonra: oynayan herkes maç sonundaki değerinden yukarıda (toparlanmış).
    const tired = rows.filter((r) => r.conditionAt !== null).map((r) => r.id);
    expect(tired.length).toBeGreaterThanOrEqual(11);
    const shown = squad.players.filter((p) => tired.includes(p.playerId));
    for (const p of shown) {
      const after = rows.find((r) => r.id === p.playerId)!.condition;
      expect(p.condition).toBeGreaterThan(after);
    }

    // Maç yarın oynansaydı (erteleme/öne alma): daha az toparlanma, girdiye de öyle girer.
    await db
      .update(fixtures)
      .set({ scheduledAt: inMinutes(DAY) })
      .where(eq(fixtures.id, second));
    const sooner = await condition(A, cookieA);
    const less = sooner.players.filter((p) => tired.includes(p.playerId));
    for (const p of less) {
      const later = shown.find((s) => s.playerId === p.playerId)!.condition;
      expect(p.condition).toBeLessThanOrEqual(later);
    }
    // 1 günde kimse tam toparlanamaz (ilk 11 maçı 80'in altında bitirir, günde en çok 12 puan).
    expect(less.some((p) => p.condition < 100)).toBe(true);
    expect(
      less.some((p) => p.condition < shown.find((s) => s.playerId === p.playerId)!.condition),
    ).toBe(true);
    await runMatchday(db, { now: inMinutes(DAY - 30) });
    const frozen = await input(second);
    for (const p of frozen.away.players) {
      expect(p.condition).toBe(sooner.players.find((s) => s.playerId === p.id)!.condition);
    }
    expect(await condition(A, cookieA)).toEqual(sooner);
  });

  it("profesyonelin formu çok kötü çıkmaz (kötü sayılır); girdide çekilen form ve kişilik durur", async () => {
    // İki oyuncuya da "çok kötü" çıkaran bir seed aranır (%5 × %5: birkaç bin denemede bulunur).
    const [pro, other] = C.first as [string, string];
    let seed = "";
    for (let i = 0; seed === "" && i < 200_000; i++) {
      const candidate = `profesyonel-form-${i}`;
      if (dayForm(candidate, pro) === -2 && dayForm(candidate, other) === -2) seed = candidate;
    }
    expect(seed).not.toBe("");
    await db.update(players).set({ personality: "professional" }).where(eq(players.id, pro));
    await db.update(players).set({ personality: "lazy" }).where(eq(players.id, other));
    const id = await addFixture(db, C.id, B.id, 30, "scheduled", 3, seed);

    const formOf = async (playerId: string) =>
      (await condition(C, cookieC)).players.find((p) => p.playerId === playerId)!.form;
    expect((await condition(C, cookieC)).fixtureId).toBe(id);
    expect(await formOf(pro)).toBe(-1);
    expect(await formOf(other)).toBe(-2);

    // Kilit: girdideki form çekilen değerdir (seed'le doğrulanır); kuralı motor kişilikten uygular.
    expect((await runMatchday(db)).locked).toEqual([id]);
    const frozen = await input(id);
    const kinds = await personalities(C);
    expect(frozen.home.players.length).toBeGreaterThanOrEqual(11);
    for (const p of frozen.home.players) {
      expect(p.form).toBe(dayForm(seed, p.id));
      expect(p.personality).toBe(kinds.get(p.id));
    }
    expect(frozen.home.players.find((p) => p.id === pro)).toMatchObject({
      form: -2,
      personality: "professional",
    });
    expect(await formOf(pro)).toBe(-1);
    expect(await formOf(other)).toBe(-2);
  });
});

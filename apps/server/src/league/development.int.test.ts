import {
  Rng,
  computeCurrentAbility,
  developPlayer,
  minutesPlayed,
  type DevelopmentContext,
} from "@kagz/engine";
import {
  ATTRIBUTE_CHANGE_WEEKS,
  ClubTrainingSchema,
  PlayerProfileSchema,
  TrainingReportSchema,
  VisibleAttributesSchema,
  attributeDiff,
  visibleAttributes,
  type Attributes,
  type TrainingFocus,
} from "@kagz/shared";
import { and, asc, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  clubs,
  developmentDays,
  developmentRuns,
  fixtures,
  matchEvents,
  matches,
  playerHistory,
  players,
  settings,
} from "../db/schema";
import { isInjured } from "../domain/discipline";
import { secretSeed } from "../domain/secret-seed";
import { runMatchday } from "../jobs/matchday";
import { getSetting } from "../settings/service";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import {
  developmentRules,
  playingTime,
  ratingFactor,
  runDailyDevelopment,
  runDueDevelopment,
  runRemainingDevelopment,
  runWeeklyDevelopment,
} from "./development";

type Row = typeof players.$inferSelect;

const total = (a: Attributes) =>
  Object.values(a).reduce(
    (sum, group) => sum + Object.values(group as Record<string, number>).reduce((s, v) => s + v, 0),
    0,
  );

const allPlayers = (db: Db) => db.select().from(players).orderBy(players.id);
const historyCount = async (db: Db) =>
  (await db.select({ n: sql<number>`count(*)::int` }).from(playerHistory))[0]!.n;

/** Oynanmış maçlardan oyuncu başına dakika ve maç puanları (sunucudan bağımsız hesap). */
async function playedStats(db: Db) {
  const played = await db.select().from(matches);
  const minutes = new Map<string, number>();
  const ratings = new Map<string, number[]>();
  for (const m of played) {
    const events = await db
      .select()
      .from(matchEvents)
      .where(eq(matchEvents.fixtureId, m.fixtureId))
      .orderBy(matchEvents.seq);
    const perPlayer = minutesPlayed(events as Parameters<typeof minutesPlayed>[0], m.lineups);
    for (const [playerId, value] of Object.entries(perPlayer)) {
      minutes.set(playerId, (minutes.get(playerId) ?? 0) + value);
    }
    for (const r of m.ratings ? [...m.ratings.home, ...m.ratings.away] : []) {
      ratings.set(r.playerId, [...(ratings.get(r.playerId) ?? []), r.rating]);
    }
  }
  return { matches: played.length, minutes, ratings };
}

/**
 * Her oyuncunun motorun formülüyle geliştiğini doğrular: odak, süre, maç puanı, adımın payı ve
 * sapma aynı tohumla yeniden hesaplanır. (2 kulüplü ligde her kulüp her maçı oynar; en çok 4 maç.)
 */
async function expectFormula(
  db: Db,
  before: readonly Row[],
  step: { seed: string; scale?: number; focus: (row: Row) => TrainingFocus },
) {
  const rules = await developmentRules(db);
  const effect = await getSetting(db, "development.ratingEffect");
  const regularShare = await getSetting(db, "development.minutes.regularShare");
  const stats = await playedStats(db);
  expect(stats.matches).toBeLessThanOrEqual(4);
  const after = new Map((await allPlayers(db)).map((p) => [p.id, p]));
  const seen = new Set<string>();
  let rated = 0;
  for (const row of before) {
    const first = row.squad === "first";
    const ratings = stats.ratings.get(row.id) ?? [];
    if (ratings.length > 0) rated++;
    const ctx: DevelopmentContext = {
      focus: step.focus(row),
      // PAF maçı oynanmayan ligde PAF oyuncusu düzenli oynuyor sayılır.
      playingTime: first
        ? playingTime(stats.minutes.get(row.id) ?? 0, stats.matches * 90, regularShare)
        : "regular",
      form: ratingFactor(ratings, effect),
      ...(step.scale !== undefined ? { scale: step.scale } : {}),
    };
    seen.add(ctx.playingTime);
    const expected = developPlayer(
      {
        age: row.age,
        position: row.position,
        attributes: row.attributes,
        progress: row.attributeProgress,
        potential: row.potential,
        growthRate: row.growthRate,
        personality: row.personality,
      },
      ctx,
      rules,
      new Rng(secretSeed(`kagz-development:${step.seed}:${row.id}`)),
    );
    const now = after.get(row.id)!;
    expect(now.attributes).toEqual(expected.attributes);
    expect(now.attributeProgress).toEqual(expected.progress);
    expect(now.currentAbility).toBe(expected.currentAbility);
  }
  return { seen, rated };
}

const HIDDEN = ["attributeProgress", "attribute_progress", "growthRate", 'potential"'];

describe("oynama durumu (S faktörü)", () => {
  it("dakikaların en az yarısı düzenli, altı az, sıfır hiç", () => {
    expect(playingTime(360, 360, 0.5)).toBe("regular");
    expect(playingTime(180, 360, 0.5)).toBe("regular");
    expect(playingTime(179, 360, 0.5)).toBe("partial");
    expect(playingTime(1, 360, 0.5)).toBe("partial");
    expect(playingTime(0, 360, 0.5)).toBe("none");
    // Kulübün hiç maçı yoksa oynamış sayılmaz.
    expect(playingTime(0, 0, 0.5)).toBe("none");
  });
});

describe("maç puanı çarpanı", () => {
  const effect = { neutral: 6.5, perPoint: 0.1, min: 0.85, max: 1.15 };
  it("ortalama 6,5'ten her puan %10; 0,85–1,15 arası; puanı olmayan nötr", () => {
    expect(ratingFactor([], effect)).toBe(1);
    expect(ratingFactor([6.5], effect)).toBeCloseTo(1, 9);
    expect(ratingFactor([7.5], effect)).toBeCloseTo(1.1, 9);
    expect(ratingFactor([7, 6], effect)).toBeCloseTo(1, 9);
    expect(ratingFactor([5.5], effect)).toBeCloseTo(0.9, 9);
    expect(ratingFactor([8, 9], effect)).toBe(1.15);
    expect(ratingFactor([3], effect)).toBe(0.85);
  });
});

describe.runIf(HAS_TEST_DB)("haftalık gelişim (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let cookieA: string;
  let cookieB: string;

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    // Büyük anlar kapalı: maçta potansiyeli artan oyuncu, aşağıdaki yeniden hesaplamayı bozmasın.
    await db.insert(settings).values({ key: "bigMoments.baseChance", value: 0 });
    app = await buildApp({ db, config: testConfig });
    cookieA = await login(app, A.email);
    cookieB = await login(app, B.email);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const call = (method: "GET" | "PUT", url: string, cookie?: string, payload?: unknown) =>
    app.inject({
      method,
      url,
      headers: cookie ? { cookie } : {},
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });

  it("antrenman odağı: yalnızca sahibi görür ve değiştirir; hiç seçilmediyse dengeli", async () => {
    const url = `/api/clubs/${A.id}/training`;
    expect((await call("GET", url)).statusCode).toBe(401);
    expect((await call("GET", url, cookieB)).statusCode).toBe(403);
    expect((await call("PUT", url, cookieB, { focus: "physical" })).statusCode).toBe(403);
    expect(ClubTrainingSchema.parse((await call("GET", url, cookieA)).json())).toEqual({
      clubId: A.id,
      focus: "balanced",
      updatedAt: null,
      rates: { focus: 1.2, other: 0.93 },
    });
    // Çalışma oranları ayardan gelir.
    await db.insert(settings).values({ key: "training.focusMultiplier", value: 1.3 });
    try {
      const read = ClubTrainingSchema.parse((await call("GET", url, cookieA)).json());
      expect(read.rates).toEqual({ focus: 1.3, other: 0.93 });
    } finally {
      await db.delete(settings).where(eq(settings.key, "training.focusMultiplier"));
    }
    expect((await call("PUT", url, cookieA, { focus: "kondisyon" })).statusCode).toBe(400);
    const saved = ClubTrainingSchema.parse(
      (await call("PUT", url, cookieA, { focus: "technical" })).json(),
    );
    expect(saved).toMatchObject({ clubId: A.id, focus: "technical" });
    expect(saved.updatedAt).not.toBeNull();
    expect(ClubTrainingSchema.parse((await call("GET", url, cookieA)).json())).toEqual(saved);
  });

  it("tam hafta bir kez işlenir; formül odak, süre, maç puanı ve sapmayla yeniden hesaplanır", async () => {
    // Maç günü işi ilk maç gününde gelişim çalıştırmaz (günlük gelişim ertesi gün başlar).
    await addFixture(db, A.id, B.id, -1, "scheduled", 1);
    const summary = await runMatchday(db);
    expect(summary.played).toHaveLength(1);
    expect(summary.developed).toEqual([]);
    expect(await historyCount(db)).toBe(0);

    const before = await allPlayers(db);
    expect(await runWeeklyDevelopment(db, 1, 1)).toBe(before.length);
    const [run] = await db.select().from(developmentRuns);
    expect(run).toMatchObject({ season: 1, week: 1, players: before.length });
    expect(await historyCount(db)).toBe(before.length);
    // İkinci kez çalışmaz.
    expect(await runWeeklyDevelopment(db, 1, 1)).toBeNull();
    expect(await historyCount(db)).toBe(before.length);

    const { seen, rated } = await expectFormula(db, before, {
      seed: "1:1",
      // A'nın odağı teknik (önceki test), B dengeli; PAF'ın odağı ayrı (seçilmedi: dengeli).
      focus: (row) => (row.squad === "first" && row.clubId === A.id ? "technical" : "balanced"),
    });
    // Kadroda hem düzenli oynayan hem hiç oynamayan var; oynayanların maç puanı var.
    expect(seen.has("regular")).toBe(true);
    expect(seen.has("none")).toBe(true);
    expect(rated).toBeGreaterThanOrEqual(22);
  });

  it("sezon boyunca: gençler gelişir, 29 yaş ve üstü değişmez, kimse potansiyelini geçmez", async () => {
    const start = new Map((await allPlayers(db)).map((p) => [p.id, p]));
    for (let week = 2; week <= 12; week++) {
      expect(await runWeeklyDevelopment(db, 1, week)).toBe(start.size);
    }
    const end = await allPlayers(db);
    let grown = 0;
    for (const row of end) {
      const was = start.get(row.id)!;
      expect(row.currentAbility).toBe(computeCurrentAbility(row.attributes, row.position));
      expect(row.currentAbility).toBeLessThanOrEqual(row.potential);
      // Gelişim hiçbir özelliği düşürmez (gerileme yaşlanmanın işidir).
      expect(total(row.attributes)).toBeGreaterThanOrEqual(total(was.attributes));
      if (row.age >= 29) expect(row.attributes).toEqual(was.attributes);
      else if (total(row.attributes) > total(was.attributes)) grown++;
    }
    // Potansiyeline uzak gençler toplamda belirgin gelişir (tek tek sapma rastgeledir).
    const young = end.filter(
      (p) => p.age <= 24 && start.get(p.id)!.currentAbility < p.potential - 5,
    );
    expect(young.length).toBeGreaterThan(3);
    const points = young.reduce(
      (sum, p) => sum + total(p.attributes) - total(start.get(p.id)!.attributes),
      0,
    );
    expect(points).toBeGreaterThanOrEqual(5);
    expect(grown).toBeGreaterThan(0);

    // Geçmiş: her hafta, her oyuncu için bir kayıt (oyuncu profilindeki grafik bundan çizilir).
    const weeks = await db
      .select({ week: playerHistory.week, n: sql<number>`count(*)::int` })
      .from(playerHistory)
      .where(eq(playerHistory.season, 1))
      .groupBy(playerHistory.week);
    expect(weeks).toHaveLength(12);
    expect(weeks.every((w) => w.n === end.length)).toBe(true);
    const one = end[0]!;
    const [last] = await db
      .select()
      .from(playerHistory)
      .where(and(eq(playerHistory.playerId, one.id), eq(playerHistory.week, 12)));
    // Kayıt görünen değeri tutar: tam puan + ara puan (GAME_DESIGN › Ara puanlar).
    const visibleOne = visibleAttributes(one.attributes, one.attributeProgress);
    expect(last).toMatchObject({ currentAbility: one.currentAbility, attributes: visibleOne });
    expect(VisibleAttributesSchema.safeParse(last!.attributes).success).toBe(true);

    // Gelişim okları: güncel özellik eksi 4 hafta önceki kayıt; yalnızca değişenler.
    const [eight] = await db
      .select()
      .from(playerHistory)
      .where(and(eq(playerHistory.playerId, one.id), eq(playerHistory.week, 8)));
    const body = PlayerProfileSchema.parse(
      (await call("GET", `/api/players/${one.id}`, cookieA)).json(),
    );
    expect(body.attributeChanges).toEqual({
      weeks: ATTRIBUTE_CHANGE_WEEKS,
      changes: attributeDiff(visibleOne, eight!.attributes),
    });
    // İstemciye giden özellik de aynı görünen değerdir; ham ilerleme gitmez.
    expect(body.player.attributes).toEqual(visibleOne);
    const grownYoung = young.find((p) => total(p.attributes) > total(start.get(p.id)!.attributes));
    if (grownYoung) {
      const r = PlayerProfileSchema.parse(
        (await call("GET", `/api/players/${grownYoung.id}`, cookieA)).json(),
      );
      expect(Object.values(r.attributeChanges!.changes).every((d) => d > 0)).toBe(true);
    }

    // Gizli ilerleme hiçbir yanıtta yok.
    for (const url of [`/api/clubs/${A.id}`, `/api/players/${A.first[0]}`]) {
      const res = await call("GET", url, cookieA);
      expect(res.statusCode).toBe(200);
      for (const hidden of HIDDEN) expect(res.body).not.toContain(hidden);
    }
  });
});

/** Lig saatiyle (Europe/Istanbul, UTC+3) bir an. */
const at = (day: string, time: string) => new Date(`${day}T${time}:00+03:00`);
const dayOf = (offset: number) =>
  new Date(Date.UTC(2027, 2, 1 + offset)).toISOString().slice(0, 10);

describe.runIf(HAS_TEST_DB)("günlük gelişim ve antrenman raporu (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let cookieA: string;
  let cookieB: string;
  // Takvim: 1. hafta 1 Mart, 2. hafta 3 Mart, 3. hafta 5 Mart (maçlar 18:00).
  const [d0, d1, d2, d4, d5] = [0, 1, 2, 4, 5].map(dayOf) as [
    string,
    string,
    string,
    string,
    string,
  ];

  const fixtureOn = async (home: string, away: string, day: string, round: number) => {
    const id = await addFixture(db, home, away, 0, "scheduled", round);
    await db
      .update(fixtures)
      .set({ scheduledAt: at(day, "18:00") })
      .where(eq(fixtures.id, id));
    return id;
  };
  const days = () =>
    db
      .select()
      .from(developmentDays)
      .where(eq(developmentDays.season, 1))
      .orderBy(asc(developmentDays.day));

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    // Rapor testi A'da görünen değişim bekler. Gelişim tohumu rastgele oyuncu id'sine bağlı olduğu
    // için potansiyeline yakın ya da 29 yaş üstü kadroda nadiren kimse değişmezdi. A'nın oyuncuları
    // genç ve potansiyeline uzak olsun: her koşuda kadronun çoğu değişir.
    await db
      .update(players)
      .set({ age: 19, potential: sql`least(99, ${players.currentAbility} + 30)` })
      .where(eq(players.clubId, A.id));
    await db.insert(settings).values({ key: "bigMoments.baseChance", value: 0 });
    await db.update(clubs).set({ trainingFocus: "physical" }).where(eq(clubs.id, A.id));
    await fixtureOn(A.id, B.id, d0, 1);
    await fixtureOn(B.id, A.id, d2, 2);
    await fixtureOn(A.id, B.id, d4, 3);
    app = await buildApp({ db, config: testConfig });
    cookieA = await login(app, A.email);
    cookieB = await login(app, B.email);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const report = (clubId: string, cookie?: string) =>
    app.inject({
      method: "GET",
      url: `/api/clubs/${clubId}/training/report`,
      headers: cookie ? { cookie } : {},
    });

  it("ilk maç gününe kadar gelişim yok; rapor boş ve yalnızca sahibine açık", async () => {
    expect((await report(A.id)).statusCode).toBe(401);
    expect((await report(A.id, cookieB)).statusCode).toBe(403);
    const empty = await report(A.id, cookieA);
    expect(empty.statusCode).toBe(200);
    expect(TrainingReportSchema.parse(empty.json())).toEqual({
      clubId: A.id,
      day: null,
      trained: 0,
      players: [],
    });

    expect(await runDailyDevelopment(db, 1, at(dayOf(-1), "07:00"))).toBeNull();
    const summary = await runMatchday(db, { now: at(d0, "18:01") });
    expect(summary.played).toHaveLength(1);
    expect(summary.developed).toEqual([]);
    // Maçtaki rastgele sakatlıklar silinir: sakat oyuncu ertesi günün antrenmanını kaçırırdı.
    await db.update(players).set({ injuredUntil: null });
    expect(await runDailyDevelopment(db, 1, at(d0, "23:00"))).toBeNull();
    expect(await historyCount(db)).toBe(0);
  });

  it("ertesi gün 06:00'da bir kez; kalan haftalık gelişim kalan günlere bölünür; formül aynı tohumla", async () => {
    const before = await allPlayers(db);
    expect(await runDailyDevelopment(db, 1, at(d1, "05:59"))).toBeNull();
    expect(await runDueDevelopment(db, at(d1, "06:00"))).toEqual([d1]);
    expect(await runDueDevelopment(db, at(d1, "21:00"))).toEqual([]);
    expect(await runDailyDevelopment(db, 1, at(d1, "22:00"))).toBeNull();

    // 3 hafta, 4 gün kaldı (2–5 Mart): bugünün payı 3/4 hafta.
    const [row] = await days();
    expect(row).toMatchObject({ season: 1, day: d1, players: before.length });
    expect(row!.scale).toBeCloseTo(0.75, 9);
    const history = await db.select().from(playerHistory);
    expect(history).toHaveLength(before.length);
    // Kayıtlar günü ve tamamlanmış son lig haftasını taşır.
    expect(history.every((h) => h.day === d1 && h.week === 1)).toBe(true);

    const { seen, rated } = await expectFormula(db, before, {
      seed: `1:${d1}`,
      scale: 0.75,
      focus: (p) => (p.squad === "first" && p.clubId === A.id ? "physical" : "balanced"),
    });
    expect(seen.has("regular")).toBe(true);
    expect(rated).toBeGreaterThanOrEqual(22);
  });

  it("çalışmayan gün kalan günlere eklenir; sezon sonu kalanı tamamlar; toplam hafta sayısı kadar", async () => {
    // 2. hafta maçı oynanır, aynı çalışmada o günün gelişimi de işlenir: 2,25 hafta / 3 gün.
    const summary = await runMatchday(db, { now: at(d2, "18:01") });
    expect(summary.played).toHaveLength(1);
    expect(summary.developed).toEqual([d2]);
    // Sakat oyuncu antrenman yapmaz: o günün gelişimi işlenmez, kaydı yazılmaz. Maçtaki rastgele
    // sakatlıklar silinir; rapor testi A'ya baktığı için sakat oyuncu B'den.
    await db.update(players).set({ injuredUntil: null });
    const injuredId = B.first[3]!;
    await db
      .update(players)
      .set({ injuredUntil: at(d5, "12:00") })
      .where(eq(players.id, injuredId));
    const [injuredBefore] = await db.select().from(players).where(eq(players.id, injuredId));
    // 4 Mart'ta sunucu çalışmadı; 5 Mart son gün: kalan 1,5 hafta bugüne.
    const fit = (await allPlayers(db)).filter((p) => !isInjured(p.injuredUntil, at(d4, "07:00")));
    expect(await runDailyDevelopment(db, 1, at(d4, "07:00"))).toBe(fit.length);
    const [injuredAfter] = await db.select().from(players).where(eq(players.id, injuredId));
    expect(injuredAfter!.attributes).toEqual(injuredBefore!.attributes);
    expect(injuredAfter!.currentAbility).toBe(injuredBefore!.currentAbility);
    const injuredHistory = await db
      .select()
      .from(playerHistory)
      .where(and(eq(playerHistory.playerId, injuredId), eq(playerHistory.day, d4)));
    expect(injuredHistory).toHaveLength(0);
    expect((await days()).map((d) => [d.day, Number(d.scale.toFixed(9))])).toEqual([
      [d1, 0.75],
      [d2, 0.75],
      [d4, 1.5],
    ]);
    // Kalan yok: sonraki gün de sezon sonu da bir şey yapmaz.
    expect(await runDailyDevelopment(db, 1, at(d5, "07:00"))).toBeNull();
    expect(
      await db.transaction((tx) =>
        runRemainingDevelopment(tx as unknown as Db, 1, at(d4, "20:00")),
      ),
    ).toBe(0);

    // Takvime hafta eklendi ama günü gelmeden sezon kapanıyor: kalan tek adımda bugünün kaydına.
    await fixtureOn(B.id, A.id, dayOf(6), 4);
    const count = await db.transaction((tx) =>
      runRemainingDevelopment(tx as unknown as Db, 1, at(d4, "20:00")),
    );
    // Sezon sonu kalanı tam adım: sakat oyuncu da işlenir (yalnızca günlük antrenman atlanır).
    expect(count).toBe((await allPlayers(db)).length);
    const rows = await days();
    expect(rows.find((d) => d.day === d4)!.scale).toBeCloseTo(2.5, 9);
    expect(rows.reduce((s, d) => s + d.scale, 0)).toBeCloseTo(4, 9);
    expect(await runDailyDevelopment(db, 1, at(d5, "07:00"))).toBeNull();
  });

  it("antrenman raporu: son günün görünen değişimi, yalnızca değişenler; gizli değer yok", async () => {
    const res = await report(A.id, cookieA);
    expect(res.statusCode).toBe(200);
    for (const hidden of HIDDEN) expect(res.body).not.toContain(hidden);
    const body = TrainingReportSchema.parse(res.json());
    const roster = await db.select().from(players).where(eq(players.clubId, A.id));
    expect(body).toMatchObject({ clubId: A.id, day: d4, trained: roster.length });

    // Beklenen: 5 Mart'ın son kaydı ile o günden önceki son kayıt (3 Mart) arasındaki fark.
    const expected = new Map<string, { abilityChange: number; changes: object }>();
    for (const p of roster) {
      const rows = await db
        .select()
        .from(playerHistory)
        .where(eq(playerHistory.playerId, p.id))
        .orderBy(asc(playerHistory.id));
      const today = rows.filter((r) => r.day === d4);
      expect(today).toHaveLength(2);
      const prev = rows.filter((r) => r.id < today[0]!.id).at(-1)!;
      // 3 Mart maçında sakatlanan oyuncu o günün antrenmanını kaçırır: önceki kaydı 2 Mart'tır.
      expect([d1, d2]).toContain(prev.day);
      const last = today.at(-1)!;
      const changes = attributeDiff(last.attributes, prev.attributes);
      const abilityChange = last.currentAbility - prev.currentAbility;
      if (abilityChange !== 0 || Object.keys(changes).length > 0) {
        expected.set(p.id, { abilityChange, changes });
      }
    }
    // 2,5 haftalık gelişimde kadroda değişen mutlaka olur.
    expect(expected.size).toBeGreaterThan(0);
    expect(body.players).toHaveLength(expected.size);
    for (const entry of body.players) {
      const p = roster.find((r) => r.id === entry.playerId)!;
      expect(entry).toEqual({
        playerId: p.id,
        firstName: p.firstName,
        lastName: p.lastName,
        position: p.position,
        squad: p.squad,
        currentAbility: p.currentAbility,
        ...expected.get(p.id),
      });
    }
    // En çok gelişen önde.
    const deltas = body.players.map((e) => e.abilityChange);
    expect(deltas).toEqual([...deltas].sort((a, b) => b - a));
  });

  it("gelişim okları günlük kayıtlarda da haftanın son kaydıyla karşılaştırır", async () => {
    const one = (await db.select().from(players).where(eq(players.clubId, A.id)))[0]!;
    // Kayıtlar: 2 Mart (1. hafta), 3 ve 5 Mart (2. hafta). Karşılaştırma 1. haftanın son kaydıyla.
    const [weekOne] = await db
      .select()
      .from(playerHistory)
      .where(and(eq(playerHistory.playerId, one.id), eq(playerHistory.day, d1)));
    const res = await app.inject({
      method: "GET",
      url: `/api/players/${one.id}`,
      headers: { cookie: cookieA },
    });
    const body = PlayerProfileSchema.parse(res.json());
    expect(body.attributeChanges).toEqual({
      weeks: 1,
      changes: attributeDiff(
        visibleAttributes(one.attributes, one.attributeProgress),
        weekOne!.attributes,
      ),
    });
    // MY grafiği bu sezon için güncel MY'yi gösterir (günlük kayıtlar ayrı nokta olmaz).
    expect(body.history).toEqual([{ season: 1, age: one.age, currentAbility: one.currentAbility }]);
  });
});

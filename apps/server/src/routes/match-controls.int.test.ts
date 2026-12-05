import {
  CancelSeasonResponseSchema,
  CreatedBotClubSchema,
  cupBracket,
  FixtureSchema,
  MatchDetailSchema,
  SeasonPlanSchema,
  StandingsSchema,
  StartSeasonResponseSchema,
  type DivisionMap,
} from "@kagz/shared";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  auditLog,
  budgetTransactions,
  clubs,
  cupRounds,
  cupTies,
  fixtures,
  matchInputs,
  matches,
  seasons,
  settings,
  users,
} from "../db/schema";
import { coupons } from "../db/schema-social";
import { runMatchday } from "../jobs/matchday";
import { isFinished } from "../league/fixture-status";
import { seasonClubIds, startSeason } from "../league/service";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, login, seedTestLeague, testConfig, type TestClub } from "../test/league";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let clubsOf: TestClub[];
let adminCookie: string;
let ownerCookie: string;

const REASON = "Sunucu arızası: maç oynanamadı";
const UNKNOWN = "00000000-0000-4000-8000-000000000000";
const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);

describe.runIf(HAS_TEST_DB)("admin maç ve lig kontrolleri (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    clubsOf = await seedTestLeague(db, 4);
    await db.insert(settings).values([
      { key: "league.teams", value: 4 },
      { key: "auction.enabled", value: false },
    ]);
    app = await buildApp({ db, config: testConfig });
    adminCookie = await login(app, await addAdmin(db));
    ownerCookie = await login(app, clubsOf[0]!.email);
    await startSeason(db, { startsOn: inDays(7), actor: null });
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const call = (method: "GET" | "POST", url: string, payload?: unknown, cookie = adminCookie) =>
    app.inject({
      method,
      url: `/api${url}`,
      headers: cookie ? { cookie } : {},
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });
  const cancel = (id: string, body: object, cookie?: string) =>
    call("POST", `/admin/fixtures/${id}/cancel`, { reason: REASON, ...body }, cookie);
  const errorCode = (res: Awaited<ReturnType<typeof call>>) => res.json().error.code as string;
  const seasonFixtures = (competition: "league" | "cup") =>
    db
      .select()
      .from(fixtures)
      .where(and(eq(fixtures.season, 1), eq(fixtures.competition, competition)))
      .orderBy(asc(fixtures.round), asc(fixtures.scheduledAt), asc(fixtures.id));
  const moneyOf = (fixtureId: string) =>
    db.select().from(budgetTransactions).where(eq(budgetTransactions.reference, fixtureId));
  const audits = (action: string) =>
    db.select().from(auditLog).where(eq(auditLog.action, action)).orderBy(asc(auditLog.id));
  const standings = async () =>
    StandingsSchema.parse((await call("GET", "/standings", undefined, ownerCookie)).json());

  it("yalnızca admin; gövde ve maç denetlenir", async () => {
    const [f] = await seasonFixtures("league");
    expect((await cancel(f!.id, { mode: "void" }, "")).statusCode).toBe(401);
    expect((await cancel(f!.id, { mode: "void" }, ownerCookie)).statusCode).toBe(403);
    // Oynanmamış iptalde kazanan seçilmez; hükmende seçilir.
    expect((await cancel(f!.id, { mode: "void", winner: "home" })).statusCode).toBe(400);
    expect((await cancel(f!.id, { mode: "forfeit" })).statusCode).toBe(400);
    expect((await cancel(f!.id, { mode: "void", reason: "" })).statusCode).toBe(400);
    expect((await cancel(UNKNOWN, { mode: "void" })).statusCode).toBe(404);
    const season = { season: 1, reason: REASON };
    expect((await call("POST", "/admin/seasons/current/cancel", season, "")).statusCode).toBe(401);
    expect(
      (await call("POST", "/admin/seasons/current/cancel", season, ownerCookie)).statusCode,
    ).toBe(403);
    expect(
      (
        await call(
          "POST",
          "/admin/seasons/current/restart",
          { ...season, startsOn: inDays(9) },
          ownerCookie,
        )
      ).statusCode,
    ).toBe(403);
    expect(await audits("fixture.cancel")).toHaveLength(0);
  });

  it("oynanmamış say: maç iptal, kimse puan almaz; maaş ve bakım kesilir, gelir ve prim yok", async () => {
    const [f] = await seasonFixtures("league");
    const res = await cancel(f!.id, { mode: "void" });
    expect(res.statusCode).toBe(200);
    const fixture = FixtureSchema.parse(res.json());
    expect(fixture).toMatchObject({ id: f!.id, status: "cancelled", score: null });
    expect(fixture.forfeit).toBeUndefined();

    const money = await moneyOf(f!.id);
    const kinds = new Set(money.map((m) => m.kind));
    expect(kinds.has("playerWages")).toBe(true);
    expect(kinds.has("tickets")).toBe(false);
    expect(kinds.has("performance")).toBe(false);
    expect(money.every((m) => m.amount < 0)).toBe(true);

    const rows = (await standings()).rows;
    expect(rows.every((r) => r.played === 0 && r.points === 0)).toBe(true);
    const [audit] = await audits("fixture.cancel");
    expect(audit).toMatchObject({
      target: f!.id,
      before: { status: "scheduled" },
      after: { mode: "void", reason: REASON },
    });
    expect(audit!.after).not.toHaveProperty("score");

    // İptal edilen maç yeniden iptal edilmez, ertelenmez.
    const again = await cancel(f!.id, { mode: "forfeit", winner: "home" });
    expect(again.statusCode).toBe(409);
    expect(errorCode(again)).toBe("fixture_not_cancellable");
  });

  it("hükmen: 3-0 tabloda; olay, istatistik, seed, doğrulama ve tekrar yok", async () => {
    const f = (await seasonFixtures("league"))[1]!;
    // Kilitli maç da iptal edilir; dondurulan girdi silinir.
    await db.update(fixtures).set({ status: "locked" }).where(eq(fixtures.id, f.id));
    const res = await cancel(f.id, { mode: "forfeit", winner: "away" });
    expect(res.statusCode).toBe(200);
    expect(FixtureSchema.parse(res.json())).toMatchObject({
      status: "played",
      forfeit: true,
      score: { home: 0, away: 3 },
      inputHash: null,
    });
    expect(await db.select().from(matchInputs).where(eq(matchInputs.fixtureId, f.id))).toEqual([]);

    const rows = (await standings()).rows;
    const away = rows.find((r) => r.clubId === f.awayClubId)!;
    const home = rows.find((r) => r.clubId === f.homeClubId)!;
    expect(away).toMatchObject({ played: 1, won: 1, points: 3, goalsFor: 3, goalsAgainst: 0 });
    expect(home).toMatchObject({ played: 1, lost: 1, points: 0, goalsAgainst: 3 });

    const detail = MatchDetailSchema.parse(
      (await call("GET", `/matches/${f.id}`, undefined, ownerCookie)).json(),
    );
    expect(detail).toMatchObject({ seed: null, stats: null, lineups: null, events: [] });
    expect(detail.fixture).toMatchObject({ forfeit: true, score: { home: 0, away: 3 } });
    const verify = await call("GET", `/matches/${f.id}/verification`, undefined, ownerCookie);
    expect(verify.statusCode).toBe(409);
    expect(errorCode(verify)).toBe("match_not_played");
    expect((await call("GET", `/matches/${f.id}/replay`, undefined, ownerCookie)).statusCode).toBe(
      404,
    );

    const kinds = new Set((await moneyOf(f.id)).map((m) => m.kind));
    expect(kinds.has("tickets") || kinds.has("performance")).toBe(false);
    expect(kinds.has("playerWages")).toBe(true);
    const [, audit] = await audits("fixture.cancel");
    expect(audit).toMatchObject({
      before: { status: "locked" },
      after: { mode: "forfeit", score: "0–3", reason: REASON },
    });
  });

  it("haftanın bütün maçları iptal ya da hükmense hafta biter (oynanacak maç kalmaz)", async () => {
    const week1 = (await seasonFixtures("league")).filter((f) => f.round === 1);
    expect(week1).toHaveLength(2);
    expect(week1.every((f) => isFinished(f.status))).toBe(true);
    const summary = await runMatchday(db, { now: new Date() });
    expect(summary.failed).toEqual([]);
    expect(summary.played).toEqual([]);
  });

  it("kupa maçı yalnızca hükmen iptal edilir; hükmen kazanan turu geçer", async () => {
    const [cup] = await seasonFixtures("cup");
    const voided = await cancel(cup!.id, { mode: "void" });
    expect(voided.statusCode).toBe(409);
    expect(errorCode(voided)).toBe("fixture_not_cancellable");
    expect((await cancel(cup!.id, { mode: "forfeit", winner: "home" })).statusCode).toBe(200);
    const [tie] = await db.select().from(cupTies).where(eq(cupTies.fixtureId, cup!.id));
    expect(tie?.winnerClubId).toBe(cup!.homeClubId);
  });

  it("ligi yeniden başlat: sonuçlar silinir, bekleyen kulüp girer, bütçe ve iddialar korunur", async () => {
    // Sezon sürerken kurulan kulüp sonraki sezonu bekler.
    const created = await call("POST", "/admin/clubs", {
      name: "Yeni Gelen",
      shortName: "YNG",
      primaryColor: "#123456",
      secondaryColor: "#FEDCBA",
      stadiumName: "Yeni Arena",
      strength: "weak",
    });
    const newcomer = CreatedBotClubSchema.parse(created.json()).club.id;
    expect(await seasonClubIds(db, 1)).not.toContain(newcomer);

    // Hükmen maça ve silinecek bir maça oynanmış açık kuponlar iade edilir.
    const [user] = await db.select({ id: users.id }).from(users).limit(1);
    const forfeited = (await seasonFixtures("league"))[1]!;
    const later = (await seasonFixtures("league")).find((f) => f.round === 3)!;
    const pick = (fixtureId: string) => ({
      fixtureId,
      market: "result" as const,
      pick: "home",
      banko: false,
      odds: 2,
      playerName: null,
    });
    const placed = await db
      .insert(coupons)
      .values([
        { userId: user!.id, stake: 100, selections: [pick(forfeited.id)] },
        { userId: user!.id, stake: 50, selections: [pick(later.id)] },
      ])
      .returning({ id: coupons.id });

    const moneyBefore = (
      await db.select({ id: budgetTransactions.id }).from(budgetTransactions)
    ).map((t) => t.id);
    const [old] = await db.select().from(seasons).where(eq(seasons.season, 1));
    const body = { season: 1, startsOn: inDays(14), reason: REASON };

    const wrong = await call("POST", "/admin/seasons/current/restart", { ...body, season: 2 });
    expect(wrong.statusCode).toBe(409);
    expect(errorCode(wrong)).toBe("season_mismatch");
    const past = await call("POST", "/admin/seasons/current/restart", {
      ...body,
      startsOn: inDays(-1),
    });
    expect(past.statusCode).toBe(400);
    await db.update(fixtures).set({ status: "live" }).where(eq(fixtures.id, later.id));
    const live = await call("POST", "/admin/seasons/current/restart", body);
    expect(live.statusCode).toBe(409);
    expect(errorCode(live)).toBe("match_live");
    await db.update(fixtures).set({ status: "scheduled" }).where(eq(fixtures.id, later.id));

    const res = await call("POST", "/admin/seasons/current/restart", body);
    expect(res.statusCode).toBe(200);
    // 5 kulüp, çift devre: 20 lig maçı.
    expect(StartSeasonResponseSchema.parse(res.json())).toEqual({ season: 1, fixtureCount: 20 });

    const all = await db.select().from(fixtures).where(eq(fixtures.season, 1));
    expect(all.every((f) => f.status === "scheduled" && !f.forfeit)).toBe(true);
    expect(all.some((f) => f.id === forfeited.id || f.id === later.id)).toBe(false);
    expect(await seasonClubIds(db, 1)).toContain(newcomer);
    expect(
      await db
        .select()
        .from(matches)
        .where(
          inArray(
            matches.fixtureId,
            all.map((f) => f.id),
          ),
        ),
    ).toEqual([]);
    expect((await standings()).rows.every((r) => r.played === 0)).toBe(true);
    expect(await db.select().from(cupRounds).where(eq(cupRounds.season, 1))).toHaveLength(
      cupBracket(5).rounds.length,
    );
    const [row] = await db.select().from(seasons).where(eq(seasons.season, 1));
    expect(row).toMatchObject({ startsOn: body.startsOn, endedAt: null, cancelledAt: null });
    expect(row!.drawSeed).not.toBe(old!.drawSeed);
    // İlk maç yeni başlangıç gününden önce değil.
    const first = Math.min(...all.map((f) => f.scheduledAt.getTime()));
    expect(first).toBeGreaterThanOrEqual(Date.parse(`${body.startsOn}T00:00:00Z`) - 86_400_000);

    // Bütçe hareketleri geri alınmaz; yeni kulübe açılış bakiyesi ve lig geliri yazılır.
    const moneyAfter = await db.select().from(budgetTransactions);
    expect(moneyBefore.every((id) => moneyAfter.some((t) => t.id === id))).toBe(true);
    expect(moneyAfter.some((t) => t.clubId === newcomer && t.kind === "leagueShare")).toBe(true);

    // Açık kuponlar iade edildi (seçimler void, ödeme = yatırılan).
    const settled = await db
      .select()
      .from(coupons)
      .where(
        inArray(
          coupons.id,
          placed.map((c) => c.id),
        ),
      )
      .orderBy(asc(coupons.stake));
    expect(settled.map((c) => [c.status, c.payout])).toEqual([
      ["won", 50],
      ["won", 100],
    ]);
    expect(settled.every((c) => c.selections.every((s) => s.status === "void"))).toBe(true);

    const [audit] = await audits("season.restart");
    expect(audit).toMatchObject({
      target: "1",
      before: { startsOn: old!.startsOn },
      after: { startsOn: body.startsOn, fixtureCount: 20, reason: REASON, joined: 1 },
    });
  }, 60_000);

  it("ligi iptal et: kalan maçlar iptal, sezon şampiyonsuz kapanır; yeni sezon başlatılabilir", async () => {
    const body = { season: 1, reason: REASON };
    const wrong = await call("POST", "/admin/seasons/current/cancel", { ...body, season: 3 });
    expect(wrong.statusCode).toBe(409);
    expect(errorCode(wrong)).toBe("season_mismatch");
    const [one] = await seasonFixtures("league");
    await db.update(fixtures).set({ status: "live" }).where(eq(fixtures.id, one!.id));
    const live = await call("POST", "/admin/seasons/current/cancel", body);
    expect(live.statusCode).toBe(409);
    expect(errorCode(live)).toBe("match_live");
    // O maç oynanmış sayılsın: iptal oynanmış maçlara dokunmaz.
    await db.update(fixtures).set({ status: "played" }).where(eq(fixtures.id, one!.id));
    await db.insert(matches).values({
      fixtureId: one!.id,
      homeScore: 2,
      awayScore: 1,
      stats: {
        possession: { home: 50, away: 50 },
        shots: { home: 5, away: 4 },
        shotsOnTarget: { home: 3, away: 2 },
        xg: { home: 1.5, away: 1 },
        fouls: { home: 3, away: 3 },
        corners: { home: 2, away: 2 },
      },
      lineups: { home: [], away: [] },
      engineInput: {},
      positions: [],
    });
    const open = (await db.select().from(fixtures).where(eq(fixtures.season, 1))).length - 1;

    const res = await call("POST", "/admin/seasons/current/cancel", body);
    expect(res.statusCode).toBe(200);
    expect(CancelSeasonResponseSchema.parse(res.json())).toEqual({
      season: 1,
      cancelledCount: open,
    });
    const after = await db.select().from(fixtures).where(eq(fixtures.season, 1));
    expect(after.filter((f) => f.status === "cancelled")).toHaveLength(open);
    expect(after.find((f) => f.id === one!.id)?.status).toBe("played");
    const [row] = await db.select().from(seasons).where(eq(seasons.season, 1));
    expect(row?.cancelledAt).not.toBeNull();
    const [audit] = await audits("season.cancel");
    expect(audit).toMatchObject({
      target: "1",
      after: { cancelledCount: open, reason: REASON },
    });

    // Bir kez iptal edilir; iptal edilen lig yeniden başlatılmaz.
    const again = await call("POST", "/admin/seasons/current/cancel", body);
    expect(errorCode(again)).toBe("season_mismatch");
    const restart = await call("POST", "/admin/seasons/current/restart", {
      ...body,
      startsOn: inDays(20),
    });
    expect(errorCode(restart)).toBe("season_mismatch");

    // Ödül töreni açılmaz. İptal edilen sezonu maç günü işi kapatmaz (numarası yeniden
    // kullanılabilsin diye); yeni sezon başlarken kapanır (GAME_DESIGN › Yeni sezonun numarası).
    const summary = await runMatchday(db, { now: new Date() });
    expect(summary.seasonEnded).toBeNull();
    expect(summary.awards.opened).toEqual([]);
    const next = await startSeason(db, { startsOn: inDays(21), actor: null });
    expect(next.season).toBe(2);
    const [closed] = await db.select().from(seasons).where(eq(seasons.season, 1));
    expect(closed?.endedAt).not.toBeNull();
  }, 60_000);
});

describe.runIf(HAS_TEST_DB)("iki ligde ligi iptal et (gerçek veritabanı)", () => {
  let db2: Db;
  let close2: () => Promise<void>;
  let app2: FastifyInstance;
  let admin2: string;

  beforeAll(async () => {
    ({ db: db2, close: close2 } = await createTestDb());
    await seedTestLeague(db2, 6);
    await db2.insert(settings).values({ key: "auction.enabled", value: false });
    app2 = await buildApp({ db: db2, config: testConfig });
    admin2 = await login(app2, await addAdmin(db2));
  });

  afterAll(async () => {
    await app2?.close();
    await close2?.();
  });

  it("düşme-çıkma ve play-off olmaz; herkes ligini korur", async () => {
    const ids = (await db2.select({ id: clubs.id }).from(clubs)).map((c) => c.id).sort();
    const divisions: DivisionMap = Object.fromEntries(
      ids.map((id, i) => [id, i < 3 ? "super" : "first"]),
    );
    await startSeason(db2, { startsOn: inDays(7), actor: null, divisions });
    // Lig maçlarının hepsi bitmiş olsun: normalde play-off kurulurdu.
    const league = await db2
      .select()
      .from(fixtures)
      .where(and(eq(fixtures.season, 1), eq(fixtures.competition, "league")));
    for (const f of league) {
      await db2.insert(matches).values({
        fixtureId: f.id,
        homeScore: 1,
        awayScore: 0,
        stats: {
          possession: { home: 50, away: 50 },
          shots: { home: 1, away: 0 },
          shotsOnTarget: { home: 1, away: 0 },
          xg: { home: 0.5, away: 0.1 },
          fouls: { home: 0, away: 0 },
          corners: { home: 0, away: 0 },
        },
        lineups: { home: [], away: [] },
        engineInput: {},
        positions: [],
      });
    }
    await db2
      .update(fixtures)
      .set({ status: "played" })
      .where(
        inArray(
          fixtures.id,
          league.map((f) => f.id),
        ),
      );

    const res = await app2.inject({
      method: "POST",
      url: "/api/admin/seasons/current/cancel",
      headers: { cookie: admin2 },
      payload: { season: 1, reason: REASON },
    });
    expect(res.statusCode).toBe(200);
    const summary = await runMatchday(db2, { now: new Date() });
    expect(summary.playoffScheduled).toBeNull();
    expect(summary.seasonEnded).toBeNull();
    const plan = SeasonPlanSchema.parse(
      (
        await app2.inject({
          method: "GET",
          url: "/api/admin/season-plan",
          headers: { cookie: admin2 },
        })
      ).json(),
    );
    expect(plan.suggested).toEqual(divisions);
  }, 60_000);
});

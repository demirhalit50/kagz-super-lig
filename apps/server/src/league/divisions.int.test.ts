import {
  ClubSchema,
  FixtureSchema,
  LeagueStructureSchema,
  SeasonPlanSchema,
  StandingsSchema,
  nextSeasonDivisions,
  type DivisionMap,
} from "@kagz/shared";
import { and, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { budgetTransactions, clubs, fixtures, matchInputs, seasons, settings } from "../db/schema";
import { runMatchday } from "../jobs/matchday";
import { SETTINGS } from "../settings/defaults";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { divisionTable, generalPositions } from "./divisions";

describe.runIf(HAS_TEST_DB)("iki lig ve düşme-çıkma (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let all: TestClub[];
  let adminCookie: string;
  let map: DivisionMap;
  const supers = () => all.slice(0, 4).map((c) => c.id);
  const firsts = () => all.slice(4).map((c) => c.id);
  const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);

  const get = async (url: string) => {
    const res = await app.inject({ method: "GET", url, headers: { cookie: adminCookie } });
    expect(res.statusCode).toBe(200);
    return res.json() as unknown;
  };
  const start = (divisions: DivisionMap, startsOn = inDays(7)) =>
    app.inject({
      method: "POST",
      url: "/api/admin/seasons",
      headers: { cookie: adminCookie },
      payload: { startsOn, divisions },
    });
  const errorCode = (res: { json: () => unknown }) =>
    (res.json() as { error: { code: string } }).error.code;

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    all = await seedTestLeague(db, 8);
    await db.insert(settings).values([
      { key: "league.teams", value: 8 },
      { key: "auction.enabled", value: false },
      { key: "cup.enabled", value: false },
    ]);
    app = await buildApp({ db, config: testConfig });
    adminCookie = await login(app, await addAdmin(db));
    map = Object.fromEntries([
      ...supers().map((id) => [id, "super"] as const),
      ...firsts().map((id) => [id, "first"] as const),
    ]);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("ilk sezondan önce öneri: kulüplerin yarısı Süper Lig'e", async () => {
    const plan = SeasonPlanSchema.parse(await get("/api/admin/season-plan"));
    expect(plan.season).toBe(1);
    expect(plan.basis).toBe("standings");
    expect(Object.keys(plan.suggested).sort()).toEqual(all.map((c) => c.id).sort());
    expect(Object.values(plan.suggested).filter((d) => d === "super")).toHaveLength(4);
  });

  it("geçersiz dağılım reddedilir", async () => {
    const lonely = {
      ...map,
      [supers()[0]!]: "first" as const,
      [supers()[1]!]: "first" as const,
      [supers()[2]!]: "first" as const,
    };
    let res = await start(lonely);
    expect(res.statusCode).toBe(400);
    expect(errorCode(res)).toBe("invalid_divisions");
    res = await start({ ...map, "00000000-0000-4000-8000-000000000000": "first" });
    expect(errorCode(res)).toBe("invalid_divisions");
  });

  it("iki lig: her lig kendi kulüpleriyle çift devreli, aynı maç günlerinde; bot eklenmez", async () => {
    const res = await start(map);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ season: 1, fixtureCount: 24 });
    expect(await db.select().from(clubs)).toHaveLength(8);

    const rows = await db.select().from(fixtures).where(eq(fixtures.season, 1));
    expect(rows.every((f) => f.competition === "league")).toBe(true);
    for (const f of rows) {
      const d = map[f.homeClubId];
      expect(f.division).toBe(d);
      expect(map[f.awayClubId]).toBe(d);
    }
    const dateOf = (division: string, round: number) =>
      rows.find((f) => f.division === division && f.round === round)!.scheduledAt.getTime();
    for (let r = 1; r <= 6; r++) expect(dateOf("super", r)).toBe(dateOf("first", r));

    // Lig ortak geliri 1. Lig'de %60.
    const share = SETTINGS["economy.leagueSharePerClub"].default;
    const shares = await db
      .select()
      .from(budgetTransactions)
      .where(eq(budgetTransactions.kind, "leagueShare"));
    for (const t of shares) {
      expect(t.amount).toBe(map[t.clubId] === "first" ? Math.round(share * 0.6) : share);
    }
  });

  it("lig yapısı, lige göre puan tablosu ve fikstür", async () => {
    const structure = LeagueStructureSchema.parse(await get("/api/league/structure"));
    expect(structure.divisions.map((d) => [d.division, [...d.clubIds].sort()])).toEqual([
      ["super", [...supers()].sort()],
      ["first", [...firsts()].sort()],
    ]);
    expect(structure.rules).toEqual({ directSpots: 2, playoff: true, firstIncomeFactor: 0.6 });
    expect(structure.playoff).toBeNull();

    const superTable = StandingsSchema.parse(await get("/api/standings"));
    expect(superTable.division).toBe("super");
    expect(superTable.rows.map((r) => r.clubId).sort()).toEqual([...supers()].sort());
    const firstTable = StandingsSchema.parse(await get("/api/standings?division=first"));
    expect(firstTable.rows.map((r) => r.clubId).sort()).toEqual([...firsts()].sort());

    const clubList = ClubSchema.array().parse(await get("/api/clubs"));
    expect(clubList.every((c) => c.division === map[c.id])).toBe(true);

    const list = FixtureSchema.array().parse(await get("/api/fixtures?division=first"));
    expect(list).toHaveLength(12);
    expect(list.every((f) => f.division === "first")).toBe(true);
  });

  it("lig bitince play-off kurulur; oynanmadan sezon kapanmaz; 1. Lig bilet geliri düşük", async () => {
    const summary = await runMatchday(db, { upToRound: 6 });
    expect(summary.playoffScheduled).not.toBeNull();
    expect(summary.seasonEnded).toBeNull();

    const superOrder = (await divisionTable(db, 1, "super")).map((r) => r.clubId);
    const firstOrder = (await divisionTable(db, 1, "first")).map((r) => r.clubId);
    const structure = LeagueStructureSchema.parse(await get("/api/league/structure"));
    // 4 + 4 takım: 2 düşer, 2 çıkar; play-off Süper Lig 2.'si – 1. Lig 3.'sü.
    expect(structure.playoff).toEqual({
      fixtureId: summary.playoffScheduled,
      superClubId: superOrder[1],
      firstClubId: firstOrder[2],
      winnerClubId: null,
    });
    const [playoff] = await db
      .select()
      .from(fixtures)
      .where(eq(fixtures.id, summary.playoffScheduled!));
    expect(playoff).toMatchObject({
      competition: "playoff",
      homeClubId: superOrder[1],
      awayClubId: firstOrder[2],
      division: null,
      status: "scheduled",
    });
    expect(playoff!.scheduledAt.getTime()).toBeGreaterThan(Date.now());
    // Play-off lig fikstüründe yok.
    const list = FixtureSchema.array().parse(await get("/api/fixtures"));
    expect(list.some((f) => f.id === playoff!.id)).toBe(false);

    // Bilet geliri: 1. Lig'de tam dolu stadyumun %60'ını geçmez.
    const full = SETTINGS["economy.tickets"].default.fullHouse;
    const tickets = await db
      .select()
      .from(budgetTransactions)
      .where(eq(budgetTransactions.kind, "tickets"));
    const firstTickets = tickets.filter((t) => map[t.clubId] === "first");
    const superTickets = tickets.filter((t) => map[t.clubId] === "super");
    expect(firstTickets.every((t) => t.amount <= full * 0.6 + 1_000)).toBe(true);
    expect(Math.max(...superTickets.map((t) => t.amount))).toBeGreaterThan(full * 0.6);

    // Kupada genel sıra: önce Süper Lig, sonra 1. Lig.
    const general = await generalPositions(db, 1);
    expect(superOrder.map((id) => general.get(id))).toEqual([1, 2, 3, 4]);
    expect(firstOrder.map((id) => general.get(id))).toEqual([5, 6, 7, 8]);
  });

  it("play-off tarafsız sahada, uzatma ve penaltıyla; sonra sezon kapanır ve öneri düşme-çıkmayı izler", async () => {
    const structure = LeagueStructureSchema.parse(await get("/api/league/structure"));
    const id = structure.playoff!.fixtureId!;
    await db
      .update(fixtures)
      .set({ scheduledAt: new Date(Date.now() - 60_000) })
      .where(eq(fixtures.id, id));
    const summary = await runMatchday(db);
    expect(summary.played.map((p) => p.fixtureId)).toContain(id);
    expect(summary.seasonEnded).toBe(1);

    // Sıralama ödülü: her ligin ilk 3'üne; 1. Lig'de Süper Lig'in %60'ı.
    const prizes = await db
      .select()
      .from(budgetTransactions)
      .where(
        and(
          eq(budgetTransactions.season, 1),
          sql`${budgetTransactions.description} like '%sıralama ödülü%'`,
        ),
      );
    const prizeOf = new Map(prizes.map((t) => [t.clubId, t.amount]));
    expect(prizes).toHaveLength(6);
    const superTop = (await divisionTable(db, 1, "super")).slice(0, 3).map((r) => r.clubId);
    const firstTop = (await divisionTable(db, 1, "first")).slice(0, 3).map((r) => r.clubId);
    expect(superTop.map((id) => prizeOf.get(id))).toEqual([5_000_000, 3_000_000, 1_000_000]);
    expect(firstTop.map((id) => prizeOf.get(id))).toEqual([3_000_000, 1_800_000, 600_000]);
    expect(prizes.every((t) => t.kind === "performance")).toBe(true);

    const [input] = await db.select().from(matchInputs).where(eq(matchInputs.fixtureId, id));
    // Play-off büyük maçtır (GAME_DESIGN › Kişilik maçta): hırslı oyuncunun artısı girdide.
    expect(input!.input.config).toMatchObject({
      homeAdvantage: 0,
      extraTimeSeconds: 1800,
      penaltyShootout: true,
      personality: { ambitiousBonus: 0.25, lazyLateDrain: 0.15 },
    });

    const after = LeagueStructureSchema.parse(await get("/api/league/structure"));
    const winner = after.playoff!.winnerClubId;
    expect([after.playoff!.superClubId, after.playoff!.firstClubId]).toContain(winner);

    const plan = SeasonPlanSchema.parse(await get("/api/admin/season-plan"));
    expect(plan.season).toBe(2);
    expect(plan.basis).toBe("moves");
    const superOrder = (await divisionTable(db, 1, "super")).map((r) => r.clubId);
    const firstOrder = (await divisionTable(db, 1, "first")).map((r) => r.clubId);
    expect(plan.suggested).toEqual(
      nextSeasonDivisions(superOrder, firstOrder, { directSpots: 2, playoff: true }, winner),
    );

    // Önerilen dağılımla ikinci sezon.
    const res = await start(plan.suggested, inDays(30));
    expect(res.statusCode).toBe(200);
    const [s2] = await db.select().from(seasons).where(eq(seasons.season, 2));
    expect(s2).toBeDefined();
    const promoted = firstOrder.slice(0, 2);
    const rows = await db
      .select()
      .from(fixtures)
      .where(and(eq(fixtures.season, 2), eq(fixtures.homeClubId, promoted[0]!)));
    expect(rows.every((f) => f.division === "super")).toBe(true);
  });
});

import {
  ClubSchema,
  CreatedBotClubSchema,
  cupBracket,
  SeasonPlanSchema,
  TrashedClubSchema,
  type Club,
  type DivisionMap,
} from "@kagz/shared";
import { and, asc, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  auctions,
  auditLog,
  clubs,
  cupRounds,
  fixtures,
  invites,
  players,
  seasonDivisions,
  seasons,
  settings,
} from "../db/schema";
import { drawSeed, genesisDigest } from "../domain/fixture-draw";
import { seasonClubIds, startSeason } from "../league/service";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, login, seedTestLeague, testConfig, type TestClub } from "../test/league";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let adminCookie: string;
let ownerCookie: string;

const REASON = "Lig 10 takımla oynanacak";
const UNKNOWN = "00000000-0000-4000-8000-000000000000";
const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
const bot = (name: string, shortName: string) => ({
  name,
  shortName,
  primaryColor: "#123456",
  secondaryColor: "#FEDCBA",
  stadiumName: `${name} Arena`,
  strength: "weak",
});

describe.runIf(HAS_TEST_DB)("takım silme ve çöp kutusu (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    const admin = await addAdmin(db);
    app = await buildApp({ db, config: testConfig });
    adminCookie = await login(app, admin);
    ownerCookie = await login(app, A.email);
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
  const remove = (id: string, reason: unknown = REASON, cookie = adminCookie) =>
    call("POST", `/admin/clubs/${id}/delete`, { reason }, cookie);
  const restore = (id: string, reason: unknown = REASON) =>
    call("POST", `/admin/clubs/${id}/restore`, { reason });
  const createBot = async (name: string, shortName: string) => {
    const res = await call("POST", "/admin/clubs", bot(name, shortName));
    expect(res.statusCode).toBe(200);
    return CreatedBotClubSchema.parse(res.json()).club.id;
  };
  const listClubs = async (): Promise<Club[]> =>
    ClubSchema.array().parse((await call("GET", "/clubs")).json());
  const trash = async () =>
    TrashedClubSchema.array().parse((await call("GET", "/admin/clubs/trash")).json());
  const audits = (action: string) =>
    db.select().from(auditLog).where(eq(auditLog.action, action)).orderBy(asc(auditLog.id));
  const leagueFixtures = (season: number) =>
    db
      .select()
      .from(fixtures)
      .where(and(eq(fixtures.season, season), eq(fixtures.competition, "league")));
  const errorCode = (res: { json: () => { error: { code: string } } }) => res.json().error.code;

  it("yalnızca admin; gerekçe zorunlu; bilinmeyen 404; menajerli kulüp silinmez", async () => {
    const id = await createBot("Kars Kalesi", "KRS");
    expect((await remove(id, REASON, "")).statusCode).toBe(401);
    expect((await remove(id, REASON, ownerCookie)).statusCode).toBe(403);
    expect((await remove(id, "kısa")).statusCode).toBe(400);
    expect((await remove(UNKNOWN)).statusCode).toBe(404);
    const human = await remove(A.id);
    expect(human.statusCode).toBe(409);
    expect(errorCode(human)).toBe("club_not_bot");
    expect(await audits("club.delete")).toHaveLength(0);
  });

  it("sezon yokken bot silinir: listede yok, çöp kutusunda kadrosuyla görünür", async () => {
    const [kars] = (await listClubs()).filter((c) => c.name === "Kars Kalesi");
    const res = await remove(kars!.id);
    expect(res.statusCode).toBe(200);
    const trashed = TrashedClubSchema.parse(res.json());
    expect(trashed).toMatchObject({ club: { id: kars!.id, name: "Kars Kalesi" }, reason: REASON });
    // Kadro, bütçe ve tesisler yerinde (satır silinmez).
    const squad = await db.select().from(players).where(eq(players.clubId, kars!.id));
    expect(trashed.playerCount).toBe(squad.length);
    expect(squad.length).toBeGreaterThan(0);

    expect((await listClubs()).map((c) => c.id)).not.toContain(kars!.id);
    expect(await trash()).toEqual([trashed]);
    expect((await call("GET", "/admin/clubs/trash", undefined, ownerCookie)).statusCode).toBe(403);
    const [audit] = await audits("club.delete");
    expect(audit).toMatchObject({
      target: kars!.id,
      after: { club: "Kars Kalesi", reason: REASON },
    });
    // Zaten çöpte: 404.
    expect((await remove(kars!.id)).statusCode).toBe(404);
  });

  it("bekleyen bir davetin kulübü silinmez", async () => {
    const id = await createBot("Davetli Spor", "DVT");
    const invite = await call("POST", "/admin/invites", {
      email: "gelecek@test.local",
      displayName: "Gelecek Menajer",
      clubId: id,
    });
    expect(invite.statusCode).toBe(200);
    const res = await remove(id);
    expect(res.statusCode).toBe(409);
    expect(errorCode(res)).toBe("club_reserved");
    await db.delete(invites).where(eq(invites.clubId, id));
    expect((await remove(id)).statusCode).toBe(200);
  });

  it("çöpteki kulüp davetle verilemez; adı başkasına geçince geri alınmaz; lig doluysa da", async () => {
    const [kars] = await db.select().from(clubs).where(eq(clubs.name, "Kars Kalesi"));
    const invite = await call("POST", "/admin/invites", {
      email: "gelecek@test.local",
      displayName: "Gelecek Menajer",
      clubId: kars!.id,
    });
    expect(invite.statusCode).toBe(409);
    expect(errorCode(invite)).toBe("club_not_available");

    // Çöpteki takımın adı boşa çıkar: yeni bir kulüp alabilir.
    const clash = await createBot("KARS KALESİ", "KRZ");
    const taken = await restore(kars!.id);
    expect(taken.statusCode).toBe(409);
    expect(errorCode(taken)).toBe("club_name_taken");
    expect((await remove(clash)).statusCode).toBe(200);

    const active = (await listClubs()).length;
    await db.insert(settings).values({ key: "league.maxClubs", value: active });
    const full = await restore(kars!.id);
    expect(full.statusCode).toBe(409);
    expect(errorCode(full)).toBe("league_full");
    await db.delete(settings).where(eq(settings.key, "league.maxClubs"));

    const res = await restore(kars!.id);
    expect(res.statusCode).toBe(200);
    expect(ClubSchema.parse(res.json())).toMatchObject({ id: kars!.id, name: "Kars Kalesi" });
    expect((await listClubs()).map((c) => c.id)).toContain(kars!.id);
    expect((await trash()).map((t) => t.club.id)).not.toContain(kars!.id);
    const [audit] = await audits("club.restore");
    expect(audit).toMatchObject({
      target: kars!.id,
      after: { club: "Kars Kalesi", reason: REASON },
    });
    // Çöpte olmayan kulüp geri alınamaz.
    expect((await restore(kars!.id)).statusCode).toBe(404);
  });

  it("kurulmuş ama başlamamış sezonda silme ve geri alma fikstürü yeniden çeker (iki lig)", async () => {
    // 2 menajer + 4 bot: Süper Lig 3, 1. Lig 3.
    await createBot("Van Gölü", "VAN");
    await createBot("Ordu Fındık", "ORD");
    await createBot("Rize Çay", "RZE");
    const listed6 = await listClubs();
    const ids = listed6.map((c) => c.id).sort();
    expect(ids).toHaveLength(6);
    const bots = new Set(listed6.filter((c) => c.isBot).map((c) => c.id));
    const divisions: DivisionMap = Object.fromEntries(
      ids.map((id, i) => [id, i < 3 ? "super" : "first"]),
    );
    await startSeason(db, { startsOn: inDays(10), actor: null, divisions });
    expect(await leagueFixtures(1)).toHaveLength(12);
    const winterBefore = (await db.select().from(auctions).where(eq(auctions.kind, "winter")))[0]!;

    // 1. Lig'den bir bot silinir: o lig 2 kulüple oynar, sezonun kurası yeniden yapılır.
    // Dağılım UUID sırasına bağlı; 1. Lig'in 3 kulübünden en az biri bottur.
    const victim = ids.find((id) => divisions[id] === "first" && bots.has(id))!;
    const res = await remove(victim);
    expect(res.statusCode).toBe(200);
    const after = await leagueFixtures(1);
    expect(after).toHaveLength(6 + 2);
    expect(after.some((f) => f.homeClubId === victim || f.awayClubId === victim)).toBe(false);
    expect(after.filter((f) => f.division === "first")).toHaveLength(2);
    expect(await seasonClubIds(db, 1)).not.toContain(victim);
    const rest = ids.filter((id) => id !== victim);
    const [season] = await db.select().from(seasons).where(eq(seasons.season, 1));
    // Yeniden çekilen kura 1. sezonun tuzunu korur.
    expect(season!.drawSalt).toMatch(/^[0-9a-f]{32}$/);
    expect(season!.drawSeed).toBe(drawSeed(1, rest, genesisDigest(season!.drawSalt)));
    const division = await db
      .select()
      .from(seasonDivisions)
      .where(and(eq(seasonDivisions.season, 1), eq(seasonDivisions.clubId, victim)));
    expect(division).toHaveLength(0);
    // Kupa kalan 5 kulüple yeniden kurulur; kış dönemi yeni devre arasına kayar.
    expect(await db.select().from(cupRounds).where(eq(cupRounds.season, 1))).toHaveLength(
      cupBracket(5).rounds.length,
    );
    const cupClubs = (
      await db
        .select()
        .from(fixtures)
        .where(and(eq(fixtures.season, 1), eq(fixtures.competition, "cup")))
    ).flatMap((f) => [f.homeClubId, f.awayClubId]);
    expect(cupClubs).not.toContain(victim);
    const winterAfter = (await db.select().from(auctions).where(eq(auctions.kind, "winter")))[0]!;
    expect(winterAfter.id).toBe(winterBefore.id);
    const audit = (await audits("club.delete")).filter((a) => a.target === victim).at(-1);
    expect(audit!.after).toMatchObject({ season: 1, fixtures: 8 });

    // Geri alınan 1. Lig'e girer; fikstür 6 kulüple yeniden çekilir.
    expect((await restore(victim)).statusCode).toBe(200);
    expect(await leagueFixtures(1)).toHaveLength(12);
    const [back] = await db
      .select()
      .from(seasonDivisions)
      .where(and(eq(seasonDivisions.season, 1), eq(seasonDivisions.clubId, victim)));
    expect(back?.division).toBe("first");
    const listed = (await listClubs()).find((c) => c.id === victim);
    expect(listed).toMatchObject({ division: "first" });
    expect(listed?.joinsSeason).toBeUndefined();
  }, 60_000);

  it("sezonun bir maçı kilitlenince silme ve geri alma reddedilir", async () => {
    const bots = (await listClubs()).filter((c) => c.isBot);
    const [first] = await leagueFixtures(1);
    await db.update(fixtures).set({ status: "locked" }).where(eq(fixtures.id, first!.id));
    const before = (await leagueFixtures(1)).map((f) => f.id).sort();
    const res = await remove(bots[0]!.id);
    expect(res.statusCode).toBe(409);
    expect(errorCode(res)).toBe("season_started");
    const [trashed] = await trash();
    const back = await restore(trashed!.club.id);
    expect(back.statusCode).toBe(409);
    expect(errorCode(back)).toBe("season_started");
    expect((await leagueFixtures(1)).map((f) => f.id).sort()).toEqual(before);
  });

  it("sezon kapanınca yeni sezondan önce silinir; yeni sezona girmez", async () => {
    await db.update(fixtures).set({ status: "played" }).where(eq(fixtures.season, 1));
    await db.update(seasons).set({ endedAt: new Date() }).where(eq(seasons.season, 1));
    const bots = (await listClubs()).filter((c) => c.isBot);
    const victim = bots[0]!.id;
    const res = await remove(victim);
    expect(res.statusCode).toBe(200);
    // Biten sezonun maçları ve tablosu olduğu gibi kalır.
    expect(await seasonClubIds(db, 1)).toContain(victim);
    const audit = (await audits("club.delete")).filter((a) => a.target === victim).at(-1);
    expect(audit!.after).not.toHaveProperty("fixtures");

    const plan = SeasonPlanSchema.parse((await call("GET", "/admin/season-plan")).json());
    expect(Object.keys(plan.suggested)).not.toContain(victim);
    const before = await db.select().from(players).where(eq(players.clubId, victim));
    await startSeason(db, { startsOn: inDays(30), actor: null, divisions: plan.suggested });
    expect(await seasonClubIds(db, 2)).not.toContain(victim);
    // Çöpteki kulüp donar: sezon başı işleri kadrosuna dokunmaz.
    const after = await db.select().from(players).where(eq(players.clubId, victim));
    expect(after).toEqual(before);
    const [{ n }] = (await db
      .select({ n: sql<number>`count(*)::int` })
      .from(seasonDivisions)
      .where(and(eq(seasonDivisions.season, 2), eq(seasonDivisions.clubId, victim)))) as [
      { n: number },
    ];
    expect(n).toBe(0);
  }, 60_000);
});

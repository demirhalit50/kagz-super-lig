import { ResetLeagueResponseSchema } from "@kagz/shared";
import { and, asc, eq, gt, inArray, isNull, lte } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  auctionLots,
  auctions,
  auditLog,
  bids,
  budgetTransactions,
  clubs,
  facilities,
  favoriteHistory,
  fixtures,
  invites,
  leagueInterim,
  news,
  players,
  seasons,
  settings,
  tactics,
  tournamentEntries,
  tournaments,
  users,
} from "../db/schema";
import { cosmeticOwnership, walletTransactions } from "../db/schema-social";
import { runDueAuctions, settleAuctions } from "../league/auction";
import { seasonState } from "../league/contracts";
import { setFavorite } from "../league/favorites";
import { clubStrengths, startSeason } from "../league/service";
import { ensureStart } from "../social/betting";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, login, seedTestLeague, testConfig, type TestClub } from "../test/league";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let clubsOf: TestClub[];
let adminCookie: string;
let ownerCookie: string;
let ownerId: string;
let guestId: string;

const REASON = "Yeni sezona herkes eşit başlasın";
const BODY = { confirm: "SIFIRLA", reason: REASON };
const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);

describe.runIf(HAS_TEST_DB)("ligi sıfırla (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    clubsOf = await seedTestLeague(db, 3);
    await db.insert(settings).values([{ key: "league.teams", value: 4 }]);
    app = await buildApp({ db, config: testConfig });
    adminCookie = await login(app, await addAdmin(db));
    ownerCookie = await login(app, clubsOf[0]!.email);
    const [owner] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, clubsOf[0]!.email));
    ownerId = owner!.id;

    // 1. sezon: eksik yer botla dolar; transfer dönemleri takvime yazılır.
    await startSeason(db, { startsOn: inDays(7), actor: null });
    const [bot] = await db.select({ id: clubs.id }).from(clubs).where(isNull(clubs.ownerUserId));
    // Çöp kutusundaki bot da silinir.
    await db.insert(clubs).values({
      name: "Çöpteki Bot",
      shortName: "ÇB",
      primaryColor: "#000000",
      secondaryColor: "#FFFFFF",
      stadiumName: "Eski Arena",
      deletedAt: new Date(),
      deletedReason: "deneme",
    });
    // Kulüp durumu: harcanmış arma hakkı, PAF kurulumu, antrenman odağı, bütçe, tesis inşaatı.
    await db
      .update(clubs)
      .set({
        crestChangedSeason: 1,
        crestFreeNext: false,
        mascotChangedSeason: 1,
        mascotFreeNext: false,
        youthSeededSeason: 1,
        youthIntakeSeason: 1,
        trainingFocus: "technical",
        budget: 99_000_000,
        slogan: "Hep birlikte",
      })
      .where(eq(clubs.id, clubsOf[0]!.id));
    await db.insert(facilities).values([
      {
        clubId: clubsOf[0]!.id,
        type: "stadium",
        level: 3,
        upgradeStartedAt: new Date(),
        upgradeCompletesAt: new Date(Date.now() + 86_400_000),
      },
      { clubId: clubsOf[0]!.id, type: "academy", level: 2 },
    ]);
    await db.insert(news).values({ kind: "announcement", title: "Duyuru", body: "Merhaba" });
    // Jeton: başlangıç + kazanç; kara market sahipliği kalır.
    await ensureStart(db, ownerId, 1000, new Date());
    await db.insert(walletTransactions).values({
      userId: ownerId,
      kind: "matchWin",
      amount: 250,
      dedupeKey: `test:${ownerId}`,
    });
    await db.insert(cosmeticOwnership).values({ userId: ownerId, itemId: "scarf-red" });
    // Misafirin favorisi bot kulüp; bekleyen davet bot kulübü veriyor.
    const [guest] = await db
      .insert(users)
      .values({ email: "misafir@test.local", passwordHash: "x", displayName: "Misafir" })
      .returning({ id: users.id });
    guestId = guest!.id;
    await db.update(users).set({ role: "guest" }).where(eq(users.id, guestId));
    await setFavorite(db, guestId, bot!.id, new Date(Date.now() - 60_000));
    await db.insert(invites).values({
      id: "davet-ozeti",
      email: "yeni@test.local",
      displayName: "Yeni",
      kind: "new",
      clubId: bot!.id,
      expiresAt: new Date(Date.now() + 86_400_000),
    });
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const reset = (body: object, cookie = adminCookie) =>
    app.inject({
      method: "POST",
      url: "/api/admin/league/reset",
      headers: cookie ? { cookie } : {},
      payload: body,
    });
  const errorCode = (res: Awaited<ReturnType<typeof reset>>) => res.json().error.code as string;
  const get = (url: string) =>
    app.inject({ method: "GET", url: `/api${url}`, headers: { cookie: ownerCookie } });
  /** Dalgası açılmış, teklif almamış bir lig oyuncusu. */
  const openLeagueLot = async () => {
    const [lot] = await db
      .select()
      .from(auctionLots)
      .where(
        and(
          eq(auctionLots.origin, "league"),
          eq(auctionLots.status, "open"),
          lte(auctionLots.opensAt, new Date()),
        ),
      )
      .limit(1);
    return lot!;
  };

  it("yalnızca admin; onay yazısı ve gerekçe şart", async () => {
    expect((await reset(BODY, "")).statusCode).toBe(401);
    expect((await reset(BODY, ownerCookie)).statusCode).toBe(403);
    expect((await reset({ ...BODY, confirm: "sifirla" })).statusCode).toBe(400);
    expect((await reset({ confirm: "SIFIRLA" })).statusCode).toBe(400);
    expect((await reset({ ...BODY, reason: "" })).statusCode).toBe(400);
  });

  it("canlı maç varsa 409 match_live ve hiçbir şey değişmez", async () => {
    const [f] = await db.select({ id: fixtures.id }).from(fixtures).limit(1);
    await db.update(fixtures).set({ status: "live" }).where(eq(fixtures.id, f!.id));
    const res = await reset(BODY);
    expect(res.statusCode).toBe(409);
    expect(errorCode(res)).toBe("match_live");
    await db.update(fixtures).set({ status: "scheduled" }).where(eq(fixtures.id, f!.id));
    expect((await db.select().from(fixtures)).length).toBeGreaterThan(0);
    expect(await db.select().from(auditLog).where(eq(auditLog.action, "league.reset"))).toEqual([]);
  });

  it("oyun verisini siler, menajer kulüplerini aynı güçte yeni kadroyla başa döndürür", async () => {
    const auditBefore = (await db.select({ id: auditLog.id }).from(auditLog)).length;
    const keptIds = clubsOf.map((c) => c.id);
    const oldPlayers = await db
      .select({ id: players.id })
      .from(players)
      .where(inArray(players.clubId, keptIds));

    // Silinecekler gerçekten dolu (aşağıdaki boş denetimleri boşuna geçmesin).
    for (const table of [fixtures, seasons, auctions, news, budgetTransactions]) {
      expect((await db.select().from(table)).length).toBeGreaterThan(0);
    }

    // Salı Turnuvası kaydı da silinecek.
    const [tournament] = await db
      .insert(tournaments)
      .values({
        season: 1,
        startsAt: new Date(Date.now() + 86_400_000),
        entryClosesAt: new Date(Date.now() + 82_800_000),
        seed: "tohum",
        seedHash: "ozet",
      })
      .returning({ id: tournaments.id });
    await db
      .insert(tournamentEntries)
      .values({ tournamentId: tournament!.id, clubId: keptIds[0]! });

    const res = await reset(BODY);
    expect(res.statusCode).toBe(200);
    expect(ResetLeagueResponseSchema.parse(res.json())).toEqual({ clubs: 3, deletedBots: 2 });
    expect(await db.select().from(tournaments)).toEqual([]);
    expect(await db.select().from(tournamentEntries)).toEqual([]);

    // Sezon, maç, haber ve taktik kalmaz; eski bütçe hareketlerinin yerinde yalnızca yeni açılış
    // bakiyesi, eski transfer dönemlerinin yerinde ara dönemin yaz dönemi durur.
    expect(await db.select().from(fixtures)).toEqual([]);
    expect(await db.select().from(seasons)).toEqual([]);
    const windows = await db.select().from(auctions);
    expect(windows).toHaveLength(1);
    expect(windows[0]).toMatchObject({ season: 1, kind: "summer", status: "scheduled" });
    expect(windows[0]!.startsAt.getTime()).toBeLessThanOrEqual(Date.now());
    expect(await db.select().from(news)).toEqual([]);
    expect(await db.select().from(tactics)).toEqual([]);
    const money = await db.select().from(budgetTransactions);
    expect(money.map((t) => [t.clubId, t.kind, t.amount]).sort()).toEqual(
      keptIds.map((id) => [id, "opening", 14_000_000]).sort(),
    );

    // Yalnızca menajer kulüpleri kalır; kimlik aynı, haklar ve sayaçlar başa döner.
    const rest = await db.select().from(clubs).orderBy(asc(clubs.name));
    expect(rest.map((c) => c.id).sort()).toEqual([...keptIds].sort());
    const first = rest.find((c) => c.id === clubsOf[0]!.id)!;
    expect(first).toMatchObject({
      name: "Test Kulübü 1",
      slogan: "Hep birlikte",
      budget: 14_000_000,
      crestChangedSeason: null,
      crestFreeNext: true,
      mascotChangedSeason: null,
      mascotFreeNext: true,
      youthSeededSeason: null,
      youthIntakeSeason: null,
      youthLineup: null,
      trainingFocus: "balanced",
    });
    const facilityRows = await db
      .select()
      .from(facilities)
      .where(eq(facilities.clubId, clubsOf[0]!.id));
    expect(facilityRows).toHaveLength(2);
    for (const f of facilityRows) {
      expect(f).toMatchObject({ level: 1, upgradeStartedAt: null, upgradeCompletesAt: null });
    }

    // Eski oyuncuların hiçbiri kalmaz; yeni A takım herkes için aynı güçte (başlangıç A takımı:
    // kadro MY ortalaması 68, kimse 60'ın altında değil), PAF yok.
    const squads = await db.select().from(players);
    expect(squads.some((p) => oldPlayers.some((o) => o.id === p.id))).toBe(false);
    expect(squads.every((p) => p.squad === "first" && keptIds.includes(p.clubId!))).toBe(true);
    const strengths = await clubStrengths(db);
    expect([...strengths.keys()].sort()).toEqual([...keptIds].sort());
    const eleven = [...strengths.values()];
    expect(Math.max(...eleven) - Math.min(...eleven)).toBeLessThanOrEqual(1.5);
    for (const clubId of keptIds) {
      const squad = squads.filter((p) => p.clubId === clubId);
      expect(squad).toHaveLength(20);
      const average = squad.reduce((s, p) => s + p.currentAbility, 0) / squad.length;
      expect(average).toBeGreaterThanOrEqual(65);
      expect(average).toBeLessThanOrEqual(72);
      for (const p of squad) {
        expect(p.currentAbility).toBeGreaterThanOrEqual(60);
        expect(p.potential).toBeGreaterThan(p.currentAbility);
      }
    }

    // Jeton başlangıca döner, kara market sahipliği kalır.
    const wallet = await db
      .select()
      .from(walletTransactions)
      .where(eq(walletTransactions.userId, ownerId));
    expect(wallet.map((w) => [w.kind, w.amount])).toEqual([["start", 1000]]);
    expect(
      await db.select().from(cosmeticOwnership).where(eq(cosmeticOwnership.userId, ownerId)),
    ).toHaveLength(1);

    // Misafirin favorisi boşalır; bekleyen davet kalır (kulüp seçimi düşer).
    const [guest] = await db.select().from(users).where(eq(users.id, guestId));
    expect(guest!.favoriteClubId).toBeNull();
    const [lastFavorite] = await db
      .select({ clubId: favoriteHistory.clubId })
      .from(favoriteHistory)
      .where(eq(favoriteHistory.userId, guestId));
    expect(lastFavorite?.clubId).toBeNull();
    const [invite] = await db.select().from(invites).where(eq(invites.id, "davet-ozeti"));
    expect(invite).toMatchObject({ clubId: null, usedAt: null });

    // Hesaplar ve oturumlar kalır; işlem kaydı silinmez, sıfırlama da yazılır.
    const me = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { cookie: ownerCookie },
    });
    expect(me.json().user?.email).toBe(clubsOf[0]!.email);
    const audit = await db.select().from(auditLog).orderBy(asc(auditLog.id));
    expect(audit.length).toBe(auditBefore + 1);
    expect(audit.at(-1)).toMatchObject({
      action: "league.reset",
      after: { clubs: 3, deletedBots: 2, reason: REASON },
    });
  });

  it("ara dönem: kimlik serbest, yaz dönemi olağan açılır ve planlanan bitişinde kapanmaz", async () => {
    expect(await seasonState(db)).toEqual({ season: 1, ended: false, paused: true });
    const structure = await get("/league/structure");
    expect(structure.json().paused).toBe(true);
    expect((await get("/clubs/mine/identity")).json().canChange).toBe(true);

    expect(await runDueAuctions(db, new Date())).toEqual([
      expect.objectContaining({ season: 1, kind: "summer" }),
    ]);
    const state = (await get("/auction")).json();
    expect(state.auction).toMatchObject({ status: "open", untilSeasonStart: true });
    const lot = await openLeagueLot();
    await db.insert(bids).values({ lotId: lot.id, clubId: clubsOf[0]!.id, amount: lot.basePrice });

    // Dönemin bütün oyuncuları ve antrenörleri biter; dönem yine açık kalır.
    await settleAuctions(db, new Date(Date.now() + 200 * 3_600_000));
    const [window] = await db.select().from(auctions);
    expect(window!.status).toBe("open");
    const [sold] = await db.select().from(auctionLots).where(eq(auctionLots.id, lot.id));
    expect(sold).toMatchObject({ status: "sold", winnerClubId: clubsOf[0]!.id });
  });

  it("1. sezon başlatılınca ara dönem biter: dönem bitişine kadar sürer, yaz dönemi yeniden kurulmaz", async () => {
    const started = await startSeason(db, { startsOn: inDays(7), actor: null });
    expect(started.season).toBe(1);
    expect(started.botsCreated).toHaveLength(1);
    expect(await db.select().from(leagueInterim)).toEqual([]);
    expect((await seasonState(db)).paused).toBe(false);
    expect((await get("/clubs/mine/identity")).json().canChange).toBe(false);
    // Açılış bakiyesi sıfırlamada yattı: ikinci kez yatmaz (ortak gelir yine yatar).
    const openings = await db
      .select()
      .from(budgetTransactions)
      .where(
        and(eq(budgetTransactions.clubId, clubsOf[0]!.id), eq(budgetTransactions.kind, "opening")),
      );
    expect(openings).toHaveLength(1);

    const windows = await db.select().from(auctions).orderBy(asc(auctions.startsAt));
    expect(windows.map((w) => [w.kind, w.status])).toEqual([
      ["summer", "open"],
      ["winter", "scheduled"],
    ]);
    // Planlanan bitişi gelmedi: dönem olağan dönem gibi bitişine kadar açık kalır.
    const plannedEnd = windows[0]!.endsAt.getTime();
    expect(plannedEnd).toBeGreaterThan(Date.now());
    expect((await get("/auction")).json().auction.untilSeasonStart).toBeUndefined();
    await settleAuctions(db, new Date());
    expect((await db.select().from(auctions).where(eq(auctions.kind, "summer")))[0]!.status).toBe(
      "open",
    );
    await settleAuctions(db, new Date(plannedEnd + 60_000));
    const [summer] = await db.select().from(auctions).where(eq(auctions.kind, "summer"));
    expect(summer!.status).toBe("closed");

    // PAF sezon başında kurulur, altyapıdan gençler yaz dönemi kapanınca gelir.
    const [club] = await db.select().from(clubs).where(eq(clubs.id, clubsOf[0]!.id));
    expect(club).toMatchObject({ youthSeededSeason: 1, youthIntakeSeason: 1 });
    const paf = await db
      .select({ id: players.id })
      .from(players)
      .where(and(eq(players.clubId, clubsOf[0]!.id), eq(players.squad, "paf")));
    expect(paf.length).toBeGreaterThan(0);
  });

  it("erken başlatma: dönem bitişine kadar sürer, dalgası açılmamış oyuncular da çıkar", async () => {
    const res = await reset(BODY);
    expect(ResetLeagueResponseSchema.parse(res.json())).toEqual({ clubs: 3, deletedBots: 1 });
    await runDueAuctions(db, new Date());
    const lot = await openLeagueLot();
    await db.insert(bids).values({ lotId: lot.id, clubId: clubsOf[1]!.id, amount: lot.basePrice });
    const hidden = await db
      .select({ playerId: auctionLots.playerId })
      .from(auctionLots)
      .where(and(gt(auctionLots.opensAt, new Date()), eq(auctionLots.origin, "league")));
    expect(hidden.length).toBeGreaterThan(0);

    await startSeason(db, { startsOn: inDays(7), actor: null });
    // Sezon başlatmak süren açık artırmayı ve gizli dalgaları bitirmez (kullanıcı isteği,
    // 2026-12-12: dönemi açıp hemen sezonu başlatınca havuz boşa gidiyordu).
    await settleAuctions(db, new Date());
    const [still] = await db.select().from(auctionLots).where(eq(auctionLots.id, lot.id));
    expect(still!.status).toBe("open");
    const waiting = await db
      .select({ id: players.id })
      .from(players)
      .where(
        inArray(
          players.id,
          hidden.map((h) => h.playerId),
        ),
      );
    expect(waiting).toHaveLength(hidden.length);
    const [open] = await db.select().from(auctions).where(eq(auctions.kind, "summer"));
    expect(open!.status).toBe("open");

    // Bitişte olağan kapanış: en yüksek teklif kazanır, dönem kapanır.
    await settleAuctions(db, new Date(open!.endsAt.getTime() + 60_000));
    const [player] = await db.select().from(players).where(eq(players.id, lot.playerId));
    expect(player!.clubId).toBe(clubsOf[1]!.id);
    const [summer] = await db.select().from(auctions).where(eq(auctions.kind, "summer"));
    expect(summer!.status).toBe("closed");
  });
});

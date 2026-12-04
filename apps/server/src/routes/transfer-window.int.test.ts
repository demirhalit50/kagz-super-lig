import { AuctionSchema, AuctionStateSchema, POSITIONS, type Auction } from "@kagz/shared";
import { and, asc, eq, gt, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { auctionLots, auctions, auditLog, fixtures, players, settings, users } from "../db/schema";
import { runMatchday } from "../jobs/matchday";
import { startSeason } from "../league/service";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, login, seedTestLeague, testConfig, type TestClub } from "../test/league";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const REASON = "Havuz küçük kaldı, dönemi yeniden açıyoruz";
const inDays = (d: number) => new Date(Date.now() + d * DAY).toISOString().slice(0, 10);

describe.runIf(HAS_TEST_DB)("admin transfer dönemini aç / kapat (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let adminCookie: string;
  let ownerCookie: string;
  let adminId: string;
  let clock = Date.now();
  let opened: number;

  const call = (method: "GET" | "POST", url: string, payload?: unknown, cookie = adminCookie) =>
    app.inject({
      method,
      url: `/api${url}`,
      headers: cookie ? { cookie } : {},
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });
  const openWindow = (cookie?: string, reason = REASON) =>
    call("POST", "/admin/auction/open", { reason }, cookie);
  const closeWindow = (cookie?: string, reason = REASON) =>
    call("POST", "/admin/auction/close", { reason }, cookie);
  const errorCode = (res: Awaited<ReturnType<typeof call>>) => res.json().error.code as string;
  const audits = (action: string) =>
    db.select().from(auditLog).where(eq(auditLog.action, action)).orderBy(asc(auditLog.id));
  const lotsOf = (auctionId: string) =>
    db
      .select({ lot: auctionLots, position: players.position })
      .from(auctionLots)
      .innerJoin(players, eq(players.id, auctionLots.playerId))
      .where(eq(auctionLots.auctionId, auctionId));
  const at = (hours: number) => new Date(opened + hours * HOUR).toISOString();

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
    await db.insert(settings).values([
      { key: "league.teams", value: 4 },
      { key: "auction.enabled", value: true },
      { key: "cup.enabled", value: false },
      // Test hızlı olsun: her dalgada her mevkiden 1 oyuncu (dönemde 72).
      { key: "auction.poolPerPosition", value: { summer: 1, winter: 1 } },
    ]);
    app = await buildApp({ db, config: testConfig, now: () => new Date(clock) });
    adminCookie = await login(app, await addAdmin(db));
    ownerCookie = await login(app, A.email);
    const [admin] = await db.select().from(users).where(eq(users.role, "admin"));
    adminId = admin!.id;
    await startSeason(db, { startsOn: inDays(10), actor: null });
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("yalnızca admin, gerekçe zorunlu; açık dönem yokken kapatılamaz", async () => {
    expect((await openWindow("")).statusCode).toBe(401);
    expect((await openWindow(ownerCookie)).statusCode).toBe(403);
    expect((await openWindow(undefined, "")).statusCode).toBe(400);
    expect((await closeWindow(ownerCookie)).statusCode).toBe(403);
    const res = await closeWindow();
    expect(res.statusCode).toBe(409);
    expect(errorCode(res)).toBe("no_open_auction");
  });

  it("erken aç: takvimdeki yaz dönemi şimdi açılır, dalgalar şimdi başlar; havuz her dalgada her mevkiden", async () => {
    const [summer] = await db.select().from(auctions).where(eq(auctions.kind, "summer"));
    expect(summer!.status).toBe("scheduled");
    expect(summer!.startsAt.getTime()).toBeGreaterThan(clock + DAY);
    // Serbest oyuncu ve 21 yaş kuralıyla havuza düşen genç (B'nin) da havuza girer.
    const [freeAgent, youth] = B.first;
    await db
      .update(players)
      .set({ clubId: null, salary: 0, contractUntilSeason: null })
      .where(eq(players.id, freeAgent!));
    await db
      .update(players)
      .set({ clubId: null, salary: 0, contractUntilSeason: null, pooledByClubId: B.id })
      .where(eq(players.id, youth!));

    opened = clock;
    const res = await openWindow();
    expect(res.statusCode).toBe(200);
    const auction = AuctionSchema.parse(res.json());
    expect(auction).toEqual({
      id: summer!.id,
      season: 1,
      kind: "summer",
      startsAt: at(0),
      endsAt: at(72),
      status: "open",
      waves: {
        total: 6,
        current: { number: 1, opensAt: at(0), endsAt: at(12) },
        nextOpensAt: at(12),
      },
    } satisfies Auction);

    const lots = await lotsOf(summer!.id);
    expect(lots).toHaveLength(74);
    const league = lots.filter((l) => l.lot.origin === "league");
    for (let wave = 0; wave < 6; wave++) {
      const here = league.filter((l) => l.lot.opensAt.getTime() === opened + wave * 12 * HOUR);
      expect(here.map((l) => l.position).sort()).toEqual([...POSITIONS].sort());
    }
    expect(lots.find((l) => l.lot.playerId === youth)?.lot).toMatchObject({
      origin: "youth",
      sellerClubId: B.id,
    });
    expect(lots.find((l) => l.lot.playerId === freeAgent)?.lot.origin).toBe("free");

    // Tek işlem kaydı: admin adına, gerekçe ve açılış özeti.
    const [audit, ...more] = await audits("auction.open");
    expect(more).toEqual([]);
    expect(audit).toMatchObject({
      actorUserId: adminId,
      target: "1:summer",
      after: { season: 1, kind: "summer", reason: REASON, lots: 74, waves: 6, freeAgents: 2 },
    });

    // Maç günü işi yeniden açmaz, havuz zaten tam.
    const job = await runMatchday(db, { now: new Date(clock) });
    expect(job.auctionsOpened).toEqual([]);
    expect(job.auctionPoolsToppedUp).toEqual([]);
    const again = await openWindow();
    expect(again.statusCode).toBe(409);
    expect(errorCode(again)).toBe("auction_open");
  });

  it("erken kapat: yeni dalga açılmaz, açık dalga süresini doldurur; çıkmamış oyuncular çıkmaz", async () => {
    const [summer] = await db.select().from(auctions).where(eq(auctions.kind, "summer"));
    const [freeAgent, youth] = B.first;
    // Serbest oyuncu ve genç 5. dalgada çıkacak; A'nın koyduğu oyuncu sıradaki (3.) dalgada.
    await db
      .update(auctionLots)
      .set({ opensAt: new Date(opened + 48 * HOUR), endsAt: new Date(opened + 60 * HOUR) })
      .where(inArray(auctionLots.playerId, [freeAgent!, youth!]));
    clock = opened + 13 * HOUR;
    const listed = A.first[19]!;
    const listing = await call(
      "POST",
      `/clubs/${A.id}/players/${listed}/listing`,
      undefined,
      ownerCookie,
    );
    expect(listing.statusCode).toBe(200);
    expect(listing.json().lot.wave).toBe(3);
    const before = await lotsOf(summer!.id);
    const pending = before.filter((l) => l.lot.opensAt.getTime() > clock);
    const pendingLeague = pending
      .filter((l) => l.lot.origin === "league")
      .map((l) => l.lot.playerId);
    expect(pendingLeague).toHaveLength(48);

    const res = await closeWindow();
    expect(res.statusCode).toBe(200);
    expect(AuctionSchema.parse(res.json())).toEqual({
      id: summer!.id,
      season: 1,
      kind: "summer",
      startsAt: at(0),
      // Son açılan (2.) dalganın bitişi.
      endsAt: at(24),
      status: "open",
      waves: {
        total: 6,
        current: { number: 2, opensAt: at(12), endsAt: at(24) },
        nextOpensAt: null,
      },
      closedEarlyAt: at(13),
    } satisfies Auction);

    // Açılmamış dalgaların oyuncuları havuzdan çıktı.
    const after = await lotsOf(summer!.id);
    expect(after).toHaveLength(before.length - pending.length);
    expect(after.every((l) => l.lot.opensAt.getTime() <= clock)).toBe(true);
    // Ligin ürettiği silindi; serbest oyuncu ve genç serbest kaldı (genç yine B adına çıkacak);
    // kulübün koyduğu oyuncu kulübünde.
    expect(await db.select().from(players).where(inArray(players.id, pendingLeague))).toEqual([]);
    const [free, young, own] = await Promise.all(
      [freeAgent!, youth!, listed].map(async (id) => {
        const [p] = await db.select().from(players).where(eq(players.id, id));
        return p!;
      }),
    );
    expect(free).toMatchObject({ clubId: null, retiredSeason: null, pooledByClubId: null });
    expect(young).toMatchObject({ clubId: null, retiredSeason: null, pooledByClubId: B.id });
    expect(own?.clubId).toBe(A.id);

    const [audit] = await audits("auction.close");
    expect(audit).toMatchObject({
      actorUserId: adminId,
      target: "1:summer",
      after: {
        season: 1,
        kind: "summer",
        reason: REASON,
        early: true,
        lastWave: 2,
        withdrawn: pending.length,
        endsAt: at(24),
      },
    });

    // Erken kapatılan döneme oyuncu konmaz; ikinci kez kapatılmaz, açık dalga bitene kadar açılmaz.
    const late = await call(
      "POST",
      `/clubs/${A.id}/players/${A.first[18]!}/listing`,
      undefined,
      ownerCookie,
    );
    expect(late.statusCode).toBe(409);
    expect(errorCode(late)).toBe("listing_closed");
    expect(errorCode(await closeWindow())).toBe("no_open_auction");
    expect(errorCode(await openWindow())).toBe("auction_open");

    // Kulüpler açılmış dalgaları görür; dönem erken kapatıldı.
    const state = AuctionStateSchema.parse(
      (await call("GET", "/auction", undefined, ownerCookie)).json(),
    );
    expect(state.auction).toMatchObject({ status: "open", closedEarlyAt: at(13) });
    expect(state.lots).toHaveLength(after.length);
    expect(state.lots.every((l) => l.wave === 1 || l.wave === 2)).toBe(true);

    // Havuz tamamlanmaz; 2. dalga bitince dönem kapanır.
    clock = opened + 14 * HOUR;
    expect((await runMatchday(db, { now: new Date(clock) })).auctionPoolsToppedUp).toEqual([]);
    clock = opened + 24 * HOUR;
    const job = await runMatchday(db, { now: new Date(clock) });
    expect(job.auctionsClosed).toMatchObject([{ season: 1, kind: "summer" }]);
  });

  it("takvimde dönem yokken: sezon sürüyorsa ilk yarıda yaz (ek dönem), sezon bitince sıradaki sezonun yazı", async () => {
    // Kış takvimde: erken açılınca o açılır.
    const winter = AuctionSchema.parse((await openWindow()).json());
    expect(winter).toMatchObject({ season: 1, kind: "winter", status: "open", startsAt: at(24) });
    expect(errorCode(await openWindow())).toBe("auction_open");
    await closeWindow();
    clock = opened + 36 * HOUR;
    expect((await runMatchday(db, { now: new Date(clock) })).auctionsClosed).toMatchObject([
      { season: 1, kind: "winter" },
    ]);

    // Takvim boş, ilk yarı oynanmadı: 1. sezonun ikinci yaz dönemi.
    const extra = AuctionSchema.parse((await openWindow()).json());
    expect(extra).toMatchObject({ season: 1, kind: "summer", status: "open", startsAt: at(36) });
    const summers = await db
      .select()
      .from(auctions)
      .where(and(eq(auctions.season, 1), eq(auctions.kind, "summer")));
    expect(summers).toHaveLength(2);
    await closeWindow();
    clock = opened + 48 * HOUR;
    await runMatchday(db, { now: new Date(clock) });

    // Sezon bitti: 2. sezonun yaz dönemi; 2. sezon başlarken yeniden kurulmaz.
    await db.update(fixtures).set({ status: "played" });
    const next = AuctionSchema.parse((await openWindow()).json());
    expect(next).toMatchObject({ season: 2, kind: "summer", status: "open" });
    await startSeason(db, { startsOn: inDays(14), actor: null });
    const season2 = await db
      .select({ kind: auctions.kind, status: auctions.status })
      .from(auctions)
      .where(eq(auctions.season, 2))
      .orderBy(asc(auctions.startsAt));
    expect(season2).toEqual([
      { kind: "summer", status: "open" },
      { kind: "winter", status: "scheduled" },
    ]);
  });

  it("açık dönemin açılmamış dalgaları mevki sayısına tamamlanır; açılmış dalgaya dokunulmaz", async () => {
    const [summer] = await db
      .select()
      .from(auctions)
      .where(and(eq(auctions.season, 2), eq(auctions.kind, "summer")));
    const start = summer!.startsAt.getTime();
    clock = start + 13 * HOUR;
    await db
      .update(settings)
      .set({ value: { summer: 2, winter: 1 } })
      .where(eq(settings.key, "auction.poolPerPosition"));
    const job = await runMatchday(db, { now: new Date(clock) });
    expect(job.failed).toEqual([]);
    // 3.–6. dalgaya her mevkiden en çok birer oyuncu daha (havuza düşen serbest oyuncular sayılır).
    const [topUp] = job.auctionPoolsToppedUp;
    expect(job.auctionPoolsToppedUp).toHaveLength(1);
    expect(topUp).toMatchObject({ season: 2, kind: "summer" });
    expect(topUp!.added).toBeGreaterThan(36);
    expect(topUp!.added).toBeLessThanOrEqual(48);
    expect((await runMatchday(db, { now: new Date(clock) })).auctionPoolsToppedUp).toEqual([]);

    const lots = (await lotsOf(summer!.id)).filter((l) => l.lot.origin !== "listed");
    for (let wave = 0; wave < 6; wave++) {
      const here = lots.filter((l) => l.lot.opensAt.getTime() === start + wave * 12 * HOUR);
      for (const position of POSITIONS) {
        const mine = here.filter((l) => l.position === position);
        const league = mine.filter((l) => l.lot.origin === "league");
        if (wave < 2) expect(league).toHaveLength(1);
        else {
          expect(mine.length).toBeGreaterThanOrEqual(2);
          expect(league.length).toBeLessThanOrEqual(2);
        }
      }
    }
    // Eklenenler dalgası açılana kadar gizli.
    const hidden = await db
      .select()
      .from(auctionLots)
      .where(and(eq(auctionLots.auctionId, summer!.id), gt(auctionLots.opensAt, new Date(clock))));
    expect(hidden.length).toBeGreaterThanOrEqual(96);
    const [audit] = await audits("auction.topUp");
    expect(audit).toMatchObject({
      actorUserId: null,
      target: "2:summer",
      after: { season: 2, kind: "summer", added: topUp!.added },
    });
  });
});

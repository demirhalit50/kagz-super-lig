import {
  ClubIdentityStatusSchema,
  ClubSchema,
  CrestStatusSchema,
  LeagueStructureSchema,
  MascotStatusSchema,
} from "@kagz/shared";
import { asc, desc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { auctions, auditLog, clubs, settings } from "../db/schema";
import { startSeason } from "../league/service";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, login, seedTestLeague, testConfig, type TestClub } from "../test/league";

const REASON = "Lig baştan kurulacak, ara verildi";
const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
const CREST = { kind: "template", shape: "shield", symbol: "star" } as const;
const MASCOT = { kind: "template", animal: "wolf" } as const;

/** Ara dönem (GAME_DESIGN › Ligi iptal et): lig iptal edildi, yeni sezon başlamadı. */
describe.runIf(HAS_TEST_DB)("ara dönem: lig iptalinden yeni sezona (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let cookieA: string;
  let cookieB: string;
  let adminCookie: string;

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    const seeded = await seedTestLeague(db, 4);
    A = seeded[0]!;
    await db.insert(settings).values({ key: "league.teams", value: 4 });
    app = await buildApp({ db, config: testConfig });
    adminCookie = await login(app, await addAdmin(db));
    cookieA = await login(app, A.email);
    cookieB = await login(app, seeded[1]!.email);
    await startSeason(db, { startsOn: inDays(7), actor: null });
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const call = (method: "GET" | "PUT" | "POST", url: string, cookie?: string, payload?: unknown) =>
    app.inject({
      method,
      url: `/api${url}`,
      headers: cookie ? { cookie } : {},
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });
  const errorCode = (res: { json: () => unknown }) =>
    (res.json() as { error: { code: string } }).error.code;
  const identity = async (cookie = cookieA) => {
    const res = await call("GET", "/clubs/mine/identity", cookie);
    expect(res.statusCode).toBe(200);
    return ClubIdentityStatusSchema.parse(res.json());
  };
  const rename = (body: unknown, cookie = cookieA) =>
    call("PUT", "/clubs/mine/identity", cookie, body);
  const structure = async () =>
    LeagueStructureSchema.parse((await call("GET", "/league/structure")).json());
  const crest = async () =>
    CrestStatusSchema.parse((await call("GET", "/clubs/mine/crest", cookieA)).json());
  const crestRights = async () =>
    (
      await db
        .select({ season: clubs.crestChangedSeason, free: clubs.crestFreeNext })
        .from(clubs)
        .where(eq(clubs.id, A.id))
    )[0]!;
  const lastAudit = async (action: string) =>
    (
      await db
        .select()
        .from(auditLog)
        .where(eq(auditLog.action, action))
        .orderBy(desc(auditLog.id))
        .limit(1)
    )[0];

  it("lig sürerken kimlik kilitli, arma sezonda bir kez; ara dönem yok", async () => {
    expect(await identity()).toEqual({
      identity: {
        name: "Test Kulübü 1",
        shortName: "TK1",
        stadiumName: "Arena 1",
        primaryColor: "#4C9AFF",
        secondaryColor: "#FFFFFF",
        kitPattern: "plain",
      },
      canChange: false,
    });
    const locked = await rename({ name: "Yeni Ad" });
    expect(locked.statusCode).toBe(409);
    expect(errorCode(locked)).toBe("identity_locked");
    expect(errorCode(await call("GET", "/clubs/mine/identity", adminCookie))).toBe("no_club");
    expect((await call("GET", "/clubs/mine/identity")).statusCode).toBe(401);
    expect("paused" in (await structure())).toBe(false);

    // İlk seçim hakkı harcamaz, ikincisi harcar, üçüncüsü reddedilir.
    expect((await call("PUT", "/clubs/mine/crest", cookieA, CREST)).statusCode).toBe(200);
    expect((await call("PUT", "/clubs/mine/crest", cookieA, CREST)).statusCode).toBe(200);
    const limit = await call("PUT", "/clubs/mine/crest", cookieA, CREST);
    expect(errorCode(limit)).toBe("crest_change_limit");
    expect(await crestRights()).toEqual({ season: 1, free: false });
  });

  it("ligi iptal et: açılmamış transfer dönemleri silinir, açık dönem kalır; ara dönem başlar", async () => {
    const planned = await db
      .select()
      .from(auctions)
      .where(eq(auctions.season, 1))
      .orderBy(asc(auctions.startsAt));
    expect(planned.map((a) => [a.kind, a.status])).toEqual([
      ["summer", "scheduled"],
      ["winter", "scheduled"],
    ]);
    // Yaz dönemi açılmış olsun: süresini doldurur.
    await db.update(auctions).set({ status: "open" }).where(eq(auctions.id, planned[0]!.id));

    const res = await call("POST", "/admin/seasons/current/cancel", adminCookie, {
      season: 1,
      reason: REASON,
    });
    expect(res.statusCode).toBe(200);
    const left = await db.select().from(auctions).where(eq(auctions.season, 1));
    expect(left.map((a) => [a.kind, a.status])).toEqual([["summer", "open"]]);
    expect((await lastAudit("season.cancel"))?.after).toMatchObject({
      windowsCancelled: ["winter"],
      reason: REASON,
    });
    expect((await structure()).paused).toBe(true);
    expect((await identity()).canChange).toBe(true);
  });

  it("ara dönemde kimlik, arma ve maskot sınırsız değişir; arma hakkı harcanmaz", async () => {
    // Arma ve maskot: sınır yok, hak durumu aynen kalır.
    expect(await crest()).toMatchObject({ canChange: true, nextChangeSeason: null });
    for (let i = 0; i < 3; i++) {
      expect((await call("PUT", "/clubs/mine/crest", cookieA, CREST)).statusCode).toBe(200);
      expect((await call("PUT", "/clubs/mine/mascot", cookieA, MASCOT)).statusCode).toBe(200);
    }
    expect(await crestRights()).toEqual({ season: 1, free: false });
    const mascot = MascotStatusSchema.parse(
      (await call("GET", "/clubs/mine/mascot", cookieA)).json(),
    );
    expect(mascot.canChange).toBe(true);

    // Kimlik: kısaltma büyük harfe çevrilir; yalnızca değişen alanlar işlem kaydına.
    const wanted = {
      name: "Yeni Kulüp",
      shortName: "yk",
      stadiumName: "Yeni Arena",
      primaryColor: "#112233",
      secondaryColor: "#445566",
      kitPattern: "sash",
    } as const;
    const res = await rename(wanted);
    expect(res.statusCode).toBe(200);
    expect(ClubIdentityStatusSchema.parse(res.json())).toEqual({
      identity: { ...wanted, shortName: "YK" },
      canChange: true,
    });
    const listed = z
      .array(ClubSchema)
      .parse((await call("GET", "/clubs", cookieB)).json())
      .find((c) => c.id === A.id)!;
    expect(listed).toMatchObject({ ...wanted, shortName: "YK" });
    expect(await lastAudit("club.identity")).toMatchObject({
      target: A.id,
      before: { name: "Test Kulübü 1", shortName: "TK1", kitPattern: "plain" },
      after: { name: "Yeni Kulüp", shortName: "YK", kitPattern: "sash" },
    });

    // İstediği kadar: bir daha değişir.
    expect((await rename({ stadiumName: "Eski Arena" })).statusCode).toBe(200);
    const audit = await lastAudit("club.identity");
    expect(audit?.before).toEqual({ stadiumName: "Yeni Arena" });
    expect(audit?.after).toEqual({ stadiumName: "Eski Arena" });

    const same = await rename({ name: "Yeni Kulüp" });
    expect(same.statusCode).toBe(400);
    expect(errorCode(same)).toBe("no_changes");
    expect((await rename({ primaryColor: "#445566" })).statusCode).toBe(400);
    expect((await rename({})).statusCode).toBe(400);
    const taken = await rename({ name: "yeni kulüp" }, cookieB);
    expect(taken.statusCode).toBe(409);
    expect(errorCode(taken)).toBe("club_name_taken");
    expect(errorCode(await rename({ shortName: "YK" }, cookieB))).toBe("club_name_taken");
  });

  it("yeni sezon başlayınca ara dönem biter: kimlik kilitlenir, arma hakkı yeni sezonda", async () => {
    const next = await startSeason(db, { startsOn: inDays(21), actor: null });
    expect(next.season).toBe(2);
    expect("paused" in (await structure())).toBe(false);
    expect((await identity()).canChange).toBe(false);
    expect(errorCode(await rename({ name: "Bir Daha" }))).toBe("identity_locked");
    expect(await crest()).toMatchObject({ canChange: true });
  }, 60_000);
});

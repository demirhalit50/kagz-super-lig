import {
  CREST_IMAGE_MAX_BYTES,
  ClubDetailSchema,
  ClubSchema,
  CrestStatusSchema,
} from "@kagz/shared";
import { desc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { auditLog, clubCrestImages, clubs, fixtures } from "../db/schema";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import {
  addAdmin,
  addFixture,
  login,
  seedTestLeague,
  testConfig,
  type TestClub,
} from "../test/league";
import { makePng } from "../test/png";

describe.runIf(HAS_TEST_DB)("kulüp arması (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let cookieA: string;
  let cookieB: string;
  let adminEmail: string;
  let adminCookie: string;

  const png = makePng(512, 512);
  const other = makePng(512, 512, 100);
  const TEMPLATE = { kind: "template", shape: "shield", symbol: "star" } as const;

  const call = (method: "GET" | "PUT" | "POST", url: string, cookie?: string, payload?: unknown) =>
    app.inject({
      method,
      url,
      headers: cookie ? { cookie } : {},
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });
  const status = async (cookie: string) => {
    const res = await call("GET", "/api/clubs/mine/crest", cookie);
    expect(res.statusCode).toBe(200);
    return CrestStatusSchema.parse(res.json());
  };
  const set = (cookie: string | undefined, body: unknown) =>
    call("PUT", "/api/clubs/mine/crest", cookie, body);
  const upload = (cookie: string, bytes: Buffer) =>
    set(cookie, { kind: "image", pngBase64: bytes.toString("base64") });
  const remove = (cookie: string, clubId: string, reason = "Uygunsuz görsel") =>
    call("POST", `/api/admin/clubs/${clubId}/crest/remove`, cookie, { reason });
  const errorCode = (res: { json: () => unknown }) =>
    (res.json() as { error: { code: string } }).error.code;
  const clubOf = async (clubId: string, cookie = cookieB) => {
    const res = await call("GET", "/api/clubs", cookie);
    return z
      .array(ClubSchema)
      .parse(res.json())
      .find((c) => c.id === clubId)!;
  };
  const lastAudit = async (action: string) =>
    (
      await db
        .select()
        .from(auditLog)
        .where(eq(auditLog.action, action))
        .orderBy(desc(auditLog.id))
        .limit(1)
    )[0]!;

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    adminEmail = await addAdmin(db);
    app = await buildApp({ db, config: testConfig });
    cookieA = await login(app, A.email);
    cookieB = await login(app, B.email);
    adminCookie = await login(app, adminEmail);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("başlangıç: arma yok, seçilebilir; kulübü olmayan 409, giriş yapmayan 401", async () => {
    expect(await status(cookieA)).toEqual({ crest: null, canChange: true, nextChangeSeason: null });
    expect("crest" in (await clubOf(A.id))).toBe(false);
    expect((await call("GET", "/api/clubs/mine/crest")).statusCode).toBe(401);
    expect((await set(undefined, TEMPLATE)).statusCode).toBe(401);
    const noClub = await call("GET", "/api/clubs/mine/crest", adminCookie);
    expect(noClub.statusCode).toBe(409);
    expect(errorCode(noClub)).toBe("no_club");
    expect(errorCode(await set(adminCookie, TEMPLATE))).toBe("no_club");
    expect((await call("GET", `/api/clubs/${A.id}/crest.png`)).statusCode).toBe(404);
  });

  it("şablon seçimi: ilk seçim hakkı harcamaz; arma her kulüp yanıtında görünür", async () => {
    const res = await set(cookieA, TEMPLATE);
    expect(res.statusCode).toBe(200);
    expect(CrestStatusSchema.parse(res.json())).toEqual({
      crest: TEMPLATE,
      canChange: true,
      nextChangeSeason: null,
    });
    expect((await clubOf(A.id)).crest).toEqual(TEMPLATE);
    const detail = await call("GET", `/api/clubs/${A.id}`, cookieB);
    expect(ClubDetailSchema.parse(detail.json()).club.crest).toEqual(TEMPLATE);
    expect("crest" in (await clubOf(B.id))).toBe(false);

    expect(await lastAudit("club.crest")).toMatchObject({
      actorEmail: A.email,
      target: A.id,
      before: null,
      after: TEMPLATE,
    });
    // Geçersiz şekil ya da sembol gövde denetiminde düşer.
    const odd = await set(cookieA, { ...TEMPLATE, shape: "kare" });
    expect(odd.statusCode).toBe(400);
    expect(errorCode(odd)).toBe("bad_crest_image");
  });

  it("geçersiz görsel: PNG değil, yanlış ölçü, 300 KB üstü, bozuk base64 → 400 bad_crest_image", async () => {
    for (const bad of [
      Buffer.from("bu bir arma değil, düz metin"),
      makePng(256, 256),
      makePng(512, 512, CREST_IMAGE_MAX_BYTES),
      Buffer.concat([png, Buffer.from("<script>alert(1)</script>")]),
    ]) {
      const res = await upload(cookieA, bad);
      expect(res.statusCode).toBe(400);
      expect(errorCode(res)).toBe("bad_crest_image");
    }
    const garbled = await set(cookieA, { kind: "image", pngBase64: "bu!base64!değil=" });
    expect(garbled.statusCode).toBe(400);
    expect(errorCode(garbled)).toBe("bad_crest_image");
    // Reddedilen yükleme hakkı harcamaz, armayı değiştirmez.
    expect(await status(cookieA)).toMatchObject({ crest: TEMPLATE, canChange: true });
    expect(await db.select().from(clubCrestImages)).toEqual([]);
  });

  it("PNG yükleme: hemen görünür, herkese açık adresten sunulur; sezonluk hak harcanır", async () => {
    const res = await upload(cookieA, png);
    expect(res.statusCode).toBe(200);
    const url = `/api/clubs/${A.id}/crest.png?v=1`;
    expect(CrestStatusSchema.parse(res.json())).toEqual({
      crest: { kind: "image", url },
      canChange: false,
      nextChangeSeason: 2,
    });
    expect((await clubOf(A.id)).crest).toEqual({ kind: "image", url });

    // Görsel giriş yapmadan da alınır; güncel sürüm uzun süre önbelleğe alınır.
    const image = await call("GET", url);
    expect(image.statusCode).toBe(200);
    expect(image.headers["content-type"]).toBe("image/png");
    expect(image.headers["x-content-type-options"]).toBe("nosniff");
    expect(image.headers["cache-control"]).toContain("immutable");
    expect(image.rawPayload.equals(png)).toBe(true);
    const stale = await call("GET", `/api/clubs/${A.id}/crest.png`);
    expect(stale.statusCode).toBe(200);
    expect(stale.headers["cache-control"]).toContain("no-cache");
    expect((await call("GET", "/api/clubs/abc/crest.png")).statusCode).toBe(400);
    expect((await call("GET", `/api/clubs/${B.id}/crest.png`)).statusCode).toBe(404);

    // İşlem kaydına görselin kendisi değil türü yazılır.
    expect(await lastAudit("club.crest")).toMatchObject({
      before: TEMPLATE,
      after: { kind: "image" },
    });

    // Bu sezonki hak harcandı.
    for (const body of [TEMPLATE, { kind: "image", pngBase64: other.toString("base64") }]) {
      const again = await set(cookieA, body);
      expect(again.statusCode).toBe(409);
      expect(errorCode(again)).toBe("crest_change_limit");
    }
    expect((await call("GET", url)).rawPayload.equals(png)).toBe(true);
  });

  it("admin kaldırır: yalnızca yüklenen arma; kulüp rozete döner, menajer yeniden seçebilir", async () => {
    expect((await remove(cookieA, A.id)).statusCode).toBe(403);
    expect((await remove(adminCookie, A.id, "kısa")).statusCode).toBe(400);
    // B'nin arması yok; şablon da kaldırılmaz.
    expect((await remove(adminCookie, B.id)).statusCode).toBe(404);
    expect((await set(cookieB, TEMPLATE)).statusCode).toBe(200);
    expect((await remove(adminCookie, B.id)).statusCode).toBe(404);

    const res = await remove(adminCookie, A.id, "Uygunsuz görsel yüklenmiş");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    expect("crest" in (await clubOf(A.id))).toBe(false);
    expect((await call("GET", `/api/clubs/${A.id}/crest.png?v=1`)).statusCode).toBe(404);
    expect(await db.select().from(clubCrestImages)).toEqual([]);
    expect(await lastAudit("club.crest.remove")).toMatchObject({
      actorEmail: adminEmail,
      target: A.id,
      before: { kind: "image" },
      after: { removed: true, reason: "Uygunsuz görsel yüklenmiş" },
    });

    // Kaldırıldıktan sonraki seçim hakkı harcamaz ama bu sezonki harcanmış hakkı da geri vermez.
    expect(await status(cookieA)).toEqual({ crest: null, canChange: true, nextChangeSeason: null });
    const again = await upload(cookieA, other);
    expect(again.statusCode).toBe(200);
    // Sürüm geri dönmez: kaldırılan görselin önbellekteki adresi yeniden kullanılmaz.
    const url = `/api/clubs/${A.id}/crest.png?v=2`;
    expect(CrestStatusSchema.parse(again.json())).toEqual({
      crest: { kind: "image", url },
      canChange: false,
      nextChangeSeason: 2,
    });
    expect((await call("GET", url)).rawPayload.equals(other)).toBe(true);
  });

  it("yeni sezonda hak yenilenir; yeni yükleme adresin sürümünü artırır", async () => {
    const fixtureId = await addFixture(db, A.id, B.id, 60 * 24, "scheduled", 1);
    await db.update(fixtures).set({ season: 2 }).where(eq(fixtures.id, fixtureId));
    expect(await status(cookieA)).toMatchObject({ canChange: true, nextChangeSeason: null });
    const res = await upload(cookieA, png);
    expect(res.statusCode).toBe(200);
    const url = `/api/clubs/${A.id}/crest.png?v=3`;
    expect(CrestStatusSchema.parse(res.json())).toEqual({
      crest: { kind: "image", url },
      canChange: false,
      nextChangeSeason: 3,
    });
    expect((await call("GET", url)).rawPayload.equals(png)).toBe(true);
    // Eski sürümün adresi de güncel görseli verir ama önbelleğe alınmaz.
    const old = await call("GET", `/api/clubs/${A.id}/crest.png?v=2`);
    expect(old.rawPayload.equals(png)).toBe(true);
    expect(old.headers["cache-control"]).toContain("no-cache");

    // Şablona dönülünce (sonraki sezon) yüklenen görsel silinir.
    await db.update(clubs).set({ crestChangedSeason: 1 }).where(eq(clubs.id, A.id));
    expect((await set(cookieA, TEMPLATE)).statusCode).toBe(200);
    expect(await db.select().from(clubCrestImages)).toEqual([]);
    expect((await call("GET", url)).statusCode).toBe(404);
  });
});

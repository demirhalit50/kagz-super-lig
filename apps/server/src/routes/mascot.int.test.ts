import { ClubDetailSchema, ClubSchema, ClubSloganSchema, MascotStatusSchema } from "@kagz/shared";
import { desc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { auditLog } from "../db/schema";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { makePng } from "../test/png";

describe.runIf(HAS_TEST_DB)("kulüp maskotu ve sloganı (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let cookieA: string;
  let cookieB: string;
  let adminCookie: string;

  const png = makePng(512, 512);
  const TEMPLATE = { kind: "template", animal: "wolf", name: "Kurt Kemal" } as const;

  const call = (method: "GET" | "PUT" | "POST", url: string, cookie?: string, payload?: unknown) =>
    app.inject({
      method,
      url,
      headers: cookie ? { cookie } : {},
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });
  const set = (cookie: string | undefined, body: unknown) =>
    call("PUT", "/api/clubs/mine/mascot", cookie, body);
  const slogan = (cookie: string | undefined, text: string) =>
    call("PUT", "/api/clubs/mine/slogan", cookie, { slogan: text });
  const errorCode = (res: { json: () => unknown }) =>
    (res.json() as { error: { code: string } }).error.code;
  const clubOf = async (clubId: string) => {
    const res = await call("GET", "/api/clubs", cookieB);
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
    )[0];

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    const adminEmail = await addAdmin(db);
    app = await buildApp({ db, config: testConfig });
    cookieA = await login(app, A.email);
    cookieB = await login(app, B.email);
    adminCookie = await login(app, adminEmail);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("slogan: herkese görünür, istendiği an değişir, boş metin kaldırır; admin kaldırır", async () => {
    expect((await slogan(undefined, "Selam")).statusCode).toBe(401);
    expect(errorCode(await slogan(adminCookie, "Selam"))).toBe("no_club");
    expect((await slogan(cookieA, "x".repeat(61))).statusCode).toBe(400);

    const first = await slogan(cookieA, "  Ya hep ya hiç  ");
    expect(ClubSloganSchema.parse(first.json())).toEqual({ slogan: "Ya hep ya hiç" });
    expect((await clubOf(A.id)).slogan).toBe("Ya hep ya hiç");
    expect((await slogan(cookieA, "Durmak yok")).statusCode).toBe(200);
    expect(await lastAudit("club.slogan")).toMatchObject({
      target: A.id,
      before: { slogan: "Ya hep ya hiç" },
      after: { slogan: "Durmak yok" },
    });
    expect((await slogan(cookieA, "")).json()).toEqual({ slogan: null });
    expect("slogan" in (await clubOf(A.id))).toBe(false);

    await slogan(cookieA, "Kaba bir söz");
    const url = `/api/admin/clubs/${A.id}/slogan/remove`;
    expect((await call("POST", url, cookieB, { reason: "Uygunsuz" })).statusCode).toBe(403);
    expect((await call("POST", url, adminCookie, { reason: "Uygunsuz" })).statusCode).toBe(200);
    expect("slogan" in (await clubOf(A.id))).toBe(false);
    expect(await lastAudit("club.slogan.remove")).toMatchObject({
      before: { slogan: "Kaba bir söz" },
      after: { removed: true, reason: "Uygunsuz" },
    });
    expect((await call("POST", url, adminCookie, { reason: "Uygunsuz" })).statusCode).toBe(404);
  });

  it("maskot şablonu: ilk seçim hakkı harcamaz; her kulüp yanıtında adıyla görünür", async () => {
    const start = await call("GET", "/api/clubs/mine/mascot", cookieA);
    expect(MascotStatusSchema.parse(start.json())).toEqual({
      mascot: null,
      canChange: true,
      nextChangeSeason: null,
    });
    const res = await set(cookieA, TEMPLATE);
    expect(res.statusCode).toBe(200);
    expect(MascotStatusSchema.parse(res.json())).toEqual({
      mascot: TEMPLATE,
      canChange: true,
      nextChangeSeason: null,
    });
    const detail = await call("GET", `/api/clubs/${A.id}`, cookieB);
    expect(ClubDetailSchema.parse(detail.json()).club.mascot).toEqual(TEMPLATE);
    expect("mascot" in (await clubOf(B.id))).toBe(false);
    expect(await lastAudit("club.mascot")).toMatchObject({
      before: null,
      after: { kind: "template", animal: "wolf", name: "Kurt Kemal" },
    });
    const odd = await set(cookieA, { kind: "template", animal: "unicorn" });
    expect(errorCode(odd)).toBe("bad_mascot_image");
  });

  it("görsel yükleme: hemen görünür, hak harcanır; admin kaldırınca yeniden seçilebilir", async () => {
    const bad = await set(cookieA, {
      kind: "image",
      pngBase64: makePng(256, 256).toString("base64"),
    });
    expect(errorCode(bad)).toBe("bad_mascot_image");

    const res = await set(cookieA, { kind: "image", pngBase64: png.toString("base64") });
    const status = MascotStatusSchema.parse(res.json());
    expect(status).toMatchObject({ canChange: false, mascot: { kind: "image" } });
    const url = (status.mascot as { url: string }).url;
    const image = await call("GET", url);
    expect(image.statusCode).toBe(200);
    expect(image.headers["content-type"]).toBe("image/png");
    expect(image.rawPayload.equals(png)).toBe(true);
    expect(errorCode(await set(cookieA, TEMPLATE))).toBe("mascot_change_limit");

    const remove = `/api/admin/clubs/${A.id}/mascot/remove`;
    expect((await call("POST", remove, adminCookie, { reason: "Uygunsuz" })).statusCode).toBe(200);
    expect("mascot" in (await clubOf(A.id))).toBe(false);
    expect((await call("GET", url)).statusCode).toBe(404);
    expect(await lastAudit("club.mascot.remove")).toMatchObject({
      after: { removed: true, reason: "Uygunsuz" },
    });
    // Kaldırıldıktan sonraki seçim hakkı harcamaz.
    expect((await set(cookieA, TEMPLATE)).statusCode).toBe(200);
    expect((await call("POST", remove, adminCookie, { reason: "Tekrar" })).statusCode).toBe(404);
  });
});

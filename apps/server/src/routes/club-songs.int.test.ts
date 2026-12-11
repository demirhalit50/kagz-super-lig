import { ClubSongsSchema } from "@kagz/shared";
import { desc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { auditLog } from "../db/schema";
import { readMp3 } from "../domain/club-songs";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { makeMp3 } from "../test/mp3";

describe.runIf(HAS_TEST_DB)("kulüp marşı ve gol müziği (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let cookieA: string;
  let cookieB: string;
  let adminCookie: string;

  const call = (method: "GET" | "PUT" | "POST", url: string, cookie?: string, payload?: unknown) =>
    app.inject({
      method,
      url,
      headers: cookie ? { cookie } : {},
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });
  const songs = async (clubId: string, cookie = cookieB) => {
    const res = await call("GET", `/api/clubs/${clubId}/songs`, cookie);
    expect(res.statusCode).toBe(200);
    return ClubSongsSchema.parse(res.json());
  };
  const set = (cookie: string | undefined, kind: string, body: unknown) =>
    call("PUT", `/api/clubs/mine/songs/${kind}`, cookie, body);
  const upload = (cookie: string, kind: string, bytes: Buffer) =>
    set(cookie, kind, { source: "upload", mp3Base64: bytes.toString("base64") });
  const errorCode = (res: { json: () => unknown }) =>
    (res.json() as { error: { code: string } }).error.code;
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

  it("başlangıçta ikisi de yok; giriş yapmayan 401, kulüp yoksa 404, kulübü olmayan 409", async () => {
    expect(await songs(A.id)).toEqual({ clubId: A.id, anthem: null, goal: null });
    expect((await call("GET", `/api/clubs/${A.id}/songs`)).statusCode).toBe(401);
    const missing = await call(
      "GET",
      `/api/clubs/00000000-0000-4000-8000-0000000000ff/songs`,
      cookieA,
    );
    expect(missing.statusCode).toBe(404);
    const noClub = await set(adminCookie, "anthem", { source: "preset", presetId: "hero" });
    expect(noClub.statusCode).toBe(409);
    expect(errorCode(noClub)).toBe("no_club");
  });

  it("hazır listeden seçilir; başka türün parçası reddedilir; sınırsız değişir", async () => {
    const res = await set(cookieA, "anthem", { source: "preset", presetId: "hero" });
    expect(res.statusCode).toBe(200);
    expect(ClubSongsSchema.parse(res.json()).anthem).toEqual({
      source: "preset",
      presetId: "hero",
    });
    const wrong = await set(cookieA, "goal", { source: "preset", presetId: "hero" });
    expect(wrong.statusCode).toBe(400);
    expect(errorCode(wrong)).toBe("bad_club_song");
    for (const presetId of ["fever", "punk", "brass"]) {
      expect((await set(cookieA, "goal", { source: "preset", presetId })).statusCode).toBe(200);
    }
    // Başkası da görür (maç ekranı iki kulübünkini çalar).
    expect(await songs(A.id, cookieB)).toMatchObject({
      anthem: { source: "preset", presetId: "hero" },
      goal: { source: "preset", presetId: "brass" },
    });
    expect((await lastAudit("club.song")).after).toEqual({
      kind: "goal",
      source: "preset",
      presetId: "brass",
    });
  });

  it("MP3 yüklenir: etiketsiz saklanır, sürümlü adresten herkese açık sunulur", async () => {
    const file = makeMp3(12, { id3: true });
    const res = await upload(cookieA, "goal", file);
    expect(res.statusCode).toBe(200);
    const goal = ClubSongsSchema.parse(res.json()).goal;
    expect(goal).toEqual({ source: "upload", url: `/api/clubs/${A.id}/songs/goal.mp3?v=1` });
    const served = await call("GET", goal!.source === "upload" ? goal!.url : "");
    expect(served.statusCode).toBe(200);
    expect(served.headers["content-type"]).toBe("audio/mpeg");
    expect(served.headers["x-content-type-options"]).toBe("nosniff");
    expect(served.headers["cache-control"]).toContain("immutable");
    expect(served.rawPayload).toEqual(readMp3(file)!.audio);
    // Sürümsüz istek önbelleğe alınmaz; marş yüklenmedi.
    expect((await call("GET", `/api/clubs/${A.id}/songs/goal.mp3`)).headers["cache-control"]).toBe(
      "public, no-cache",
    );
    expect((await call("GET", `/api/clubs/${A.id}/songs/anthem.mp3`)).statusCode).toBe(404);
    expect((await lastAudit("club.song")).after).toEqual({ kind: "goal", source: "upload" });

    // Yeni yükleme sürümü artırır; hazıra dönünce dosya silinir, sürüm geri gitmez.
    await upload(cookieA, "goal", makeMp3(5));
    expect((await songs(A.id)).goal).toEqual({
      source: "upload",
      url: `/api/clubs/${A.id}/songs/goal.mp3?v=2`,
    });
    await set(cookieA, "goal", { source: "preset", presetId: "fever" });
    expect((await call("GET", `/api/clubs/${A.id}/songs/goal.mp3?v=2`)).statusCode).toBe(404);
    await upload(cookieA, "goal", makeMp3(5));
    expect((await songs(A.id)).goal).toMatchObject({ url: expect.stringContaining("?v=3") });
  });

  it("MP3 değilse, çok uzunsa ya da büyükse 400 `bad_club_song`; kaldırılabilir", async () => {
    const bad = await upload(cookieA, "anthem", Buffer.from("merhaba dünya, ben bir mp3 değilim"));
    expect(bad.statusCode).toBe(400);
    expect(errorCode(bad)).toBe("bad_club_song");
    const long = await upload(cookieA, "goal", makeMp3(20, { kbps: 64 }));
    expect(errorCode(long)).toBe("bad_club_song");
    expect(long.json().error.message).toContain("15 saniye");
    // Şemanın sınırını aşan gövde de aynı kodla döner.
    const huge = await set(cookieA, "anthem", { source: "upload", mp3Base64: "A".repeat(900_000) });
    expect(huge.statusCode).toBe(400);
    expect(errorCode(huge)).toBe("bad_club_song");
    expect((await set(cookieA, "anthem", { source: "none" })).statusCode).toBe(200);
    expect((await songs(A.id)).anthem).toBeNull();
  });

  it("admin yüklenen dosyayı gerekçeyle kaldırır; yüklenmiş dosya yoksa 404", async () => {
    const url = `/api/admin/clubs/${A.id}/songs/goal/remove`;
    expect((await call("POST", url, cookieB, { reason: "Uygunsuz şarkı" })).statusCode).toBe(403);
    expect((await call("POST", url, adminCookie, { reason: "Uygunsuz şarkı" })).statusCode).toBe(
      200,
    );
    expect((await songs(A.id)).goal).toBeNull();
    expect((await lastAudit("club.song.remove")).after).toEqual({
      kind: "goal",
      removed: true,
      reason: "Uygunsuz şarkı",
    });
    const again = await call("POST", url, adminCookie, { reason: "Uygunsuz şarkı" });
    expect(again.statusCode).toBe(404);
  });
});

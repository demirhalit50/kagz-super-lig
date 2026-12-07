import {
  ClubSchema,
  KIT_IMAGE_MAX_BYTES,
  KitStatusSchema,
  MatchDetailSchema,
  MatchVerificationSchema,
  defaultClubKits,
  type KitDesign,
} from "@kagz/shared";
import { desc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  auditLog,
  clubKitImages,
  clubs,
  fixtures,
  leagueInterim,
  matchInputs,
  settings,
} from "../db/schema";
import { hashMatchInput } from "../domain/match-input";
import { runMatchday } from "../jobs/matchday";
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

describe.runIf(HAS_TEST_DB)("kulüp formaları (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let C: TestClub;
  let cookieA: string;
  let cookieB: string;
  let cookieC: string;
  let adminEmail: string;
  let adminCookie: string;

  // Test kulüplerinin hepsi aynı renkte: ana #4C9AFF, ikinci #FFFFFF.
  const PRIMARY = "#4C9AFF";
  const SECONDARY = "#FFFFFF";
  const HOME = {
    pattern: "verticalStripes",
    sleeveColor: "#FFFFFF",
    collar: "v",
    numberColor: "#111827",
  } as const;
  const AWAY = {
    pattern: "sash",
    base: "#FFD400",
    patternColor: "#111827",
    sleeveColor: "#FFD400",
    collar: "polo",
    numberColor: "#111827",
  } as const;
  const BODY = { home: HOME, away: AWAY };
  const DESIGNED = { home: { ...HOME, base: PRIMARY, patternColor: SECONDARY }, away: AWAY };
  const DEFAULTS = defaultClubKits({ primaryColor: PRIMARY, secondaryColor: SECONDARY });

  const png = makePng(512, 512);
  const other = makePng(512, 512, 100);

  const call = (
    method: "GET" | "PUT" | "POST" | "DELETE",
    url: string,
    cookie?: string,
    payload?: unknown,
  ) =>
    app.inject({
      method,
      url,
      headers: cookie ? { cookie } : {},
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });
  const status = async (cookie: string) => {
    const res = await call("GET", "/api/clubs/mine/kits", cookie);
    expect(res.statusCode).toBe(200);
    return KitStatusSchema.parse(res.json());
  };
  const save = (cookie: string | undefined, body: unknown) =>
    call("PUT", "/api/clubs/mine/kits", cookie, body);
  const upload = (cookie: string, kind: string, bytes: Buffer, side?: string) =>
    call("PUT", `/api/clubs/mine/kits/${kind}/image`, cookie, {
      pngBase64: bytes.toString("base64"),
      ...(side ? { side } : {}),
    });
  const removeOwn = (cookie: string, kind: string, side?: string) =>
    call("DELETE", `/api/clubs/mine/kits/${kind}/image${side ? `?side=${side}` : ""}`, cookie);
  const adminRemove = (
    cookie: string,
    clubId: string,
    kind: string,
    reason = "Uygunsuz görsel",
    side?: string,
  ) =>
    call("POST", `/api/admin/clubs/${clubId}/kits/${kind}/image/remove`, cookie, {
      reason,
      ...(side ? { side } : {}),
    });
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
    )[0]!;
  const imageUrl = (clubId: string, kind: string, v: number) =>
    `/api/clubs/${clubId}/kits/${kind}.png?v=${v}`;
  const backUrl = (clubId: string, kind: string, v: number) =>
    `/api/clubs/${clubId}/kits/${kind}-back.png?v=${v}`;
  const strip = ({ imageUrl: _i, backImageUrl: _b, ...k }: KitDesign) => k;

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
    adminEmail = await addAdmin(db);
    app = await buildApp({ db, config: testConfig });
    cookieA = await login(app, A.email);
    cookieB = await login(app, B.email);
    cookieC = await login(app, C.email);
    adminCookie = await login(app, adminEmail);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("başlangıç: varsayılan formalar her kulüp yanıtında; kulübü olmayan 409, giriş yapmayan 401", async () => {
    expect(await status(cookieA)).toEqual({
      kits: DEFAULTS,
      canChange: true,
      nextChangeSeason: null,
    });
    // Varsayılan deplasman: koyu iç saha zemininde beyaz.
    expect(DEFAULTS.away.base).toBe("#FFFFFF");
    expect((await clubOf(A.id)).kits).toEqual(DEFAULTS);
    expect((await call("GET", "/api/clubs/mine/kits")).statusCode).toBe(401);
    expect((await save(undefined, BODY)).statusCode).toBe(401);
    const noClub = await call("GET", "/api/clubs/mine/kits", adminCookie);
    expect(noClub.statusCode).toBe(409);
    expect(errorCode(noClub)).toBe("no_club");
    expect(errorCode(await save(adminCookie, BODY))).toBe("no_club");
    expect((await call("GET", `/api/clubs/${A.id}/kits/home.png`)).statusCode).toBe(404);
  });

  it("ara dönemde sınır yok ve hak harcanmaz", async () => {
    await db.insert(leagueInterim).values({ id: 1, since: new Date() });
    for (let i = 0; i < 3; i++) {
      const res = await save(cookieC, BODY);
      expect(res.statusCode).toBe(200);
      expect(KitStatusSchema.parse(res.json())).toMatchObject({ canChange: true });
    }
    const [row] = await db
      .select({ changed: clubs.kitsChangedSeason, free: clubs.kitsFreeNext })
      .from(clubs)
      .where(eq(clubs.id, C.id));
    expect(row).toEqual({ changed: null, free: true });
    await db.delete(leagueInterim);
  });

  it("kaydetme: ilk tasarım hak harcamaz, ikincisi harcar; iç saha zemini kulübün renkleri", async () => {
    const first = await save(cookieA, BODY);
    expect(first.statusCode).toBe(200);
    expect(KitStatusSchema.parse(first.json())).toEqual({
      kits: DESIGNED,
      canChange: true,
      nextChangeSeason: null,
    });
    // Kulüp yanıtında formalar ve iç saha deseni (kulübün tek deseni).
    const club = await clubOf(A.id);
    expect(club.kits).toEqual(DESIGNED);
    expect(club.kitPattern).toBe("verticalStripes");
    expect(await lastAudit("club.kits")).toMatchObject({
      actorEmail: A.email,
      target: A.id,
      before: null,
      after: BODY,
    });

    const second = { home: { ...HOME, collar: "round" }, away: AWAY } as const;
    const res = await save(cookieA, second);
    expect(res.statusCode).toBe(200);
    expect(KitStatusSchema.parse(res.json())).toMatchObject({
      kits: { home: { collar: "round" } },
      canChange: false,
      nextChangeSeason: 2,
    });
    expect(await lastAudit("club.kits")).toMatchObject({ before: BODY, after: second });

    const third = await save(cookieA, BODY);
    expect(third.statusCode).toBe(409);
    expect(errorCode(third)).toBe("kit_change_limit");
    expect((await status(cookieA)).kits.home.collar).toBe("round");
  });

  it("deplasman zemini iç sahaya çok yakınsa 400 kit_too_close; eşik ayardan okunur", async () => {
    const near = { home: HOME, away: { ...AWAY, base: "#5AA5FF" } }; // ΔE ≈ 8
    const res = await save(cookieB, near);
    expect(res.statusCode).toBe(400);
    expect(errorCode(res)).toBe("kit_too_close");
    // Reddedilen kayıt hak harcamaz, formayı değiştirmez.
    expect(await status(cookieB)).toEqual({
      kits: DEFAULTS,
      canChange: true,
      nextChangeSeason: null,
    });
    // Eşik düşürülünce aynı renk kaydedilir.
    await db.insert(settings).values({ key: "kit.clashThreshold", value: 5 });
    expect((await save(cookieB, near)).statusCode).toBe(200);
    await db.delete(settings).where(eq(settings.key, "kit.clashThreshold"));
    // Geçersiz şablon gövde denetiminde düşer.
    expect(
      (await save(cookieB, { home: { ...HOME, collar: "kare" }, away: AWAY })).statusCode,
    ).toBe(400);
  });

  it("geçersiz görsel: PNG değil, yanlış ölçü, 300 KB üstü, bozuk base64 → 400 bad_kit_image", async () => {
    for (const bad of [
      Buffer.from("bu bir forma değil"),
      makePng(256, 256),
      makePng(512, 512, KIT_IMAGE_MAX_BYTES),
      Buffer.concat([png, Buffer.from("<script>alert(1)</script>")]),
    ]) {
      const res = await upload(cookieA, "home", bad);
      expect(res.statusCode).toBe(400);
      expect(errorCode(res)).toBe("bad_kit_image");
    }
    const garbled = await call("PUT", "/api/clubs/mine/kits/home/image", cookieA, {
      pngBase64: "bu!base64!değil=",
    });
    expect(garbled.statusCode).toBe(400);
    expect(errorCode(garbled)).toBe("bad_kit_image");
    expect(await db.select().from(clubKitImages)).toEqual([]);
  });

  it("görsel yükleme: hak harcamaz, sürümlü adresten herkese sunulur; şablon kaydı görseli korur", async () => {
    const res = await upload(cookieA, "home", png);
    expect(res.statusCode).toBe(200);
    const homeUrl = imageUrl(A.id, "home", 1);
    expect(KitStatusSchema.parse(res.json())).toMatchObject({
      kits: { home: { imageUrl: homeUrl } },
      canChange: false,
      nextChangeSeason: 2,
    });
    expect((await clubOf(A.id)).kits?.home.imageUrl).toBe(homeUrl);
    expect(await lastAudit("club.kit.image")).toMatchObject({
      actorEmail: A.email,
      target: A.id,
      before: null,
      after: { kind: "home" },
    });

    const image = await call("GET", homeUrl);
    expect(image.statusCode).toBe(200);
    expect(image.headers["content-type"]).toBe("image/png");
    expect(image.headers["x-content-type-options"]).toBe("nosniff");
    expect(image.headers["cache-control"]).toContain("immutable");
    expect(image.rawPayload.equals(png)).toBe(true);
    const stale = await call("GET", `/api/clubs/${A.id}/kits/home.png`);
    expect(stale.headers["cache-control"]).toContain("no-cache");
    for (const url of [
      `/api/clubs/${A.id}/kits/away.png`,
      `/api/clubs/${A.id}/kits/third.png`,
      `/api/clubs/${A.id}/kits/home`,
      `/api/clubs/${B.id}/kits/home.png`,
    ]) {
      expect((await call("GET", url)).statusCode).toBe(404);
    }
    expect((await call("GET", "/api/clubs/abc/kits/home.png")).statusCode).toBeGreaterThanOrEqual(
      400,
    );

    // Deplasman görseli ayrı sürüm alır; yeniden yükleme sürümü artırır.
    expect((await upload(cookieA, "away", other)).statusCode).toBe(200);
    const again = KitStatusSchema.parse((await upload(cookieA, "home", other)).json());
    expect(again.kits.home.imageUrl).toBe(imageUrl(A.id, "home", 3));
    expect(again.kits.away.imageUrl).toBe(imageUrl(A.id, "away", 2));
    expect(await lastAudit("club.kit.image")).toMatchObject({
      before: { kind: "home" },
      after: { kind: "home" },
    });
    const old = await call("GET", homeUrl);
    expect(old.rawPayload.equals(other)).toBe(true);
    expect(old.headers["cache-control"]).toContain("no-cache");

    // C'nin görseli şablon kaydından sonra da yerinde (C ara dönemde ücretsiz tasarlamıştı).
    expect((await upload(cookieC, "away", png)).statusCode).toBe(200);
    const kept = KitStatusSchema.parse(
      (await save(cookieC, { home: HOME, away: { ...AWAY, collar: "round" } })).json(),
    );
    expect(kept.kits.away).toMatchObject({ collar: "round", imageUrl: imageUrl(C.id, "away", 1) });
  });

  it("menajer kendi görselini kaldırır (hak harcamaz ve geri vermez); yoksa 404", async () => {
    const res = await removeOwn(cookieA, "away");
    expect(res.statusCode).toBe(200);
    const st = KitStatusSchema.parse(res.json());
    expect(st.kits.away).toEqual(AWAY);
    expect(st).toMatchObject({ canChange: false, nextChangeSeason: 2 });
    expect(errorCode(await removeOwn(cookieA, "away"))).toBe("not_found");
    expect((await call("GET", imageUrl(A.id, "away", 2))).statusCode).toBe(404);
    expect(await lastAudit("club.kit.image.remove")).toMatchObject({
      actorEmail: A.email,
      before: { kind: "away" },
      after: { kind: "away" },
    });
  });

  it("admin görseli kaldırır: sıradaki şablon değişikliği hak harcamaz", async () => {
    expect((await adminRemove(cookieA, A.id, "home")).statusCode).toBe(403);
    expect((await adminRemove(adminCookie, A.id, "home", "kısa")).statusCode).toBe(400);
    expect((await adminRemove(adminCookie, B.id, "home")).statusCode).toBe(404);

    const res = await adminRemove(adminCookie, A.id, "home", "Uygunsuz görsel yüklenmiş");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    expect((await clubOf(A.id)).kits?.home.imageUrl).toBeUndefined();
    expect(await lastAudit("club.kit.image.remove")).toMatchObject({
      actorEmail: adminEmail,
      target: A.id,
      before: { kind: "home" },
      after: { kind: "home", reason: "Uygunsuz görsel yüklenmiş" },
    });
    // A bu sezonki hakkını harcamıştı; kaldırmadan sonraki değişiklik ücretsiz ama hakkı geri vermez.
    expect(await status(cookieA)).toMatchObject({ canChange: true, nextChangeSeason: null });
    const after = await save(cookieA, BODY);
    expect(after.statusCode).toBe(200);
    expect(KitStatusSchema.parse(after.json())).toMatchObject({
      canChange: false,
      nextChangeSeason: 2,
    });
    // Yalnızca C'nin görseli kaldı.
    expect(
      (await db.select({ clubId: clubKitImages.clubId }).from(clubKitImages)).map((r) => r.clubId),
    ).toEqual([C.id]);
  });

  it("arka yüz: ön yüzden ayrı yüklenir, sunulur ve kaldırılır; admin de kaldırır", async () => {
    const res = await upload(cookieB, "home", png, "back");
    expect(res.statusCode).toBe(200);
    const first = KitStatusSchema.parse(res.json());
    expect(first.kits.home.backImageUrl).toBe(backUrl(B.id, "home", 1));
    expect(first.kits.home.imageUrl).toBeUndefined();
    expect((await clubOf(B.id)).kits?.home.backImageUrl).toBe(backUrl(B.id, "home", 1));
    expect(await lastAudit("club.kit.image")).toMatchObject({
      actorEmail: B.email,
      target: B.id,
      before: null,
      after: { kind: "home", side: "back" },
    });
    const served = await call("GET", backUrl(B.id, "home", 1));
    expect(served.statusCode).toBe(200);
    expect(served.headers["content-type"]).toBe("image/png");
    expect(served.headers["x-content-type-options"]).toBe("nosniff");
    expect(served.headers["cache-control"]).toContain("immutable");
    expect(served.rawPayload.equals(png)).toBe(true);
    // Arka yüz ön yüzün adresinden sunulmaz; tanınmayan dosya adı 404.
    for (const file of ["home.png", "away-back.png", "home-back-back.png", "home-back"]) {
      expect((await call("GET", `/api/clubs/${B.id}/kits/${file}`)).statusCode).toBe(404);
    }

    // Ön yüz ayrı görsel ve ayrı sürümdür; `side` verilmezse ön yüz.
    const both = KitStatusSchema.parse((await upload(cookieB, "home", other)).json());
    expect(both.kits.home).toMatchObject({
      imageUrl: imageUrl(B.id, "home", 2),
      backImageUrl: backUrl(B.id, "home", 1),
    });
    expect((await call("GET", imageUrl(B.id, "home", 2))).rawPayload.equals(other)).toBe(true);
    expect((await call("GET", backUrl(B.id, "home", 1))).rawPayload.equals(png)).toBe(true);
    expect(await lastAudit("club.kit.image")).toMatchObject({
      before: null,
      after: { kind: "home", side: "front" },
    });
    const explicit = KitStatusSchema.parse((await upload(cookieB, "home", png, "front")).json());
    expect(explicit.kits.home.imageUrl).toBe(imageUrl(B.id, "home", 3));
    expect(errorCode(await upload(cookieB, "home", png, "left"))).toBe("bad_kit_image");
    expect((await removeOwn(cookieB, "home", "left")).statusCode).toBe(400);

    // Menajer arka yüzü kaldırır: ön yüz yerinde kalır.
    const removed = await removeOwn(cookieB, "home", "back");
    expect(removed.statusCode).toBe(200);
    const afterRemove = KitStatusSchema.parse(removed.json());
    expect(afterRemove.kits.home.backImageUrl).toBeUndefined();
    expect(afterRemove.kits.home.imageUrl).toBe(imageUrl(B.id, "home", 3));
    expect(errorCode(await removeOwn(cookieB, "home", "back"))).toBe("not_found");
    expect((await call("GET", backUrl(B.id, "home", 1))).statusCode).toBe(404);
    expect(await lastAudit("club.kit.image.remove")).toMatchObject({
      actorEmail: B.email,
      before: { kind: "home", side: "back" },
      after: { kind: "home", side: "back" },
    });

    // Admin arka yüzü gerekçeyle kaldırır (ön yüz kalır); olmayan yüz 404.
    expect((await upload(cookieB, "home", other, "back")).statusCode).toBe(200);
    expect(
      (await adminRemove(adminCookie, B.id, "away", "Uygunsuz görsel", "back")).statusCode,
    ).toBe(404);
    const byAdmin = await adminRemove(adminCookie, B.id, "home", "Arka yüz uygunsuz", "back");
    expect(byAdmin.statusCode).toBe(200);
    expect(await lastAudit("club.kit.image.remove")).toMatchObject({
      actorEmail: adminEmail,
      target: B.id,
      before: { kind: "home", side: "back" },
      after: { kind: "home", side: "back", reason: "Arka yüz uygunsuz" },
    });
    const kitsB = (await clubOf(B.id)).kits!;
    expect(kitsB.home.backImageUrl).toBeUndefined();
    expect(kitsB.home.imageUrl).toBe(imageUrl(B.id, "home", 3));
    expect((await adminRemove(adminCookie, B.id, "home")).statusCode).toBe(200);

    // B'nin deplasman formasında yalnızca arka yüz kalır (sonraki maç testinde giyilen forma).
    const away = KitStatusSchema.parse((await upload(cookieB, "away", png, "back")).json());
    expect(away.kits.away.backImageUrl).toBe(backUrl(B.id, "away", 5));
    expect(away.kits.away.imageUrl).toBeUndefined();
    const rows = await db
      .select({ clubId: clubKitImages.clubId, kind: clubKitImages.kind, side: clubKitImages.side })
      .from(clubKitImages);
    expect(rows).toHaveLength(2);
    expect(rows).toEqual(
      expect.arrayContaining([
        { clubId: C.id, kind: "away", side: "front" },
        { clubId: B.id, kind: "away", side: "back" },
      ]),
    );
  });

  it("maç: kilitte giyilen formalar girdiye dondurulur; getMatch ve doğrulama aynı formayı döner", async () => {
    // Henüz kilitlenmemiş maçta formalar yok (web kulüplerden hesaplar).
    const later = await addFixture(db, B.id, A.id, 60 * 24, "scheduled", 1);
    expect(
      MatchDetailSchema.parse((await call("GET", `/api/matches/${later}`)).json()).kits,
    ).toBeUndefined();

    // A (iç saha #4C9AFF) – B (iç saha #4C9AFF): zeminler aynı, B deplasman formasını giyer.
    const id = await addFixture(db, A.id, B.id, 30, "scheduled", 2);
    await runMatchday(db);
    const [locked] = await db.select().from(matchInputs).where(eq(matchInputs.fixtureId, id));
    const kitsA = (await status(cookieA)).kits;
    const kitsB = (await status(cookieB)).kits;
    // Görsel adresleri (B'nin deplasman formasının arka yüzü yüklü) girdiye yazılmaz.
    expect(kitsB.away.backImageUrl).toBeDefined();
    const worn = { home: strip(kitsA.home), away: strip(kitsB.away) };
    expect(locked!.input.kits).toEqual(worn);
    const [fixture] = await db.select().from(fixtures).where(eq(fixtures.id, id));
    expect(fixture!.status).toBe("locked");
    expect(fixture!.inputHash).toBe(hashMatchInput(fixture!.seed, locked!.input));
    expect(MatchDetailSchema.parse((await call("GET", `/api/matches/${id}`)).json()).kits).toEqual(
      worn,
    );

    // Kilitten sonra forma değişse de maç aynı formayla görünür; oynanınca doğrulamada da.
    await db.update(clubs).set({ primaryColor: "#E11D48" }).where(eq(clubs.id, B.id));
    const summary = await runMatchday(db, { now: new Date(Date.now() + 31 * 60_000) });
    expect(summary.played.map((p) => p.fixtureId)).toEqual([id]);
    const played = MatchDetailSchema.parse((await call("GET", `/api/matches/${id}`)).json());
    expect(played.fixture.status).toBe("played");
    expect(played.kits).toEqual(worn);
    const verification = MatchVerificationSchema.parse(
      (await call("GET", `/api/matches/${id}/verification`)).json(),
    );
    expect(verification.input.kits).toEqual(worn);

    // Zeminler farklıysa deplasman takımı da iç saha formasını giyer (B artık kırmızı; zemin ana renk).
    const next = await addFixture(db, B.id, A.id, 30, "scheduled", 3);
    await runMatchday(db);
    const [row] = await db.select().from(matchInputs).where(eq(matchInputs.fixtureId, next));
    expect(row!.input.kits).toEqual({
      home: { ...strip(kitsB.home), base: "#E11D48" },
      away: strip(kitsA.home),
    });
  });

  it("yeni sezonda şablon hakkı yenilenir", async () => {
    const id = await addFixture(db, A.id, C.id, 60 * 24 * 7, "scheduled", 1);
    await db.update(fixtures).set({ season: 2 }).where(eq(fixtures.id, id));
    expect(await status(cookieA)).toMatchObject({ canChange: true, nextChangeSeason: null });
    const res = await save(cookieA, BODY);
    expect(res.statusCode).toBe(200);
    expect(KitStatusSchema.parse(res.json())).toMatchObject({
      canChange: false,
      nextChangeSeason: 3,
    });
  });
});

import { CreatedInviteSchema, InviteInfoSchema, type Club, type User } from "@kagz/shared";
import { eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { SESSION_COOKIE } from "../auth/sessions";
import type { Db } from "../db/client";
import { auditLog, clubs, invites, users } from "../db/schema";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, login, seedTestLeague, testConfig, type TestClub } from "../test/league";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
/** A'nın sahibi var; B ve C sahipsiz (eski sahipleri kulüpsüz kullanıcı olarak duruyor). */
let A: TestClub;
let B: TestClub;
let C: TestClub;
let adminCookie: string;
let clock = Date.parse("2027-02-10T10:00:00Z");

const PASSWORD = "yepyeni-sifre-1";
const UNKNOWN = "00000000-0000-4000-8000-000000000000";

describe.runIf(HAS_TEST_DB)("davetle kulüp atama (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
    for (const club of [B, C]) {
      await db.update(clubs).set({ ownerUserId: null, isBot: true }).where(eq(clubs.id, club.id));
    }
    const admin = await addAdmin(db);
    app = await buildApp({ db, config: testConfig, now: () => new Date(clock) });
    adminCookie = await login(app, admin);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const call = (method: "GET" | "POST", url: string, cookie?: string, payload?: unknown) =>
    app.inject({
      method,
      url,
      headers: cookie ? { cookie } : {},
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });
  const create = (payload: unknown) => call("POST", "/api/admin/invites", adminCookie, payload);
  const createOk = async (payload: unknown) => {
    const res = await create(payload);
    expect(res.statusCode).toBe(200);
    return CreatedInviteSchema.parse(res.json());
  };
  const accept = (token: string) =>
    call("POST", `/api/auth/invites/${token}/accept`, undefined, { password: PASSWORD });
  const clubRow = async (id: string) => (await db.select().from(clubs).where(eq(clubs.id, id)))[0]!;
  const inviteCount = async () =>
    (await db.select({ n: sql<number>`count(*)::int` }).from(invites))[0]!.n;
  const latestAudit = async (action: string) =>
    (
      await db
        .select()
        .from(auditLog)
        .where(eq(auditLog.action, action))
        .orderBy(sql`${auditLog.id} desc`)
        .limit(1)
    )[0]!;

  it("kulüp sahipsiz olmalı; kulübü olan kişiye ikinci kulüp verilmez", async () => {
    const unknown = await create({
      email: "yeni@test.local",
      displayName: "Yeni",
      clubId: UNKNOWN,
    });
    expect(unknown.statusCode).toBe(404);
    const owned = await create({ email: "yeni@test.local", displayName: "Yeni", clubId: A.id });
    expect(owned.statusCode).toBe(409);
    expect(owned.json().error.code).toBe("club_not_available");
    const second = await create({ email: A.email, clubId: B.id });
    expect(second.statusCode).toBe(409);
    expect(second.json().error.code).toBe("user_has_club");
    expect(
      (await create({ email: "yeni@test.local", displayName: "Yeni", clubId: "x" })).statusCode,
    ).toBe(400);
    expect(await inviteCount()).toBe(0);
    // UUID olmayan kimlik sunucu hatası değil, istemci hatasıdır (her uçta).
    const malformed = await call("GET", "/api/clubs/kulup-degil");
    expect(malformed.statusCode).toBe(400);
    expect(malformed.json().error.code).toBe("bad_request");
  });

  it("kulüp seçilmezse davet eskisi gibi çalışır (kulüp yok)", async () => {
    const invite = await createOk({ email: "kulupsuz@test.local", displayName: "Kulüpsüz" });
    expect(invite.club).toBeNull();
    const info = InviteInfoSchema.parse(
      (await call("GET", `/api/auth/invites/${invite.token}`)).json(),
    );
    expect(info.club).toBeNull();
    const res = await accept(invite.token);
    expect(res.json<{ user: User }>().user.clubId).toBeNull();
    expect((await latestAudit("invite.create")).after).toEqual({ kind: "new" });
  });

  it("davet kulübü ayırır: aynı kulübe ikinci kişi davet edilemez; aynı kişiye yenisi üretilebilir", async () => {
    const first = await createOk({ email: "ali@test.local", displayName: "Ali", clubId: C.id });
    expect(first.club).toEqual({ id: C.id, name: "Test Kulübü 3", shortName: "TK3" });
    // İşlem kaydı: kime, hangi tür, hangi kulüp (kod ve e-posta yok).
    const entry = await latestAudit("invite.create");
    expect(entry).toMatchObject({ target: "Ali", after: { kind: "new", club: "Test Kulübü 3" } });
    // Bağlantıyı açan kişi alacağı kulübü görür.
    const info = InviteInfoSchema.parse(
      (await call("GET", `/api/auth/invites/${first.token}`)).json(),
    );
    expect(info.club).toEqual(first.club);

    const other = await create({ email: "veli@test.local", displayName: "Veli", clubId: C.id });
    expect(other.statusCode).toBe(409);
    expect(other.json().error.code).toBe("club_reserved");
    // Aynı kişiye yeni bağlantı: eskisi geçersiz, kulüp onda kalır.
    const again = await createOk({ email: "ali@test.local", displayName: "Ali", clubId: C.id });
    expect((await call("GET", `/api/auth/invites/${first.token}`)).statusCode).toBe(404);
    expect(again.club?.id).toBe(C.id);

    // Süresi dolan davet kulübü tutmaz.
    clock += 25 * 3_600_000;
    const veli = await createOk({ email: "veli@test.local", displayName: "Veli", clubId: C.id });
    expect(veli.club?.id).toBe(C.id);
  });

  it("şifre belirlenince kişi kulübün sahibi olur; kulüp bot olmaktan çıkar ve kayda geçer", async () => {
    const invite = await createOk({ email: "veli@test.local", displayName: "Veli", clubId: C.id });
    const res = await accept(invite.token);
    expect(res.statusCode).toBe(200);
    const user = res.json<{ user: User }>().user;
    expect(user).toMatchObject({ email: "veli@test.local", role: "player", clubId: C.id });
    expect(await clubRow(C.id)).toMatchObject({ ownerUserId: user.id, isBot: false });

    const listed = (await call("GET", "/api/clubs")).json<Club[]>().find((c) => c.id === C.id)!;
    expect(listed).toMatchObject({ ownerName: "Veli", isBot: false });
    const entry = await latestAudit("club.assign");
    expect(entry).toMatchObject({
      target: C.id,
      actorUserId: user.id,
      after: { club: "Test Kulübü 3", owner: "Veli" },
    });
    // Yeni sahip kulübünü yönetebilir.
    const cookie = res.cookies.find((c) => c.name === SESSION_COOKIE)!;
    const tactic = await call(
      "GET",
      `/api/clubs/${C.id}/tactic`,
      `${SESSION_COOKIE}=${cookie.value}`,
    );
    expect(tactic.statusCode).toBe(200);
    // Kulüp artık boşta değil.
    const taken = await create({ email: "ayse@test.local", displayName: "Ayşe", clubId: C.id });
    expect(taken.json().error.code).toBe("club_not_available");
  });

  it("kulüp arada başkasına geçtiyse hiçbir şey değişmez: hesap açılmaz, bağlantı harcanmaz", async () => {
    const invite = await createOk({ email: "ayse@test.local", displayName: "Ayşe", clubId: B.id });
    const [stranger] = await db.select().from(users).where(eq(users.email, C.email));
    await db
      .update(clubs)
      .set({ ownerUserId: stranger!.id, isBot: false })
      .where(eq(clubs.id, B.id));

    const res = await accept(invite.token);
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("club_not_available");
    expect(await db.select().from(users).where(eq(users.email, "ayse@test.local"))).toHaveLength(0);
    expect((await clubRow(B.id)).ownerUserId).toBe(stranger!.id);
    // Kulüp yeniden boşalınca aynı bağlantı geçer.
    await db.update(clubs).set({ ownerUserId: null, isBot: true }).where(eq(clubs.id, B.id));
    const ok = await accept(invite.token);
    expect(ok.statusCode).toBe(200);
    expect(ok.json<{ user: User }>().user.clubId).toBe(B.id);
  });

  it("kayıtlı ama kulüpsüz kişi: bağlantı şifresini yeniler ve kulübü verir", async () => {
    // B'nin eski sahibi kulüpsüz bir hesap; B şimdi Ayşe'de. Yeni boş kulüp: A'yı boşaltalım.
    await db.update(clubs).set({ ownerUserId: null, isBot: true }).where(eq(clubs.id, A.id));
    const invite = await createOk({ email: B.email, clubId: A.id });
    expect(invite).toMatchObject({ kind: "reset", displayName: "Sahip 2", club: { id: A.id } });
    const res = await accept(invite.token);
    expect(res.statusCode).toBe(200);
    expect(res.json<{ user: User }>().user).toMatchObject({ email: B.email, clubId: A.id });
    expect(
      (await call("POST", "/api/auth/login", undefined, { email: B.email, password: PASSWORD }))
        .statusCode,
    ).toBe(200);
    // Aynı kişiye ikinci kulüp bağlantısı üretilemez.
    const more = await create({ email: B.email, clubId: C.id });
    expect(more.statusCode).toBe(409);
  });
});

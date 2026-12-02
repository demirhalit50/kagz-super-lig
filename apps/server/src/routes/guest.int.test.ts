import { CreatedInviteSchema, InviteInfoSchema, UserSchema, type User } from "@kagz/shared";
import { asc, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { SESSION_COOKIE } from "../auth/sessions";
import type { Db } from "../db/client";
import { auditLog, clubs, favoriteHistory, users } from "../db/schema";
import { favoriteClubAt, usersFavoring } from "../league/favorites";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, login, seedTestLeague, testConfig, type TestClub } from "../test/league";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
/** A ve B'nin sahibi var; C sahipsiz (eski sahibi kulüpsüz menajer olarak duruyor). */
let A: TestClub;
let B: TestClub;
let C: TestClub;
let adminEmail: string;
let adminCookie: string;
let clock = Date.parse("2027-02-10T10:00:00Z");

const PASSWORD = "yepyeni-sifre-1";
const GUEST = "misafir@test.local";
const HOUR = 3_600_000;

describe.runIf(HAS_TEST_DB)("misafir hesabı (gerçek veritabanı)", () => {
  /** Misafirin oturum çerezi (ilk testte açılır). */
  let guestCookie: string;
  let guestId: string;

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
    await db.update(clubs).set({ ownerUserId: null, isBot: true }).where(eq(clubs.id, C.id));
    adminEmail = await addAdmin(db);
    app = await buildApp({ db, config: testConfig, now: () => new Date(clock) });
    adminCookie = await login(app, adminEmail);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const call = (method: "GET" | "POST" | "PUT", url: string, cookie?: string, payload?: unknown) =>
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
  /** Bağlantıyı kullanır; açılan oturumun çerezini ve kullanıcıyı döner. */
  const accept = async (token: string) => {
    const res = await call("POST", `/api/auth/invites/${token}/accept`, undefined, {
      password: PASSWORD,
    });
    expect(res.statusCode).toBe(200);
    const cookie = res.cookies.find((c) => c.name === SESSION_COOKIE)!;
    return {
      cookie: `${SESSION_COOKIE}=${cookie.value}`,
      user: UserSchema.parse(res.json().user),
    };
  };
  const me = async (cookie: string): Promise<User> =>
    UserSchema.parse((await call("GET", "/api/auth/me", cookie)).json().user);
  const favorite = (cookie: string | undefined, clubId: string) =>
    call("PUT", "/api/auth/me/favorite-club", cookie, { clubId });
  const errorCode = (res: { json: () => unknown }) =>
    (res.json() as { error: { code: string } }).error.code;

  it("misafir daveti: kulüp seçilemez; hesap misafir olarak açılır, kulübü olmaz", async () => {
    const withClub = await create({
      email: GUEST,
      displayName: "Misafir",
      role: "guest",
      clubId: C.id,
    });
    expect(withClub.statusCode).toBe(400);
    expect(errorCode(withClub)).toBe("guest_no_club");

    const invite = await createOk({ email: GUEST, displayName: "Misafir", role: "guest" });
    expect(invite).toMatchObject({ kind: "new", role: "guest", club: null });
    const info = InviteInfoSchema.parse(
      (await call("GET", `/api/auth/invites/${invite.token}`)).json(),
    );
    expect(info).toMatchObject({ role: "guest", club: null });
    const [audit] = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "invite.create"))
      .orderBy(sql`${auditLog.id} desc`)
      .limit(1);
    expect(audit!.after).toEqual({ kind: "new", role: "guest" });

    const opened = await accept(invite.token);
    guestCookie = opened.cookie;
    guestId = opened.user.id;
    expect(opened.user).toMatchObject({ role: "guest", clubId: null, favoriteClubId: null });
    expect(await me(guestCookie)).toMatchObject({ role: "guest", favoriteClubId: null });

    // Rol verilmeyen davet menajer hesabı açar; yanıtında favori alanı yoktur.
    const plain = await createOk({ email: "menajer@test.local", displayName: "Menajer" });
    expect(plain.role).toBeUndefined();
    const manager = await accept(plain.token);
    expect(manager.user.role).toBe("player");
    expect("favoriteClubId" in manager.user).toBe(false);
  });

  it("misafir siteyi gezer ama takım yönetemez, teklif veremez", async () => {
    for (const url of ["/api/standings", "/api/fixtures", "/api/auction", "/api/news"]) {
      expect((await call("GET", url, guestCookie)).statusCode).toBe(200);
    }
    expect((await call("GET", `/api/clubs/${A.id}`, guestCookie)).statusCode).toBe(200);
    expect((await call("GET", `/api/clubs/${A.id}/tactic`, guestCookie)).statusCode).toBe(403);
    expect((await call("GET", `/api/clubs/${A.id}/finance`, guestCookie)).statusCode).toBe(403);
    expect((await call("GET", "/api/admin/settings", guestCookie)).statusCode).toBe(403);
    const bid = await call(
      "POST",
      "/api/auction/lots/00000000-0000-4000-8000-000000000000/bids",
      guestCookie,
      { amount: 100_000 },
    );
    expect(bid.statusCode).toBe(403);
  });

  it("favori takım: yalnızca misafir seçer, istediği zaman değiştirir; geçmişi saklanır", async () => {
    expect((await favorite(undefined, A.id)).statusCode).toBe(401);
    const manager = await favorite(await login(app, A.email), B.id);
    expect(manager.statusCode).toBe(403);
    expect(errorCode(manager)).toBe("guest_only");
    expect((await favorite(adminCookie, B.id)).statusCode).toBe(403);
    expect((await favorite(guestCookie, "00000000-0000-4000-8000-000000000000")).statusCode).toBe(
      404,
    );

    const t1 = clock;
    const first = await favorite(guestCookie, A.id);
    expect(first.statusCode).toBe(200);
    expect(UserSchema.parse(first.json().user)).toMatchObject({
      role: "guest",
      favoriteClubId: A.id,
    });
    expect((await me(guestCookie)).favoriteClubId).toBe(A.id);

    clock += 2 * HOUR;
    const t2 = clock;
    expect((await favorite(guestCookie, B.id)).statusCode).toBe(200);
    // Aynı takımı yeniden seçmek geçmişe yeni satır yazmaz.
    clock += HOUR;
    expect((await favorite(guestCookie, B.id)).statusCode).toBe(200);
    const history = await db
      .select()
      .from(favoriteHistory)
      .where(eq(favoriteHistory.userId, guestId))
      .orderBy(asc(favoriteHistory.id));
    expect(history.map((h) => h.clubId)).toEqual([A.id, B.id]);

    // Kilit anındaki favori: değişiklikten önce A, sonra B; hiç seçmeden önce yok.
    expect(await favoriteClubAt(db, guestId, new Date(t1 - HOUR))).toBeNull();
    expect(await favoriteClubAt(db, guestId, new Date(t1 + HOUR))).toBe(A.id);
    expect(await favoriteClubAt(db, guestId, new Date(t2 + 1))).toBe(B.id);
    expect(await usersFavoring(db, A.id, new Date(t1 + HOUR))).toEqual([guestId]);
    expect(await usersFavoring(db, A.id, new Date(t2 + 1))).toEqual([]);
    expect(await usersFavoring(db, B.id, new Date(t2 + 1))).toEqual([guestId]);
  });

  it("rolsüz şifre yenileme rolü ve favoriyi değiştirmez", async () => {
    const reset = await createOk({ email: GUEST });
    expect(reset).toMatchObject({ kind: "reset" });
    expect(reset.role).toBeUndefined();
    const opened = await accept(reset.token);
    guestCookie = opened.cookie;
    expect(opened.user).toMatchObject({ role: "guest", favoriteClubId: B.id });
  });

  it("kayıtlı kişi: kulübü olan ya da yönetici misafir yapılamaz; kulüpsüz menajer misafir olur", async () => {
    const owner = await create({ email: A.email, role: "guest" });
    expect(owner.statusCode).toBe(409);
    expect(errorCode(owner)).toBe("user_has_club");
    const admin = await create({ email: adminEmail, role: "guest" });
    expect(admin.statusCode).toBe(409);
    expect(errorCode(admin)).toBe("user_is_admin");

    // C'nin eski sahibi kulüpsüz menajer: misafir daveti şifresini belirleyince geçerli olur.
    const invite = await createOk({ email: C.email, role: "guest" });
    expect(invite).toMatchObject({ kind: "reset", role: "guest" });
    const [before] = await db.select().from(users).where(eq(users.email, C.email));
    expect(before!.role).toBe("player");
    const opened = await accept(invite.token);
    expect(opened.user).toMatchObject({ role: "guest", clubId: null, favoriteClubId: null });
  });

  it("misafire kulüplü davet: şifresini belirleyince menajer olur, favorisi silinir", async () => {
    const before = clock;
    clock += HOUR;
    const invite = await createOk({ email: GUEST, clubId: C.id });
    expect(invite.club).toMatchObject({ id: C.id });
    const opened = await accept(invite.token);
    expect(opened.user).toMatchObject({ role: "player", clubId: C.id });
    expect("favoriteClubId" in opened.user).toBe(false);
    const [row] = await db.select().from(users).where(eq(users.id, guestId));
    expect(row).toMatchObject({ role: "player", favoriteClubId: null });
    const [club] = await db.select().from(clubs).where(eq(clubs.id, C.id));
    expect(club).toMatchObject({ ownerUserId: guestId, isBot: false });

    // Favori geçmişi durur (eski maçların ödülü için), bundan sonrası boştur.
    expect(await favoriteClubAt(db, guestId, new Date(before))).toBe(B.id);
    expect(await favoriteClubAt(db, guestId, new Date(clock + 1))).toBeNull();
    // Artık menajer: favori seçemez.
    const res = await favorite(opened.cookie, A.id);
    expect(res.statusCode).toBe(403);
    expect(errorCode(res)).toBe("guest_only");
  });
});

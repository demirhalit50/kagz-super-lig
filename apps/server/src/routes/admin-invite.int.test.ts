import {
  CreatedBotClubSchema,
  CreatedInviteSchema,
  NewsItemSchema,
  NewsPageSchema,
  type InviteRole,
} from "@kagz/shared";
import { asc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { SESSION_COOKIE } from "../auth/sessions";
import type { Db } from "../db/client";
import { auditLog, clubs, users } from "../db/schema";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, login, seedTestLeague, testConfig, type TestClub } from "../test/league";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let owner: TestClub;
let adminCookie: string;

describe.runIf(HAS_TEST_DB)("yönetici daveti ve duyurular (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [owner] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    const admin = await addAdmin(db);
    app = await buildApp({ db, config: testConfig });
    adminCookie = await login(app, admin);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const call = (method: "GET" | "POST" | "PUT", url: string, payload?: unknown, cookie?: string) =>
    app.inject({
      method,
      url: `/api${url}`,
      headers: cookie ? { cookie } : {},
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });
  const invite = async (body: {
    email: string;
    displayName?: string;
    role?: InviteRole;
    clubId?: string;
  }) => {
    const res = await call("POST", "/admin/invites", body, adminCookie);
    expect(res.statusCode).toBe(200);
    return CreatedInviteSchema.parse(res.json());
  };
  const accept = (token: string) =>
    call("POST", `/auth/invites/${token}/accept`, { password: "yeni-sifre-123" });
  const roleAudits = () =>
    db.select().from(auditLog).where(eq(auditLog.action, "user.role")).orderBy(asc(auditLog.id));
  const roleOf = async (email: string) =>
    (await db.select().from(users).where(eq(users.email, email)))[0];

  it("yeni kişi yönetici daveti ile yönetici olur; davet ve rol kayda düşer", async () => {
    const created = await invite({
      email: "yardimci@test.local",
      displayName: "Yardımcı Yönetici",
      role: "admin",
    });
    expect(created).toMatchObject({ kind: "new", role: "admin" });
    const info = await call("GET", `/auth/invites/${created.token}`);
    expect(info.json()).toMatchObject({ role: "admin" });
    const [createAudit] = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "invite.create"));
    expect(createAudit?.after).toMatchObject({ kind: "new", role: "admin" });

    const res = await accept(created.token);
    expect(res.statusCode).toBe(200);
    expect(res.json().user).toMatchObject({ role: "admin", clubId: null });
    expect((await roleOf("yardimci@test.local"))?.role).toBe("admin");
    const [audit] = await roleAudits();
    expect(audit).toMatchObject({
      target: "Yardımcı Yönetici",
      actorEmail: null,
      before: { role: null },
      after: { role: "admin" },
    });
  });

  it("kayıtlı menajerin rolü yöneticiye çıkar; kulübü kalır", async () => {
    const created = await invite({ email: owner.email, role: "admin" });
    expect(created.kind).toBe("reset");
    expect((await accept(created.token)).statusCode).toBe(200);
    const row = await roleOf(owner.email);
    expect(row?.role).toBe("admin");
    const [club] = await db.select().from(clubs).where(eq(clubs.id, owner.id));
    expect(club?.ownerUserId).toBe(row?.id);
    const audits = await roleAudits();
    expect(audits.at(-1)).toMatchObject({
      before: { role: "player" },
      after: { role: "admin" },
    });
  });

  it("misafir yönetici olunca favorisi silinir; zaten yöneticiyse rol kaydı yazılmaz", async () => {
    const guest = await invite({
      email: "misafir@test.local",
      displayName: "Misafir",
      role: "guest",
    });
    const session = (await accept(guest.token)).cookies.find((c) => c.name === SESSION_COOKIE);
    const cookie = `${SESSION_COOKIE}=${session?.value}`;
    const fav = await call("PUT", "/auth/me/favorite-club", { clubId: owner.id }, cookie);
    expect(fav.statusCode).toBe(200);
    expect((await roleOf("misafir@test.local"))?.favoriteClubId).toBe(owner.id);

    const promote = await invite({ email: "misafir@test.local", role: "admin" });
    expect((await accept(promote.token)).statusCode).toBe(200);
    const row = await roleOf("misafir@test.local");
    expect(row).toMatchObject({ role: "admin", favoriteClubId: null });
    expect((await roleAudits()).at(-1)).toMatchObject({ before: { role: "guest" } });

    const count = (await roleAudits()).length;
    const again = await invite({ email: "misafir@test.local", role: "admin" });
    expect((await accept(again.token)).statusCode).toBe(200);
    expect(await roleAudits()).toHaveLength(count);
  });

  it("yönetici davetiyle kulüp de verilir", async () => {
    const res = await call(
      "POST",
      "/admin/clubs",
      {
        name: "Yönetim Spor",
        shortName: "YNT",
        primaryColor: "#123456",
        secondaryColor: "#FEDCBA",
        stadiumName: "Yönetim Arena",
        strength: "average",
      },
      adminCookie,
    );
    const club = CreatedBotClubSchema.parse(res.json()).club;
    const created = await invite({
      email: "kulup-yonetici@test.local",
      displayName: "Kulüplü Yönetici",
      role: "admin",
      clubId: club.id,
    });
    expect(created.club?.id).toBe(club.id);
    const accepted = await accept(created.token);
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json().user).toMatchObject({ role: "admin", clubId: club.id });
  });

  it("duyuru haber akışında herkese 'Lig yönetimi' imzasıyla görünür ve kayda düşer", async () => {
    const body = { title: "Sunucu güncellendi", body: "Taktik paket 3 açıldı. Herkes etkilenir." };
    expect((await call("POST", "/admin/announcements", body)).statusCode).toBe(401);
    const ownerCookie = await login(app, "sahip2@test.local");
    expect((await call("POST", "/admin/announcements", body, ownerCookie)).statusCode).toBe(403);
    expect(
      (await call("POST", "/admin/announcements", { ...body, title: "ab" }, adminCookie))
        .statusCode,
    ).toBe(400);
    expect(
      (await call("POST", "/admin/announcements", { ...body, body: " " }, adminCookie)).statusCode,
    ).toBe(400);

    const res = await call("POST", "/admin/announcements", body, adminCookie);
    expect(res.statusCode).toBe(200);
    const item = NewsItemSchema.parse(res.json());
    expect(item).toMatchObject({
      kind: "announcement",
      title: body.title,
      body: body.body,
      author: "Lig yönetimi",
      source: "system",
      fixtureId: null,
      clubIds: [],
      playerIds: [],
    });
    const page = NewsPageSchema.parse((await call("GET", "/news", undefined, ownerCookie)).json());
    expect(page.items[0]).toEqual(item);
    const only = NewsPageSchema.parse(
      (await call("GET", "/news?kind=announcement", undefined, ownerCookie)).json(),
    );
    expect(only.items.map((n) => n.id)).toEqual([item.id]);
    const [audit] = await db.select().from(auditLog).where(eq(auditLog.action, "news.announce"));
    expect(audit).toMatchObject({ target: item.id, after: { title: body.title } });
  });
});

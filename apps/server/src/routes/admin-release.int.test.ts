import { ClubSchema, contract } from "@kagz/shared";
import { eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { auctionLots, auctions, auditLog, clubs, players, tactics } from "../db/schema";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, login, seedTestLeague, testConfig, type TestClub } from "../test/league";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let B: TestClub;
let adminCookie: string;
let ownerCookie: string;
let auctionId: string;
const lot = { listedA: "", youthA: "", listedB: "" };

const REASON = "Menajer ligden ayrıldı";
const UNKNOWN = "00000000-0000-4000-8000-000000000000";
const DAY = 86_400_000;

describe.runIf(HAS_TEST_DB)("kulübü bota devret (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    const admin = await addAdmin(db);
    app = await buildApp({ db, config: testConfig });
    adminCookie = await login(app, admin);
    ownerCookie = await login(app, A.email);

    // A'nın menajer seçimleri: kayıtlı taktik, PAF kadrosu ve sıradaki döneme koyduğu oyuncu.
    await db.execute(sql`insert into tactics (club_id, tactic) values (${A.id}, '{}'::jsonb)`);
    await db
      .update(clubs)
      .set({ youthLineup: { starters: [A.paf], bench: [] } })
      .where(eq(clubs.id, A.id));
    const [auction] = await db
      .insert(auctions)
      .values({
        season: 1,
        kind: "summer",
        startsAt: new Date(Date.now() + DAY),
        endsAt: new Date(Date.now() + 3 * DAY),
        status: "open",
      })
      .returning({ id: auctions.id });
    auctionId = auction!.id;
    const base = {
      auctionId,
      basePrice: 1_000_000,
      salary: 200_000,
      contractSeasons: 2,
      endsAt: new Date(Date.now() + 3 * DAY),
    };
    const rows = await db
      .insert(auctionLots)
      .values([
        { ...base, playerId: A.first[0]!, sellerClubId: A.id, origin: "listed" as const },
        // 21 yaş kuralıyla serbest kalan genç: kulübün kararı değil, havuzda kalır.
        { ...base, playerId: A.paf, sellerClubId: A.id, origin: "youth" as const },
        { ...base, playerId: B.first[0]!, sellerClubId: B.id, origin: "listed" as const },
      ])
      .returning({ id: auctionLots.id });
    [lot.listedA, lot.youthA, lot.listedB] = rows.map((r) => r.id) as [string, string, string];
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const release = (clubId: string, reason: unknown = REASON, cookie: string | null = adminCookie) =>
    app.inject({
      method: "POST",
      url: `/api/admin/clubs/${clubId}/release`,
      headers: cookie ? { cookie } : {},
      payload: { reason } as object,
    });
  const clubRow = async (id: string) => (await db.select().from(clubs).where(eq(clubs.id, id)))[0]!;
  const lotIds = async () =>
    (await db.select({ id: auctionLots.id }).from(auctionLots)).map((r) => r.id);
  const releaseAudits = () => db.select().from(auditLog).where(eq(auditLog.action, "club.release"));

  it("yalnızca admin; gerekçe zorunlu; bilinmeyen kulüp 404", async () => {
    expect((await release(A.id, REASON, null)).statusCode).toBe(401);
    expect((await release(A.id, REASON, ownerCookie)).statusCode).toBe(403);
    expect((await release(A.id, "kısa")).statusCode).toBe(400);
    expect((await release(UNKNOWN)).statusCode).toBe(404);
    expect((await clubRow(A.id)).ownerUserId).not.toBeNull();
    expect(await releaseAudits()).toHaveLength(0);
  });

  it("transfer dönemi açıkken reddedilir; hiçbir şey değişmez", async () => {
    const res = await release(A.id);
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("transfer_window_open");
    expect((await clubRow(A.id)).isBot).toBe(false);
    expect(await lotIds()).toHaveLength(3);
    expect(await releaseAudits()).toHaveLength(0);
  });

  it("devredilen kulüp bot olur: menajer çıkar, seçimleri temizlenir, kadro yerinde kalır", async () => {
    await db.update(auctions).set({ status: "scheduled" }).where(eq(auctions.id, auctionId));
    const squadBefore = await db
      .select({ id: players.id })
      .from(players)
      .where(eq(players.clubId, A.id));
    const budgetBefore = (await clubRow(A.id)).budget;

    const res = await release(A.id);
    expect(res.statusCode).toBe(200);
    const club = ClubSchema.parse(res.json());
    expect(club).toMatchObject({ id: A.id, isBot: true, ownerName: null });

    const row = await clubRow(A.id);
    expect(row).toMatchObject({ ownerUserId: null, isBot: true, youthLineup: null });
    expect(row.budget).toBe(budgetBefore);
    expect(await db.select().from(tactics).where(eq(tactics.clubId, A.id))).toHaveLength(0);
    const squadAfter = await db
      .select({ id: players.id })
      .from(players)
      .where(eq(players.clubId, A.id));
    expect(squadAfter).toHaveLength(squadBefore.length);
    // Yalnızca A'nın havuza koyduğu oyuncu çekilir; serbest genç ve B'nin oyuncusu kalır.
    expect((await lotIds()).sort()).toEqual([lot.youthA, lot.listedB].sort());

    const [audit] = await releaseAudits();
    expect(audit).toMatchObject({
      target: A.id,
      before: { owner: "Sahip 1", isBot: false },
      after: { owner: null, isBot: true, withdrawnListings: 1, reason: REASON },
    });

    // Eski menajerin hesabı durur, kulübü yoktur.
    const me = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { cookie: ownerCookie },
    });
    expect(me.statusCode).toBe(200);
    expect(contract.me.response.parse(me.json()).user?.clubId).toBeNull();
  });

  it("menajeri olmayan kulüp yeniden devredilemez; kulüp davetle verilebilir", async () => {
    const again = await release(A.id);
    expect(again.statusCode).toBe(409);
    expect(again.json().error.code).toBe("club_not_managed");
    expect(await releaseAudits()).toHaveLength(1);

    const invite = await app.inject({
      method: "POST",
      url: "/api/admin/invites",
      headers: { cookie: adminCookie },
      payload: { email: "yeni-menajer@test.local", displayName: "Yeni Menajer", clubId: A.id },
    });
    expect(invite.statusCode).toBe(200);
  });
});

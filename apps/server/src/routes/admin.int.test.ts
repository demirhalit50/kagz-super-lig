import {
  AuditLogPageSchema,
  type AuditEntry,
  type Fixture,
  type Standings,
  type Tactic,
} from "@kagz/shared";
import { autoPickTactic } from "@kagz/engine";
import { and, asc, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { auditLog, fixtures, matchEvents, matchInputs, matches, players } from "../db/schema";
import { runMatchday } from "../jobs/matchday";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, login, seedTestLeague, testConfig, type TestClub } from "../test/league";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let admin: string;
let adminCookie: string;
let userCookie: string;

const inDays = (d: number) => new Date(Date.now() + d * 86_400_000);
const dateOnly = (d: Date) => d.toISOString().slice(0, 10);

describe.runIf(HAS_TEST_DB)("admin lig uçları (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    admin = await addAdmin(db);
    app = await buildApp({ db, config: testConfig });
    adminCookie = await login(app, admin);
    userCookie = await login(app, A.email);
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
  const latestAudit = async (action: string) =>
    (
      await db
        .select()
        .from(auditLog)
        .where(eq(auditLog.action, action))
        .orderBy(sql`${auditLog.id} desc`)
        .limit(1)
    )[0]!;
  const fixtureRow = async (id: string) =>
    (await db.select().from(fixtures).where(eq(fixtures.id, id)))[0]!;
  /** A'nın sıradaki maçı (en erken oynanmamış). */
  const nextFixtureOf = async (clubId: string) =>
    (
      await db
        .select()
        .from(fixtures)
        .where(
          and(
            sql`${fixtures.status} <> 'played'`,
            sql`(${fixtures.homeClubId} = ${clubId} or ${fixtures.awayClubId} = ${clubId})`,
          ),
        )
        .orderBy(asc(fixtures.scheduledAt))
        .limit(1)
    )[0]!;
  const autoTactic = async (clubId: string): Promise<Tactic> =>
    autoPickTactic(
      await db
        .select({
          id: players.id,
          position: players.position,
          currentAbility: players.currentAbility,
        })
        .from(players)
        .where(and(eq(players.clubId, clubId), eq(players.squad, "first"))),
    );

  it("admin uçları yalnızca adminlere açık", async () => {
    const body = { startsOn: dateOnly(inDays(3)) };
    expect((await call("POST", "/api/admin/seasons", undefined, body)).statusCode).toBe(401);
    expect((await call("POST", "/api/admin/seasons", userCookie, body)).statusCode).toBe(403);
    const id = "00000000-0000-4000-8000-000000000000";
    const when = { scheduledAt: inDays(5).toISOString(), reason: "deneme gerekçesi" };
    for (const path of [`/api/admin/fixtures/${id}/postpone`, `/api/admin/fixtures/${id}/replay`]) {
      expect((await call("POST", path, userCookie, when)).statusCode).toBe(403);
    }
    expect((await call("GET", "/api/admin/settings", userCookie)).statusCode).toBe(403);
    expect(await db.select().from(fixtures)).toHaveLength(0);
  });

  it("sezon başlatma: geçmiş gün reddedilir; başlar, kayda geçer; sürerken 409", async () => {
    const past = await call("POST", "/api/admin/seasons", adminCookie, {
      startsOn: dateOnly(inDays(-2)),
    });
    expect(past.statusCode).toBe(400);
    expect(
      (await call("POST", "/api/admin/seasons", adminCookie, { startsOn: "yarın" })).statusCode,
    ).toBe(400);

    const startsOn = dateOnly(inDays(3));
    const res = await call("POST", "/api/admin/seasons", adminCookie, { startsOn });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ season: 1, fixtureCount: 132 });

    const entry = await latestAudit("season.start");
    expect(entry).toMatchObject({ target: "1", actorEmail: admin });
    expect(entry.after).toMatchObject({ season: 1, clubs: 12, fixtures: 132, startsOn });

    const again = await call("POST", "/api/admin/seasons", adminCookie, { startsOn });
    expect(again.statusCode).toBe(409);
    expect(again.json().error.code).toBe("season_in_progress");
  });

  it("erteleme: kilitli maçın kilidi geri alınır, taktik yeniden açılır; yeni saatte oynanır", async () => {
    const fixture = await nextFixtureOf(A.id);
    // Maça 30 dakika kalmış gibi: iş maçı kilitler.
    await db
      .update(fixtures)
      .set({ scheduledAt: inDays(0.02) })
      .where(eq(fixtures.id, fixture.id));
    expect((await runMatchday(db)).locked).toContain(fixture.id);
    expect((await fixtureRow(fixture.id)).inputHash).not.toBeNull();
    const tactic = await autoTactic(A.id);
    const save = () => call("PUT", `/api/clubs/${A.id}/tactic`, userCookie, tactic);
    expect((await save()).statusCode).toBe(409);

    const lockedFor = (await fixtureRow(fixture.id)).scheduledAt.toISOString();
    const url = `/api/admin/fixtures/${fixture.id}/postpone`;
    const pastTime = await call("POST", url, adminCookie, {
      scheduledAt: inDays(-1).toISOString(),
    });
    expect(pastTime.statusCode).toBe(400);

    const scheduledAt = inDays(4).toISOString();
    const res = await call("POST", url, adminCookie, { scheduledAt, reason: "Sunucu bakımı" });
    expect(res.statusCode).toBe(200);
    expect(res.json<Fixture>()).toMatchObject({
      id: fixture.id,
      status: "scheduled",
      scheduledAt,
      inputHash: null,
      score: null,
    });
    expect(
      await db.select().from(matchInputs).where(eq(matchInputs.fixtureId, fixture.id)),
    ).toHaveLength(0);
    expect((await save()).statusCode).toBe(200);

    const entry = await latestAudit("fixture.postpone");
    expect(entry).toMatchObject({
      target: fixture.id,
      before: { scheduledAt: lockedFor },
      after: { scheduledAt, reason: "Sunucu bakımı" },
    });

    // Yeni saatte: yeniden kilitlenir (yeni özet) ve oynanır.
    const summary = await runMatchday(db, { now: new Date(Date.parse(scheduledAt) + 60_000) });
    expect(summary.played.map((p) => p.fixtureId)).toContain(fixture.id);
    expect(summary.failed).toEqual([]);

    // Oynanmış maç ertelenemez; olmayan maç 404.
    const late = await call("POST", url, adminCookie, { scheduledAt: inDays(9).toISOString() });
    expect(late.statusCode).toBe(409);
    expect(late.json().error.code).toBe("fixture_not_postponable");
    const missing = await call(
      "POST",
      "/api/admin/fixtures/00000000-0000-4000-8000-000000000000/postpone",
      adminCookie,
      { scheduledAt },
    );
    expect(missing.statusCode).toBe(404);
  }, 120_000);

  it("yeniden oynatma: sonuç silinir, yeni seed hash'i yayımlanır; kartlar ve sakatlıklar kalır", async () => {
    const [played] = await db.select().from(fixtures).where(eq(fixtures.status, "played"));
    const before = await fixtureRow(played!.id);
    const [result] = await db.select().from(matches).where(eq(matches.fixtureId, played!.id));
    const playedCount = async (clubId: string) =>
      (await call("GET", "/api/standings")).json<Standings>().rows.find((r) => r.clubId === clubId)!
        .played;
    const homeBefore = await playedCount(played!.homeClubId);
    const awayBefore = await playedCount(played!.awayClubId);
    expect(homeBefore).toBeGreaterThanOrEqual(1);
    const cards = async () =>
      (
        await db
          .select({
            total: sql<number>`coalesce(sum(${players.yellowCards} + ${players.suspendedMatches} + ${players.injuredMatches}), 0)::int`,
          })
          .from(players)
      )[0]!.total;
    const cardsBefore = await cards();

    const url = `/api/admin/fixtures/${played!.id}/replay`;
    const scheduledAt = inDays(6).toISOString();
    // Gerekçe zorunlu; saat gelecekte olmalı.
    expect((await call("POST", url, adminCookie, { scheduledAt })).statusCode).toBe(400);
    expect(
      (
        await call("POST", url, adminCookie, {
          scheduledAt: inDays(-1).toISOString(),
          reason: "Motor hatası düzeltildi",
        })
      ).statusCode,
    ).toBe(400);

    const res = await call("POST", url, adminCookie, {
      scheduledAt,
      reason: "Motor hatası düzeltildi",
    });
    expect(res.statusCode).toBe(200);
    const after = await fixtureRow(played!.id);
    expect(res.json<Fixture>()).toMatchObject({
      id: played!.id,
      status: "scheduled",
      scheduledAt,
      score: null,
      inputHash: null,
      seedHash: after.seedHash,
    });
    expect(after.seed).not.toBe(before.seed);
    expect(after.seedHash).not.toBe(before.seedHash);
    expect(await db.select().from(matches).where(eq(matches.fixtureId, played!.id))).toHaveLength(
      0,
    );
    expect(
      await db.select().from(matchEvents).where(eq(matchEvents.fixtureId, played!.id)),
    ).toHaveLength(0);
    expect(
      await db.select().from(matchInputs).where(eq(matchInputs.fixtureId, played!.id)),
    ).toHaveLength(0);

    // Puan tablosundan düşer; girdi yeniden gizlidir; kartlar ve sakatlıklar kalır.
    expect(await playedCount(played!.homeClubId)).toBe(homeBefore - 1);
    expect(await playedCount(played!.awayClubId)).toBe(awayBefore - 1);
    expect((await call("GET", `/api/matches/${played!.id}/verification`)).statusCode).toBe(409);
    expect(await cards()).toBe(cardsBefore);

    const entry = await latestAudit("match.replay");
    expect(entry).toMatchObject({
      target: played!.id,
      before: { score: `${result!.homeScore}–${result!.awayScore}`, seedHash: before.seedHash },
      after: { seedHash: after.seedHash, scheduledAt, reason: "Motor hatası düzeltildi" },
    });
    // Yeni seed yanıta ve kayda sızmaz.
    expect(res.body + JSON.stringify(entry)).not.toContain(after.seed);

    // Oynanmamış maç yeniden oynatılamaz.
    const again = await call("POST", url, adminCookie, {
      scheduledAt,
      reason: "Motor hatası düzeltildi",
    });
    expect(again.statusCode).toBe(409);
    expect(again.json().error.code).toBe("fixture_not_played");
  });

  it("ayar güncelleme: geçersiz değer 400 invalid_value; kayıt önce → sonra; açıklama döner", async () => {
    const url = "/api/admin/settings/league.tacticLockMinutes";
    const bad = await call("PUT", url, adminCookie, { value: "altmış" });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error.code).toBe("invalid_value");
    expect(
      (await call("PUT", "/api/admin/settings/yok.boyle", adminCookie, { value: 1 })).statusCode,
    ).toBe(404);

    const ok = await call("PUT", url, adminCookie, { value: 90 });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({
      key: "league.tacticLockMinutes",
      value: 90,
      isDefault: false,
      defaultValue: 60,
      description: expect.stringContaining("kilit"),
    });
    expect(await latestAudit("settings.update")).toMatchObject({
      target: "league.tacticLockMinutes",
      before: { value: 60 },
      after: { value: 90 },
    });
    const list = (await call("GET", "/api/admin/settings", adminCookie)).json<
      { key: string; value: unknown; description?: string }[]
    >();
    expect(list.find((s) => s.key === "league.tacticLockMinutes")).toMatchObject({
      value: 90,
      defaultValue: 60,
    });
    // Varsayılana alma: aynı uçla varsayılan değer kaydedilir, işlem kaydına düşer.
    expect((await call("PUT", url, adminCookie, { value: 60 })).json()).toMatchObject({
      value: 60,
    });
    expect(await latestAudit("settings.update")).toMatchObject({
      before: { value: 90 },
      after: { value: 60 },
    });
    expect(list.every((s) => typeof s.description === "string")).toBe(true);
  });

  it("işlem kaydı: üyelere açık, en yeniden eskiye, sayfalı; e-posta ve seed yok", async () => {
    expect((await call("GET", "/api/audit-log")).statusCode).toBe(401);
    const res = await call("GET", "/api/audit-log", userCookie);
    expect(res.statusCode).toBe(200);
    const page = AuditLogPageSchema.parse(res.json());
    const actions = page.entries.map((e) => e.action);
    // İki ayar kaydı: değiştirme ve varsayılana alma.
    expect(actions.slice(0, 3)).toEqual(["settings.update", "settings.update", "match.replay"]);
    expect(actions).toEqual(expect.arrayContaining(["fixture.postpone", "season.start"]));
    for (let i = 1; i < page.entries.length; i++) {
      expect(page.entries[i]!.id).toBeLessThan(page.entries[i - 1]!.id);
    }
    expect(page.entries[0]!.actor).toMatchObject({ displayName: "Lig Yöneticisi" });
    expect(page.nextCursor).toBeNull();
    // E-posta ve maç seed'leri hiçbir kayıtta yok.
    expect(res.body).not.toContain(admin);
    for (const f of await db.select({ seed: fixtures.seed }).from(fixtures).limit(40)) {
      expect(res.body).not.toContain(f.seed);
    }

    // Sayfalama: 2'şer kayıt, imleçle devam.
    const first = AuditLogPageSchema.parse(
      (await call("GET", "/api/audit-log?limit=2", userCookie)).json(),
    );
    expect(first.entries).toHaveLength(2);
    expect(first.nextCursor).toBe(first.entries[1]!.id);
    const second = AuditLogPageSchema.parse(
      (await call("GET", `/api/audit-log?limit=2&cursor=${first.nextCursor}`, userCookie)).json(),
    );
    const seen: AuditEntry[] = [...first.entries, ...second.entries];
    expect(seen.map((e) => e.id)).toEqual(page.entries.slice(0, seen.length).map((e) => e.id));
  });
});

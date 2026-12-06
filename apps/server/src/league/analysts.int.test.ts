import {
  AnalystPublicSchema,
  AnalystShortlistSchema,
  ClubAnalystSchema,
  type AnalystShortlist,
} from "@kagz/shared";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { analysts, auditLog, budgetTransactions, clubs, players } from "../db/schema";
import { analystSalary, analystSigningFee } from "../domain/analysts";
import { SETTINGS } from "../settings/defaults";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { ensureBotAnalysts } from "./analyst-shortlist";
import { startSeason } from "./service";

const DAY = 24 * 3_600_000;
const inDays = (d: number) => new Date(Date.now() + d * DAY).toISOString().slice(0, 10);

describe.runIf(HAS_TEST_DB)(
  "analist: aday listesi, imza, kovma, botlar (gerçek veritabanı)",
  () => {
    let db: Db;
    let close: () => Promise<void>;
    let app: FastifyInstance;
    let A: TestClub;
    let B: TestClub;
    let C: TestClub;
    let cookieA: string;
    let cookieB: string;
    let list: AnalystShortlist;

    const get = (url: string, cookie?: string) =>
      app.inject({ method: "GET", url, headers: cookie ? { cookie } : {} });
    const error = (res: { json: () => unknown }) =>
      (res.json() as { error: { code: string } }).error.code;
    const budgetOf = async (clubId: string) =>
      (await db.select({ budget: clubs.budget }).from(clubs).where(eq(clubs.id, clubId)))[0]!
        .budget;
    const sign = (clubId: string, candidateId: string, cookie: string) =>
      app.inject({
        method: "POST",
        url: `/api/clubs/${clubId}/analyst/shortlist/${candidateId}`,
        headers: { cookie },
        payload: { contractSeasons: 2 },
      });

    beforeAll(async () => {
      ({ db, close } = await createTestDb());
      [A, B, C] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
      app = await buildApp({ db, config: testConfig, now: () => new Date() });
      cookieA = await login(app, A.email);
      cookieB = await login(app, B.email);
      await startSeason(db, { startsOn: inDays(10), actor: null });
      await db.update(players).set({ contractUntilSeason: 9 }).where(eq(players.squad, "first"));
    });

    afterAll(async () => {
      await app?.close();
      await close?.();
    });

    it("liste yalnızca sahibine; kulüpsüz adaylar, maaş ve imza ücreti özelliklerden", async () => {
      expect((await get(`/api/clubs/${A.id}/analyst/shortlist`, cookieB)).statusCode).toBe(403);
      const res = await get(`/api/clubs/${A.id}/analyst/shortlist`, cookieA);
      expect(res.statusCode).toBe(200);
      list = AnalystShortlistSchema.parse(res.json());
      expect(list.candidates.length).toBeGreaterThan(0);
      expect(list).toMatchObject({ signedThisWeek: false, replaceCost: null });
      for (const c of list.candidates) {
        expect(c.analyst.clubId).toBeNull();
        const salary = analystSalary(c.analyst.attributes, SETTINGS["analyst.salary"].default);
        expect(c.salary).toBe(salary);
        expect(c.signingFee).toBe(
          analystSigningFee(salary, SETTINGS["analyst.basePriceMultiple"].default),
        );
      }
      // Hafta içinde aynı liste.
      const again = AnalystShortlistSchema.parse(
        (await get(`/api/clubs/${A.id}/analyst/shortlist`, cookieA)).json(),
      );
      expect(again.candidates.map((c) => c.id)).toEqual(list.candidates.map((c) => c.id));
      // Analisti yok.
      const club = ClubAnalystSchema.parse(
        (await get(`/api/clubs/${A.id}/analyst`, cookieA)).json(),
      );
      expect(club).toMatchObject({ analyst: null, contract: null });
    });

    it("imza: imza ücreti bütçeden düşer; analist herkese açık listede; haftada bir imza", async () => {
      const pick = list.candidates[0]!;
      const before = await budgetOf(A.id);
      const res = await sign(A.id, pick.id, cookieA);
      expect(res.statusCode).toBe(200);
      const club = ClubAnalystSchema.parse(res.json());
      expect(club.analyst?.id).toBe(pick.analyst.id);
      expect(club.contract).toMatchObject({ salary: pick.salary, seasonsLeft: 2 });
      expect(await budgetOf(A.id)).toBe(before - pick.signingFee);
      const [fee] = await db
        .select()
        .from(budgetTransactions)
        .where(
          and(eq(budgetTransactions.clubId, A.id), eq(budgetTransactions.kind, "transferPurchase")),
        );
      expect(fee?.amount).toBe(-pick.signingFee);

      const all = z.array(AnalystPublicSchema).parse((await get("/api/analysts", cookieB)).json());
      expect(all.map((a) => a.id)).toContain(pick.analyst.id);

      const second = await sign(A.id, list.candidates[1]?.id ?? pick.id, cookieA);
      expect(second.statusCode).toBe(list.candidates[1] ? 409 : 404);
      if (list.candidates[1]) expect(error(second)).toBe("already_signed_this_week");
      expect((await sign(A.id, pick.id, cookieB)).statusCode).toBe(403);
    });

    it("kovma: tazminat, analist serbest kalır, işlem kaydı; ikinci kovma 409", async () => {
      expect(
        (
          await app.inject({
            method: "DELETE",
            url: `/api/clubs/${A.id}/analyst`,
            headers: { cookie: cookieB },
          })
        ).statusCode,
      ).toBe(403);
      const before = ClubAnalystSchema.parse(
        (await get(`/api/clubs/${A.id}/analyst`, cookieA)).json(),
      );
      const budget = await budgetOf(A.id);
      const res = await app.inject({
        method: "DELETE",
        url: `/api/clubs/${A.id}/analyst`,
        headers: { cookie: cookieA },
      });
      expect(res.statusCode).toBe(200);
      expect(ClubAnalystSchema.parse(res.json()).analyst).toBeNull();
      expect(await budgetOf(A.id)).toBe(budget - before.contract!.fireCost);
      const [row] = await db.select().from(analysts).where(eq(analysts.id, before.analyst!.id));
      expect(row).toMatchObject({ clubId: null, lastClubId: A.id, salary: 0 });
      const audit = await db.select().from(auditLog).where(eq(auditLog.action, "analyst.fire"));
      expect(audit).toHaveLength(1);
      const again = await app.inject({
        method: "DELETE",
        url: `/api/clubs/${A.id}/analyst`,
        headers: { cookie: cookieA },
      });
      expect(again.statusCode).toBe(409);
      expect(error(again)).toBe("no_analyst");
    });

    it("bot kulüp analistsiz kalınca kendiliğinden tutar (bir kez)", async () => {
      await db.update(clubs).set({ isBot: true }).where(eq(clubs.id, C.id));
      expect(await ensureBotAnalysts(db)).toBeGreaterThanOrEqual(1);
      expect(await ensureBotAnalysts(db)).toBe(0);
      const [row] = await db.select().from(analysts).where(eq(analysts.clubId, C.id));
      expect(row?.salary).toBeGreaterThan(0);
      expect(row?.contractUntilSeason).not.toBeNull();
    });
  },
);

import { BUG_REPORTS_PER_DAY, BugReportSchema } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { auditLog } from "../db/schema";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import {
  addAdmin,
  addFixture,
  login,
  seedTestLeague,
  testConfig,
  type TestClub,
} from "../test/league";

describe.runIf(HAS_TEST_DB)("hata bildir (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let player: string;
  let admin: string;
  let fixtureId: string;

  const call = (method: "GET" | "POST", url: string, cookie?: string, payload?: object) =>
    app.inject({
      method,
      url: `/api${url}`,
      headers: cookie ? { cookie } : {},
      ...(payload ? { payload } : {}),
    });
  const body = () => ({ fixtureId, second: 754.5, kind: "ball", note: " Top kaydı ", view: "3d" });
  const list = async () =>
    z.array(BugReportSchema).parse((await call("GET", "/admin/bug-reports", admin)).json());

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    const [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    fixtureId = await addFixture(db, A.id, B.id, -200);
    const email = await addAdmin(db);
    app = await buildApp({ db, config: testConfig });
    player = await login(app, A.email);
    admin = await login(app, email);
  });
  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("üye bildirir, yalnızca admin okur; maç ve an kayıtlıdır", async () => {
    expect((await call("POST", "/bug-reports", undefined, body())).statusCode).toBe(401);
    expect((await call("POST", "/bug-reports", player, body())).statusCode).toBe(200);
    expect((await call("GET", "/admin/bug-reports", player)).statusCode).toBe(403);
    const [report] = await list();
    expect(report).toMatchObject({ second: 754.5, kind: "ball", note: "Top kaydı", done: false });
    expect(report!.match).toContain(" – ");
  });

  it("geçersiz tür 400, olmayan maç 404", async () => {
    expect((await call("POST", "/bug-reports", player, { ...body(), kind: "x" })).statusCode).toBe(
      400,
    );
    const missing = { ...body(), fixtureId: "00000000-0000-4000-8000-000000000000" };
    expect((await call("POST", "/bug-reports", player, missing)).statusCode).toBe(404);
  });

  it("çözülen sona iner, işlem kaydına düşer; günlük sınır vardır", async () => {
    await call("POST", "/bug-reports", player, { ...body(), kind: "sound" });
    const [first] = await list();
    const url = `/admin/bug-reports/${first!.id}/done`;
    expect((await call("POST", url, player, { done: true })).statusCode).toBe(403);
    expect((await call("POST", url, admin, { done: true })).statusCode).toBe(200);
    expect((await list()).at(-1)).toMatchObject({ id: first!.id, done: true });
    expect((await db.select().from(auditLog)).some((a) => a.action === "bugReport.done")).toBe(
      true,
    );
    for (let n = 2; n < BUG_REPORTS_PER_DAY; n++)
      expect((await call("POST", "/bug-reports", player, body())).statusCode).toBe(200);
    expect((await call("POST", "/bug-reports", player, body())).statusCode).toBe(429);
  });
});

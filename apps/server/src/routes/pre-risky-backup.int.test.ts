import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { PreRiskyBackup } from "../backup/pre-risky";
import type { Db } from "../db/client";
import { auditLog } from "../db/schema";
import { HttpError } from "../http/errors";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, login, seedTestLeague, testConfig } from "../test/league";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let cookie: string;
const labels: string[] = [];
let failing = false;

const backup: PreRiskyBackup = {
  async run(label) {
    labels.push(label);
    if (failing) throw new HttpError(503, "backup_failed", "yedek alınamadı");
    return `/yedek/${label}.dump`;
  },
};

const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);

describe.runIf(HAS_TEST_DB)("riskli admin işleminden önce yedek (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    await seedTestLeague(db, 2);
    app = await buildApp({ db, config: testConfig, backup });
    cookie = await login(app, await addAdmin(db));
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const post = (url: string, payload: object) =>
    app.inject({ method: "POST", url: `/api${url}`, headers: { cookie }, payload });
  const audits = async (action: string) =>
    (await db.select().from(auditLog).where(eq(auditLog.action, action))).length;

  it("yedek alınamazsa sezon başlamaz ve lig sıfırlanmaz", async () => {
    failing = true;
    const start = await post("/admin/seasons", { startsOn: inDays(7) });
    expect(start.statusCode).toBe(503);
    expect(start.json().error.code).toBe("backup_failed");
    expect(await audits("season.start")).toBe(0);

    const reset = await post("/admin/league/reset", {
      confirm: "SIFIRLA",
      reason: "Yeni sezona herkes eşit başlasın",
    });
    expect(reset.statusCode).toBe(503);
    expect(await audits("league.reset")).toBe(0);
    expect(labels).toEqual(["sezon-baslat", "lig-sifirla"]);
  });

  it("yedek alınınca işlem yapılır", async () => {
    failing = false;
    labels.length = 0;
    const start = await post("/admin/seasons", { startsOn: inDays(7) });
    expect(start.statusCode).toBe(200);
    expect(await audits("season.start")).toBe(1);
    expect(labels).toEqual(["sezon-baslat"]);
  });

  it("geçersiz istekte yedek alınmaz", async () => {
    labels.length = 0;
    const res = await post("/admin/seasons", { startsOn: "2000-01-01" });
    expect(res.statusCode).toBe(400);
    expect(labels).toEqual([]);
  });
});

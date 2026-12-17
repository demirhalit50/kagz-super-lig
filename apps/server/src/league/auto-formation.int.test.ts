import { MatchPreviewSchema } from "@kagz/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { clubs, matchInputs, settings } from "../db/schema";
import { botFormation } from "../domain/bot-formation";
import { runMatchday } from "../jobs/matchday";
import { SETTINGS } from "../settings/defaults";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { autoFormationOf } from "./auto-formation";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let human: TestClub;
let bot: TestClub;
let cookie: string;

describe.runIf(HAS_TEST_DB)("bot formasyonu (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [human, bot] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    app = await buildApp({ db, config: testConfig });
    cookie = await login(app, human.email);
    // İkinci kulüp menajersiz bot olur.
    await db.update(clubs).set({ isBot: true, ownerUserId: null }).where(eq(clubs.id, bot.id));
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const expected = () => botFormation(bot.id, SETTINGS["bot.formations"].default);

  it("bot havuzdan kendi formasyonunu alır, menajerli kulüp varsayılanı (undefined)", async () => {
    expect(await autoFormationOf(db, human.id)).toBeUndefined();
    expect(await autoFormationOf(db, bot.id)).toBe(expected());
    expect(SETTINGS["bot.formations"].default).toContain(expected());
  });

  it("havuz ayardan okunur", async () => {
    const value = ["5-4-1"];
    await db
      .insert(settings)
      .values({ key: "bot.formations", value })
      .onConflictDoUpdate({ target: settings.key, set: { value } });
    expect(await autoFormationOf(db, bot.id)).toBe("5-4-1");
    await db.delete(settings).where(eq(settings.key, "bot.formations"));
    expect(await autoFormationOf(db, bot.id)).toBe(expected());
  });

  it("maç önü ve kilitlenen maç girdisi botun formasyonuyla; menajerli kulüp 4-4-2", async () => {
    const fixtureId = await addFixture(db, human.id, bot.id, 30);
    const res = await app.inject({
      method: "GET",
      url: `/api/matches/${fixtureId}/preview`,
      headers: { cookie },
    });
    expect(res.statusCode).toBe(200);
    const preview = MatchPreviewSchema.nullable().parse(res.json())!;
    expect(preview.home).toMatchObject({ source: "auto", formation: "4-4-2" });
    expect(preview.away).toMatchObject({ source: "auto", formation: expected() });

    const summary = await runMatchday(db);
    expect(summary.locked).toEqual([fixtureId]);
    const [row] = await db.select().from(matchInputs).where(eq(matchInputs.fixtureId, fixtureId));
    expect(row!.input.home.tactic.formation).toBe("4-4-2");
    expect(row!.input.away.tactic.formation).toBe(expected());
    expect(row!.input.away.tactic.lineup).toHaveLength(11);
  });
});

import { autoPickTactic } from "@kagz/engine";
import { MatchPreviewSchema, type Tactic } from "@kagz/shared";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { matchInputs, players, tactics } from "../db/schema";
import { runMatchday } from "../jobs/matchday";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, login, seedTestLeague, testConfig, type TestClub } from "../test/league";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let B: TestClub;
let C: TestClub;
let cookieC: string;
/** A–B 30 dk sonra; B–C 3 gün sonra. */
let soon: string;
let later: string;

const inMinutes = (m: number) => new Date(Date.now() + m * 60_000);
const DAY = 24 * 60;

describe.runIf(HAS_TEST_DB)("maç önü: muhtemel 11'ler (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
    app = await buildApp({ db, config: testConfig });
    cookieC = await login(app, C.email);
    soon = await addFixture(db, A.id, B.id, 30);
    later = await addFixture(db, B.id, C.id, 3 * DAY, "scheduled", 2);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const get = (url: string, cookie?: string) =>
    app.inject({ method: "GET", url, headers: cookie ? { cookie } : {} });
  const preview = async (fixtureId: string) => {
    const res = await get(`/api/matches/${fixtureId}/preview`, cookieC);
    expect(res.statusCode).toBe(200);
    return MatchPreviewSchema.nullable().parse(res.json());
  };
  const saveTactic = async (club: TestClub): Promise<Tactic> => {
    const squad = await db
      .select({
        id: players.id,
        position: players.position,
        currentAbility: players.currentAbility,
      })
      .from(players)
      .where(and(eq(players.clubId, club.id), eq(players.squad, "first")));
    const tactic = autoPickTactic(squad);
    await db
      .insert(tactics)
      .values({ clubId: club.id, tactic })
      .onConflictDoUpdate({ target: tactics.clubId, set: { tactic } });
    return tactic;
  };

  it("giriş ister; olmayan maç 404", async () => {
    expect((await get(`/api/matches/${soon}/preview`)).statusCode).toBe(401);
    expect((await get(`/api/matches/nope/preview`, cookieC)).statusCode).toBe(404);
    const missing = "00000000-0000-4000-8000-000000000000";
    expect((await get(`/api/matches/${missing}/preview`, cookieC)).statusCode).toBe(404);
  });

  it("maçta oynamayan menajer de görür: kayıt yoksa otomatik dizilim, yalnızca formasyon ve ilk 11", async () => {
    const p = (await preview(soon))!;
    expect(p.fixtureId).toBe(soon);
    for (const [side, club] of [
      [p.home, A],
      [p.away, B],
    ] as const) {
      expect(side).toMatchObject({ source: "auto", final: false });
      expect(side!.starters.map((s) => s.slot)).toEqual([...Array(11).keys()]);
      expect(side!.starters.every((s) => club.first.includes(s.playerId))).toBe(true);
    }
    // Rol, talimat ve yedek yanıta girmez (şema .strict()).
    expect(Object.keys(p.home!).sort()).toEqual(["final", "formation", "source", "starters"]);
  });

  it("kayıtlı taktik: maç saatine göre onarılır (cezalı oyuncu çıkar)", async () => {
    const saved = await saveTactic(A);
    let p = (await preview(soon))!;
    expect(p.home!.source).toBe("saved");
    expect(p.home!.formation).toBe(saved.formation);
    expect(p.home!.starters.map((s) => s.playerId)).toEqual(
      [...saved.lineup].sort((a, b) => a.slot - b.slot).map((s) => s.playerId),
    );

    const banned = saved.lineup.find((s) => s.slot === 5)!.playerId;
    await db.update(players).set({ suspendedMatches: 1 }).where(eq(players.id, banned));
    p = (await preview(soon))!;
    expect(p.home!.source).toBe("saved");
    expect(p.home!.starters.map((s) => s.playerId)).not.toContain(banned);
    await db.update(players).set({ suspendedMatches: 0 }).where(eq(players.id, banned));
  });

  it("ileri tarihli maç da önizlenir; kilitlenince dizilim kesinleşir, başlayınca önizleme kalkar", async () => {
    expect((await preview(later))!.home!.source).toBe("auto");

    const summary = await runMatchday(db);
    expect(summary.locked).toEqual([soon]);
    const [row] = await db.select().from(matchInputs).where(eq(matchInputs.fixtureId, soon));
    const input = row!.input;
    const p = (await preview(soon))!;
    expect(p.home).toMatchObject({ source: "saved", final: true });
    expect(p.away).toMatchObject({ source: "auto", final: true });
    expect(p.home!.starters.map((s) => s.playerId)).toEqual(
      [...input.home.tactic.lineup].sort((a, b) => a.slot - b.slot).map((s) => s.playerId),
    );

    await runMatchday(db, { now: inMinutes(31) });
    expect(await preview(soon)).toBeNull();
  });
});

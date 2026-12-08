import { autoPickTactic } from "@kagz/engine";
import { MatchFixingCasesSchema, type Tactic } from "@kagz/shared";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { auditLog, fixtures, inboxMessages, players, tactics, users } from "../db/schema";
import { matchFixingScores } from "../db/schema-social";
import { runMatchday } from "../jobs/matchday";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import {
  addAdmin,
  addFixture,
  login,
  seedTestLeague,
  testConfig,
  type TestClub,
} from "../test/league";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let B: TestClub;
let adminCookie: string;
let ownerCookie: string;

describe.runIf(HAS_TEST_DB)("şike tespiti (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    app = await buildApp({ db, config: testConfig });
    adminCookie = await login(app, await addAdmin(db));
    ownerCookie = await login(app, B.email);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const call = (url: string, cookie: string) =>
    app.inject({ method: "GET", url: `/api${url}`, headers: { cookie } });

  /** Kaleye saha oyuncusu, en pasif taktik. */
  const sabotage = async (club: TestClub): Promise<Tactic> => {
    const squad = await db
      .select({
        id: players.id,
        position: players.position,
        currentAbility: players.currentAbility,
      })
      .from(players)
      .where(and(eq(players.clubId, club.id), eq(players.squad, "first")));
    const auto = autoPickTactic(squad);
    const used = new Set(auto.lineup.map((s) => s.playerId));
    const outfield = squad.find((p) => p.position !== "GK" && !used.has(p.id))!;
    const lineup = auto.lineup.map((s) => (s.slot === 0 ? { ...s, playerId: outfield.id } : s));
    const tactic: Tactic = {
      ...auto,
      lineup,
      bench: auto.bench.filter((id) => id !== outfield.id),
      instructions: { ...auto.instructions, mentality: 1, pressing: 1 },
    };
    await db.insert(tactics).values({ clubId: club.id, tactic });
    return tactic;
  };

  it("lig maçı bitince puan yazılır, eşiği geçen için adminlere kırmızı bülten", async () => {
    await sabotage(A);
    const id = await addFixture(db, A.id, B.id, -1);
    for (let i = 0; i < 3; i++) {
      const [f] = await db.select().from(fixtures).where(eq(fixtures.id, id));
      if (f!.status === "played") break;
      await runMatchday(db);
    }
    const [f] = await db.select().from(fixtures).where(eq(fixtures.id, id));
    expect(f!.status).toBe("played");

    const scores = await db
      .select()
      .from(matchFixingScores)
      .where(eq(matchFixingScores.fixtureId, id));
    const a = scores.find((s) => s.clubId === A.id)!;
    const b = scores.find((s) => s.clubId === B.id)!;
    expect(a.flagged).toBe(true);
    expect(a.signals.map((s) => s.kind)).toEqual(
      expect.arrayContaining(["strength", "position", "passive"]),
    );
    expect(a.played).toHaveLength(11);
    expect(b.points).toBeLessThan(a.points);

    const [admin] = await db.select().from(users).where(eq(users.role, "admin"));
    const inbox = await db
      .select()
      .from(inboxMessages)
      .where(and(eq(inboxMessages.userId, admin!.id), eq(inboxMessages.topic, "matchFixing")));
    expect(inbox).toHaveLength(1);
    expect(inbox[0]!.path).toBe(`/admin/match-fixing/${id}`);
    // Menajerlere bülten gitmez.
    const others = await db
      .select()
      .from(inboxMessages)
      .where(eq(inboxMessages.topic, "matchFixing"));
    expect(others).toHaveLength(1);

    // Liste yalnızca admine; kendi kulübü olmayan admin karar verebilir.
    expect((await call("/admin/match-fixing", ownerCookie)).statusCode).toBe(403);
    const list = MatchFixingCasesSchema.parse(
      (await call("/admin/match-fixing", adminCookie)).json(),
    );
    expect(list.cases).toHaveLength(1);
    expect(list.cases[0]).toMatchObject({ fixtureId: id, ownClub: false });
    expect(list.cases[0]!.suspects[0]).toMatchObject({
      clubId: A.id,
      flagged: true,
      status: "open",
    });

    // İşlem kaydı: bülten yalnızca adminlere görünür.
    expect(
      await db.select().from(auditLog).where(eq(auditLog.action, "matchFixing.flag")),
    ).toHaveLength(1);
    const actions = (cookie: string) =>
      call("/audit-log?limit=100", cookie).then((r) =>
        (r.json().entries as { action: string }[]).map((e) => e.action),
      );
    expect(await actions(ownerCookie)).not.toContain("matchFixing.flag");
    expect(await actions(adminCookie)).toContain("matchFixing.flag");
  }, 60_000);
});

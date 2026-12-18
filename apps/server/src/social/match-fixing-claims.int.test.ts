import {
  MatchFixingCasesSchema,
  MatchFixingClaimSchema,
  MatchFixingDetailSchema,
  MyMatchFixingClaimsSchema,
} from "@kagz/shared";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { inboxMessages, news, settings, users } from "../db/schema";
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
let C: TestClub;
let adminCookie: string;
let cCookie: string;

describe.runIf(HAS_TEST_DB)("şike iddiası (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
    app = await buildApp({ db, config: testConfig });
    adminCookie = await login(app, await addAdmin(db));
    cCookie = await login(app, C.email);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const req = (method: "GET" | "POST", url: string, cookie: string, payload?: unknown) =>
    app.inject({ method, url: `/api${url}`, headers: { cookie }, payload: payload as object });
  const code = (res: { json: () => unknown }) =>
    (res.json() as { error?: { code?: string } }).error?.code;
  const reason = "Kalesine saha oyuncusu koydu, bilerek kaybetti";

  it("iddia, admin kuyruğu, karara bağlama ve sezon hakkı", async () => {
    const scheduled = await addFixture(db, A.id, B.id, 60);
    const played = await addFixture(db, A.id, B.id, -60, "played", 2);

    const early = await req("POST", `/fixtures/${scheduled}/match-fixing-claim`, cCookie, {
      reason,
    });
    expect(early.statusCode).toBe(409);
    expect(code(early)).toBe("fixture_not_played");
    const short = await req("POST", `/fixtures/${played}/match-fixing-claim`, cCookie, {
      reason: "kısa",
    });
    expect(short.statusCode).toBe(400);
    // Menajer kendi kulübünün maçı için iddiada bulunamaz.
    const own = await req(
      "POST",
      `/fixtures/${played}/match-fixing-claim`,
      await login(app, A.email),
      {
        reason,
      },
    );
    expect(own.statusCode).toBe(409);
    expect(code(own)).toBe("own_match");

    const res = await req("POST", `/fixtures/${played}/match-fixing-claim`, cCookie, { reason });
    expect(res.statusCode).toBe(200);
    const claim = MatchFixingClaimSchema.parse(res.json());
    expect(claim).toMatchObject({ fixtureId: played, status: "open" });
    expect(claim.claimantClubName).not.toBe("?");

    const again = await req("POST", `/fixtures/${played}/match-fixing-claim`, cCookie, { reason });
    expect(code(again)).toBe("already_claimed");

    // Bütün adminlere kırmızı bülten; menajerlere gitmez.
    const bulletins = await db
      .select()
      .from(inboxMessages)
      .where(eq(inboxMessages.topic, "matchFixing"));
    const [admin] = await db.select().from(users).where(eq(users.role, "admin"));
    expect(bulletins).toHaveLength(1);
    expect(bulletins[0]!.userId).toBe(admin!.id);

    // Kuyrukta ve taramada görünür; işlem kaydında yalnızca adminler görür.
    const list = MatchFixingCasesSchema.parse(
      (await req("GET", "/admin/match-fixing", adminCookie)).json(),
    );
    expect(list.cases.find((c) => c.fixtureId === played)).toMatchObject({ openClaims: 1 });
    const detail = MatchFixingDetailSchema.parse(
      (await req("GET", `/admin/match-fixing/${played}`, adminCookie)).json(),
    );
    expect(detail.claims.map((c) => c.id)).toEqual([claim.id]);
    const publicAudit = JSON.stringify((await req("GET", "/audit-log", cCookie)).json());
    expect(publicAudit).not.toContain("matchFixing.claim");

    const decided = await req(
      "POST",
      `/admin/match-fixing/claims/${claim.id}/decide`,
      adminCookie,
      {
        upheld: false,
        note: "Kaleci sakattı, şike değil",
        announce: true,
      },
    );
    expect(decided.statusCode).toBe(200);
    // Karar ve not haberde; iddia edenin kulübü yazılmaz.
    const claimNews = await db.select().from(news).where(eq(news.kind, "matchFixing"));
    expect(claimNews).toHaveLength(1);
    expect(claimNews[0]!.title).toBe("Şike iddiası yersiz bulundu");
    expect(claimNews[0]!.body).toContain("Kaleci sakattı, şike değil");
    expect(claimNews[0]!.clubIds).toEqual([]);
    expect(MatchFixingClaimSchema.parse(decided.json())).toMatchObject({
      status: "rejected",
      decisionNote: "Kaleci sakattı, şike değil",
    });
    const twice = await req("POST", `/admin/match-fixing/claims/${claim.id}/decide`, adminCookie, {
      upheld: true,
      note: "Yeniden",
    });
    expect(code(twice)).toBe("claim_decided");

    // İddia eden kararı mesaj kutusunda görür.
    const [cUser] = await db.select().from(users).where(eq(users.email, C.email));
    const decisionMail = await db
      .select()
      .from(inboxMessages)
      .where(and(eq(inboxMessages.userId, cUser!.id), eq(inboxMessages.topic, "matchFixing")));
    expect(decisionMail).toHaveLength(1);
    expect(decisionMail[0]!.path).toBe(`/matches/${played}`);

    const mine = MyMatchFixingClaimsSchema.parse(
      (await req("GET", "/me/match-fixing-claims", cCookie)).json(),
    );
    expect(mine).toMatchObject({ limit: 3, remaining: 2 });
    expect(mine.claims[0]).toMatchObject({ status: "rejected" });

    // Sezon hakkı biterse 409.
    await db
      .insert(settings)
      .values({ key: "matchFixing.claimsPerSeason", value: 1 })
      .onConflictDoUpdate({ target: settings.key, set: { value: 1 } });
    const other = await addFixture(db, B.id, A.id, -30, "played", 3);
    const limited = await req("POST", `/fixtures/${other}/match-fixing-claim`, cCookie, {
      reason,
    });
    expect(code(limited)).toBe("claim_limit");
  });
});

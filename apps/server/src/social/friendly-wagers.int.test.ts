import { FriendlySchema, type Friendly } from "@kagz/shared";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { clubs, fixtures, matches, news, settings } from "../db/schema";
import { runMatchday } from "../jobs/matchday";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { balanceOf, ensureStart } from "./betting";
import { settleFriendlyWagers } from "./friendly-wagers";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const START = 1000; // betting.startBalance varsayılanı

describe.runIf(HAS_TEST_DB)("bahisli dostluk maçı (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let C: TestClub;
  let cookieA: string;
  let cookieB: string;
  let cookieC: string;
  const owner: Record<string, string> = {};
  // Pazartesi öğlen (UTC): bütün maçlar aynı lig haftasında kalsın.
  const monday = new Date("2030-01-07T12:00:00Z").getTime();
  const clock = monday;

  const call = (method: "GET" | "POST", url: string, cookie: string, payload?: unknown) =>
    app.inject({
      method,
      url: `/api${url}`,
      headers: { cookie },
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });
  const errorOf = (res: { json: () => unknown }) =>
    (res.json() as { error: { code: string } }).error.code;
  const propose = (cookie: string, from: string, to: string, ms: number, wager?: number) =>
    call("POST", `/clubs/${from}/friendlies`, cookie, {
      opponentClubId: to,
      scheduledAt: new Date(clock + ms).toISOString(),
      ...(wager !== undefined ? { wager } : {}),
    });
  const act = (cookie: string, clubId: string, id: string, action: string) =>
    call("POST", `/clubs/${clubId}/friendlies/${id}/${action}`, cookie);
  const ok = (res: { statusCode: number; json: () => unknown; body: string }): Friendly => {
    expect(res.statusCode, res.body).toBe(200);
    return FriendlySchema.parse(res.json());
  };
  const balance = (club: TestClub) => balanceOf(db, owner[club.id]!);

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
    for (const c of await db.select({ id: clubs.id, owner: clubs.ownerUserId }).from(clubs)) {
      if (c.owner) {
        owner[c.id] = c.owner;
        await ensureStart(db, c.owner, START, new Date(clock));
      }
    }
    app = await buildApp({ db, config: testConfig, now: () => new Date(clock) });
    cookieA = await login(app, A.email);
    cookieB = await login(app, B.email);
    cookieC = await login(app, C.email);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("tutar sınırı ve jeton yetmezliği", async () => {
    expect(errorOf(await propose(cookieA, A.id, B.id, 3 * HOUR, 50))).toBe("invalid_wager");
    expect(errorOf(await propose(cookieA, A.id, B.id, 3 * HOUR, 5000))).toBe("invalid_wager");
    await db.insert(settings).values({ key: "friendly.wagerMax", value: 100_000 });
    expect(errorOf(await propose(cookieA, A.id, B.id, 3 * HOUR, START + 1))).toBe(
      "insufficient_balance",
    );
    await db.delete(settings).where(eq(settings.key, "friendly.wagerMax"));
    // Reddedilen teklif kayıt bırakmadı.
    expect(await balance(A)).toBe(START);
  });

  it("geri çekme ve ret jetonu hemen iade eder", async () => {
    const t = ok(await propose(cookieA, A.id, B.id, 3 * HOUR, 200));
    expect(t.wager).toEqual({ amount: 200, status: "held", winnerClubId: null });
    expect(await balance(A)).toBe(START - 200);
    const w = ok(await act(cookieA, A.id, t.id, "withdraw"));
    expect(w.wager?.status).toBe("refunded");
    expect(await balance(A)).toBe(START);

    const t2 = ok(await propose(cookieA, A.id, B.id, 3 * HOUR, 200));
    ok(await act(cookieB, B.id, t2.id, "reject"));
    expect(await balance(A)).toBe(START);
    expect(await balance(B)).toBe(START);
  });

  it("süresi dolan teklif maç günü işinde iade edilir", async () => {
    const t = ok(await propose(cookieC, C.id, B.id, 5 * HOUR, 300));
    expect(await balance(C)).toBe(START - 300);
    await settleFriendlyWagers(db, new Date(t.expiresAt));
    expect(await balance(C)).toBe(START);
  });

  it("kabul edilen maç oynanır, kazanan iki tarafın jetonunu alır; haftalık sınırlar", async () => {
    const kickoff = 6 * HOUR;
    const t = ok(await propose(cookieA, A.id, B.id, kickoff, 400));
    const accepted = ok(await act(cookieB, B.id, t.id, "accept"));
    expect(accepted.wager?.status).toBe("held");
    expect(await balance(A)).toBe(START - 400);
    expect(await balance(B)).toBe(START - 400);

    // Aynı iki menajer aynı hafta bir kez bahisli oynar (bahissiz serbest).
    expect(errorOf(await propose(cookieB, B.id, A.id, DAY, 100))).toBe("wager_pair_limit");
    ok(await propose(cookieB, B.id, A.id, DAY));
    // Haftada en çok 1 (ayar): A, C ile de bahisli oynayamaz.
    await db.insert(settings).values({ key: "friendly.wagersPerWeek", value: 1 });
    expect(errorOf(await propose(cookieC, C.id, A.id, 2 * DAY, 100))).toBe("wager_limit");
    await db.delete(settings).where(eq(settings.key, "friendly.wagersPerWeek"));

    // Maç oynanır; maç günü işi bahsi de sonuçlandırır (gerekirse ikinci çalıştırma).
    const summary = await runMatchday(db, { now: new Date(clock + kickoff + MIN) });
    expect(summary.failed).toEqual([]);
    const fixtureId = accepted.fixture!.id;
    await runMatchday(db, { now: new Date(clock + kickoff + 30 * MIN) });
    const [fx] = await db.select().from(fixtures).where(eq(fixtures.id, fixtureId));
    expect(fx!.status).toBe("played");
    await settleFriendlyWagers(db, new Date(clock + DAY));
    const [m] = await db.select().from(matches).where(eq(matches.fixtureId, fixtureId));
    const diff = m!.homeScore! - m!.awayScore!;
    const winner = diff > 0 ? A.id : diff < 0 ? B.id : null;
    const gainA = winner === A.id ? 400 : winner === null ? 0 : -400;
    expect(await balance(A)).toBe(START + gainA);
    expect(await balance(B)).toBe(START - gainA);
    // İkinci kez ödenmez.
    await settleFriendlyWagers(db, new Date(clock + DAY));
    expect(await balance(A)).toBe(START + gainA);

    const list = (await call("GET", `/clubs/${A.id}/friendlies`, cookieA)).json() as {
      friendlies: Friendly[];
    };
    expect(list.friendlies.find((f) => f.id === t.id)?.wager).toEqual({
      amount: 400,
      status: winner ? "won" : "refunded",
      winnerClubId: winner,
    });
    const items = await db
      .select({ title: news.title })
      .from(news)
      .where(and(eq(news.kind, "headline"), eq(news.fixtureId, fixtureId)));
    expect(items.map((n) => n.title)).toEqual([expect.stringContaining("Bahisli dostluk")]);
  });

  it("iptal edilen maçta herkes jetonunu geri alır", async () => {
    const t = ok(await propose(cookieC, C.id, B.id, 2 * DAY, 100));
    const accepted = ok(await act(cookieB, B.id, t.id, "accept"));
    const before = { b: await balance(B), c: await balance(C) };
    await db
      .update(fixtures)
      .set({ status: "cancelled" })
      .where(eq(fixtures.id, accepted.fixture!.id));
    await settleFriendlyWagers(db, new Date(clock + 3 * DAY));
    expect(await balance(B)).toBe(before.b + 100);
    expect(await balance(C)).toBe(before.c + 100);
  });
});

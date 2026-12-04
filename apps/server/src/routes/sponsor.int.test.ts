import {
  ClubSponsorsSchema,
  ClubSponsorStateSchema,
  ClubFinanceDetailSchema,
  SPONSOR_BRANDS,
  SPONSOR_OFFER_KINDS,
} from "@kagz/shared";
import { and, asc, eq, min } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { budgetTransactions, clubs, clubSponsors, fixtures, players, settings } from "../db/schema";
import { runMatchday } from "../jobs/matchday";
import { startSeason } from "../league/service";
import { SETTINGS } from "../settings/defaults";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { login, seedTestLeague, testConfig, type TestClub } from "../test/league";

const DAY = 86_400_000;
const inDays = (d: number) => new Date(Date.now() + d * DAY).toISOString().slice(0, 10);
const RULES = SETTINGS["economy.sponsor"].default;

describe.runIf(HAS_TEST_DB)("sponsor (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let C: TestClub;
  let cookieA: string;
  let cookieB: string;
  let cookieC: string;
  let deadline: Date;
  let clock = Date.now();

  const call = (method: "GET" | "POST", url: string, cookie: string, payload?: unknown) =>
    app.inject({
      method,
      url: `/api${url}`,
      headers: { cookie },
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });
  const sponsorTx = (clubId: string) =>
    db
      .select()
      .from(budgetTransactions)
      .where(and(eq(budgetTransactions.clubId, clubId), eq(budgetTransactions.kind, "sponsor")))
      .orderBy(asc(budgetTransactions.id));
  const budgetOf = async (clubId: string) =>
    (await db.select({ budget: clubs.budget }).from(clubs).where(eq(clubs.id, clubId)))[0]!.budget;

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
    await db.insert(settings).values([
      { key: "league.teams", value: 4 },
      { key: "cup.enabled", value: false },
      { key: "auction.enabled", value: false },
    ]);
    // İlk 11 gücü: A en güçlü, C ikinci, bot (insanların ortalaması − 5) üçüncü, B en zayıf.
    for (const [club, ability] of [
      [A, 80],
      [B, 40],
      [C, 66],
    ] as const) {
      await db.update(players).set({ currentAbility: ability }).where(eq(players.clubId, club.id));
    }
    app = await buildApp({ db, config: testConfig, now: () => new Date(clock) });
    cookieA = await login(app, A.email);
    cookieB = await login(app, B.email);
    cookieC = await login(app, C.email);
    await startSeason(db, { startsOn: inDays(10), actor: null });
    const [first] = await db.select({ at: min(fixtures.scheduledAt) }).from(fixtures);
    deadline = first!.at!;
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("sezon başında her kulübe (bota da) üç teklif: markalar farklı, hedef ilk 11 gücü sırasından", async () => {
    const rows = await db.select().from(clubSponsors).where(eq(clubSponsors.season, 1));
    expect(rows).toHaveLength(4);
    const [bot] = await db.select().from(clubs).where(eq(clubs.isBot, true));
    const rankOf = new Map(rows.map((r) => [r.clubId, r.strengthRank]));
    expect([A.id, C.id, bot!.id, B.id].map((id) => rankOf.get(id))).toEqual([1, 2, 3, 4]);
    for (const row of rows) {
      expect(row.offers.map((o) => o.kind)).toEqual([...SPONSOR_OFFER_KINDS]);
      expect(new Set(row.offers.map((o) => o.brand)).size).toBe(3);
      expect(row.offers.every((o) => (SPONSOR_BRANDS as readonly string[]).includes(o.brand))).toBe(
        true,
      );
      const topN = Math.max(1, row.strengthRank - RULES.targetMargin);
      expect(row.offers.map((o) => [o.upfront, o.bonus, o.target])).toEqual([
        [RULES.fixed.upfront, 0, null],
        [RULES.target.upfront, RULES.target.bonus, { topN }],
        [RULES.mixed.upfront, RULES.mixed.bonus, { topN }],
      ]);
      expect(row.chosenKind).toBeNull();
    }
  });

  it("teklifleri yalnızca sahibi görür; seçim süresi ilk lig maçına kadar", async () => {
    expect((await call("GET", `/clubs/${A.id}/sponsor`, cookieB)).statusCode).toBe(403);
    expect(
      (await call("POST", `/clubs/${A.id}/sponsor`, cookieB, { kind: "fixed" })).statusCode,
    ).toBe(403);
    const res = await call("GET", `/clubs/${A.id}/sponsor`, cookieA);
    expect(res.statusCode).toBe(200);
    const state = ClubSponsorStateSchema.parse(res.json());
    expect(state).toMatchObject({
      season: 1,
      chosen: null,
      deadline: deadline.toISOString(),
      strengthRank: 1,
      result: null,
    });
    expect(state.offers).toHaveLength(3);
    // Kimse seçmedi: herkese açık liste boş.
    expect(ClubSponsorsSchema.parse((await call("GET", "/sponsors", cookieB)).json())).toEqual([]);
  });

  it("seçilen teklifin peşini hemen öder; ikinci seçim 409", async () => {
    const before = await budgetOf(A.id);
    const res = await call("POST", `/clubs/${A.id}/sponsor`, cookieA, { kind: "target" });
    expect(res.statusCode).toBe(200);
    const state = ClubSponsorStateSchema.parse(res.json());
    expect(state.chosen).toMatchObject({
      kind: "target",
      upfront: RULES.target.upfront,
      target: { topN: 1 },
      auto: false,
    });
    expect(state.deadline).toBeNull();
    expect(await budgetOf(A.id)).toBe(before + RULES.target.upfront);
    const [paid] = await sponsorTx(A.id);
    expect(paid).toMatchObject({ amount: RULES.target.upfront, season: 1 });
    expect(paid!.description).toBe(`Sponsor: ${state.chosen!.brand} (peşin)`);

    const again = await call("POST", `/clubs/${A.id}/sponsor`, cookieA, { kind: "fixed" });
    expect(again.statusCode).toBe(409);
    expect(again.json().error.code).toBe("sponsor_already_chosen");
    expect(await sponsorTx(A.id)).toHaveLength(1);

    expect(
      (await call("POST", `/clubs/${B.id}/sponsor`, cookieB, { kind: "mixed" })).statusCode,
    ).toBe(200);
    const list = ClubSponsorsSchema.parse((await call("GET", "/sponsors", cookieC)).json());
    expect(list).toHaveLength(2);
    expect(list.find((s) => s.clubId === A.id)).toEqual({
      clubId: A.id,
      brand: state.chosen!.brand,
      kind: "target",
    });
  });

  it("süre dolunca seçim kapanır; seçmeyen kulübe ve bota sabit teklif kendiliğinden verilir", async () => {
    clock = deadline.getTime();
    const late = await call("POST", `/clubs/${C.id}/sponsor`, cookieC, { kind: "mixed" });
    expect(late.statusCode).toBe(409);
    expect(late.json().error.code).toBe("sponsor_closed");

    // Hiç maç oynatmadan yalnızca saati gelen işler (upToRound: 0).
    const summary = await runMatchday(db, { upToRound: 0, now: new Date(deadline.getTime() - 1) });
    expect(summary.sponsorsAssigned).toBe(0);
    const due = await runMatchday(db, { upToRound: 0, now: deadline });
    expect(due.sponsorsAssigned).toBe(2);
    expect((await runMatchday(db, { upToRound: 0, now: deadline })).sponsorsAssigned).toBe(0);

    const state = ClubSponsorStateSchema.parse(
      (await call("GET", `/clubs/${C.id}/sponsor`, cookieC)).json(),
    );
    expect(state.chosen).toMatchObject({ kind: "fixed", upfront: RULES.fixed.upfront, auto: true });
    expect(state.chosen!.chosenAt).toBe(deadline.toISOString());
    expect((await sponsorTx(C.id)).map((t) => t.amount)).toEqual([RULES.fixed.upfront]);
    const [bot] = await db.select().from(clubs).where(eq(clubs.isBot, true));
    expect((await sponsorTx(bot!.id)).map((t) => t.amount)).toEqual([RULES.fixed.upfront]);
    expect(ClubSponsorsSchema.parse((await call("GET", "/sponsors", cookieC)).json())).toHaveLength(
      4,
    );
    // Seçimi olan A'ya ikinci kez ödenmez.
    expect(await sponsorTx(A.id)).toHaveLength(1);
  });

  it("sezon sonunda hedef tuttuysa prim ödenir; sonuç her durumda kaydedilir", async () => {
    const summary = await runMatchday(db, {
      upToRound: 6,
      now: new Date(deadline.getTime() + DAY),
    });
    expect(summary.seasonEnded).toBe(1);

    for (const [club, cookie, kind] of [
      [A, cookieA, "target"],
      [B, cookieB, "mixed"],
    ] as const) {
      const state = ClubSponsorStateSchema.parse(
        (await call("GET", `/clubs/${club.id}/sponsor`, cookie)).json(),
      );
      const offer = state.offers.find((o) => o.kind === kind)!;
      expect(state.result).not.toBeNull();
      const { position, met, paid } = state.result!;
      expect(met).toBe(position <= offer.target!.topN);
      expect(paid).toBe(met ? offer.bonus : 0);
      const txs = await sponsorTx(club.id);
      expect(txs.map((t) => t.amount)).toEqual(
        met ? [offer.upfront, offer.bonus] : [offer.upfront],
      );
    }
    // B'nin hedefi ilk 3 (gücü 4.), A'nınki ilk 1.
    const [rowB] = await db
      .select()
      .from(clubSponsors)
      .where(and(eq(clubSponsors.season, 1), eq(clubSponsors.clubId, B.id)));
    expect(rowB!.offers.find((o) => o.kind === "mixed")!.target).toEqual({ topN: 3 });

    // Sabit teklifin sonucu yok; finans dökümünde sponsor geliri görünür.
    const stateC = ClubSponsorStateSchema.parse(
      (await call("GET", `/clubs/${C.id}/sponsor`, cookieC)).json(),
    );
    expect(stateC.result).toBeNull();
    const detail = ClubFinanceDetailSchema.parse(
      (await call("GET", `/clubs/${C.id}/finance`, cookieC)).json(),
    );
    expect(detail.income.find((i) => i.kind === "sponsor")).toEqual({
      kind: "sponsor",
      amount: RULES.fixed.upfront,
    });
  });
});

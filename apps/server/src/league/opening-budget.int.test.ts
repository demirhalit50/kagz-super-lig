import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../db/client";
import { budgetTransactions, clubs, settings } from "../db/schema";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { seedTestLeague, type TestClub } from "../test/league";
import { ensureOpeningBudgets } from "./finance";

const AT = new Date("2027-07-01T10:00:00Z");

describe.runIf(HAS_TEST_DB)("açılış bakiyesi (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let A: TestClub;
  let B: TestClub;
  let C: TestClub;
  let count = 0;

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
    // C bot: ortalamaya katılmaz.
    await db.update(clubs).set({ ownerUserId: null, isBot: true }).where(eq(clubs.id, C.id));
  });

  afterAll(async () => {
    await close?.();
  });

  /** Lige sonradan katılan bot kulüp (açılış bakiyesi yok). */
  const addClub = async () => {
    count++;
    const [row] = await db
      .insert(clubs)
      .values({
        name: `Yeni Kulüp ${count}`,
        shortName: `YK${count}`,
        primaryColor: "#000000",
        secondaryColor: "#FFFFFF",
        stadiumName: `Yeni Arena ${count}`,
      })
      .returning({ id: clubs.id });
    return row!.id;
  };
  const opening = async (clubId: string) =>
    (
      await db
        .select()
        .from(budgetTransactions)
        .where(and(eq(budgetTransactions.clubId, clubId), eq(budgetTransactions.kind, "opening")))
    ).map((t) => ({ amount: t.amount, description: t.description, season: t.season }));
  const setBudget = (clubId: string, budget: number) =>
    db.update(clubs).set({ budget }).where(eq(clubs.id, clubId));

  it("ilk sezonda herkes açılış bakiyesini alır, bir kez", async () => {
    expect(await ensureOpeningBudgets(db, 1, AT)).toBe(3);
    for (const club of [A, B, C]) {
      expect(await opening(club.id)).toEqual([
        { amount: 14_000_000, description: "Açılış bakiyesi", season: 1 },
      ]);
    }
    expect(await ensureOpeningBudgets(db, 1, AT)).toBe(0);
  });

  it("sonradan katılan, menajerli kulüplerin ortalama bütçesini alır (bot kulüp sayılmaz)", async () => {
    await setBudget(A.id, 40_000_000);
    await setBudget(B.id, 20_000_000);
    await setBudget(C.id, 200_000_000);
    const late = await addClub();
    expect(await ensureOpeningBudgets(db, 2, AT)).toBe(1);
    expect(await opening(late)).toEqual([
      { amount: 30_000_000, description: "Açılış bakiyesi (lig ortalaması)", season: 2 },
    ]);
    expect((await db.select().from(clubs).where(eq(clubs.id, late)))[0]!.budget).toBe(30_000_000);
  });

  it("çarpan ayardan okunur; sonuç açılış bakiyesinin altına düşmez", async () => {
    await db.insert(settings).values({ key: "economy.lateOpeningBudgetFactor", value: 0.5 });
    const half = await addClub();
    await ensureOpeningBudgets(db, 3, AT);
    expect((await opening(half))[0]!.amount).toBe(15_000_000);

    await db
      .update(settings)
      .set({ value: 0.2 })
      .where(eq(settings.key, "economy.lateOpeningBudgetFactor"));
    const floor = await addClub();
    await ensureOpeningBudgets(db, 3, AT);
    expect(await opening(floor)).toEqual([
      { amount: 14_000_000, description: "Açılış bakiyesi", season: 3 },
    ]);
  });

  it("menajerli kulüp kalmadıysa bütün kulüplerin ortalaması", async () => {
    await db
      .update(settings)
      .set({ value: 1 })
      .where(eq(settings.key, "economy.lateOpeningBudgetFactor"));
    await db.update(clubs).set({ ownerUserId: null, isBot: true });
    const all = await db.select({ budget: clubs.budget }).from(clubs);
    const average = Math.round(all.reduce((s, c) => s + c.budget, 0) / all.length);
    const late = await addClub();
    await ensureOpeningBudgets(db, 4, AT);
    expect((await opening(late))[0]!.amount).toBe(average);
  });
});

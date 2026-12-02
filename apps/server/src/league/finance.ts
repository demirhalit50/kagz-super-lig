import type { FinanceKind } from "@kagz/shared";
import { eq, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { budgetTransactions, clubs } from "../db/schema";
import { getSetting } from "../settings/service";

/**
 * Bütçe hareketi yazar ve kulübün bütçesini aynı anda günceller: bütçe her zaman hareketlerin
 * toplamıdır. `amount` işaretlidir (gelir +, gider −). Çağıran transaction içinde olmalıdır.
 */
export async function addTransaction(
  tx: Db,
  entry: {
    clubId: string;
    amount: number;
    kind: FinanceKind;
    description: string;
    reference?: string | null;
    at?: Date;
  },
): Promise<void> {
  await tx.insert(budgetTransactions).values({
    clubId: entry.clubId,
    amount: entry.amount,
    kind: entry.kind,
    description: entry.description,
    reference: entry.reference ?? null,
    ...(entry.at ? { createdAt: entry.at } : {}),
  });
  await tx
    .update(clubs)
    .set({ budget: sql`${clubs.budget} + ${entry.amount}` })
    .where(eq(clubs.id, entry.clubId));
}

/**
 * Açılış bakiyesi (GAME_DESIGN › Ekonomi sayıları: 14 M €): henüz almamış her kulübe bir kez
 * yazılır. Sezon başlatılırken çağrılır; lige sonradan katılan kulüp ilk sezonunda alır.
 */
export async function ensureOpeningBudgets(tx: Db, at: Date): Promise<number> {
  const amount = await getSetting(tx, "economy.openingBudget");
  const rows = await tx
    .select({ id: clubs.id })
    .from(clubs)
    .where(
      sql`not exists (select 1 from ${budgetTransactions} where ${budgetTransactions.clubId} = ${clubs.id} and ${budgetTransactions.kind} = 'opening')`,
    );
  for (const club of rows) {
    await addTransaction(tx, {
      clubId: club.id,
      amount,
      kind: "opening",
      description: "Açılış bakiyesi",
      at,
    });
  }
  return rows.length;
}

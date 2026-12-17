import type { Db } from "../db/client";
import type { players } from "../db/schema";
import { entryCondition, recoveryRules } from "../domain/condition";
import { clubRecoveryFactor } from "./coach-effects";

type ConditionRow = Pick<
  typeof players.$inferSelect,
  "id" | "condition" | "conditionAt" | "age" | "attributes"
>;

/**
 * Kulüp oyuncularının `at` anındaki maça giriş kondisyonu (oyuncu id → 0–100; GAME_DESIGN › Maça
 * giriş kondisyonu), antrenörün kondisyoner etkisiyle. Maç günü işi aynı hesabı girdiye yazar;
 * maçtan önce taktiği olmayan kulübün otomatik dizilimi (muhtemel 11, taktik ekranı) bununla kurulur.
 */
export async function entryConditionsAt(
  db: Db,
  clubId: string,
  rows: readonly ConditionRow[],
  at: Date,
): Promise<Map<string, number>> {
  const rules = await recoveryRules(db);
  const coach = await clubRecoveryFactor(db, clubId);
  return new Map(
    rows.map((row) => [
      row.id,
      entryCondition(
        {
          condition: row.condition,
          conditionAt: row.conditionAt,
          age: row.age,
          stamina: row.attributes.physical.stamina,
        },
        at,
        rules,
        coach,
      ),
    ]),
  );
}

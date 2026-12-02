import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { players, tactics } from "../db/schema";
import { rowToInternal } from "../domain/players";
import { repairTactic } from "../domain/tactics";

/**
 * Kulüpten ayrılan oyuncuyu kulübün kayıtlı taktiğinden çıkarır: yuvası en uygun oyuncuyla dolar,
 * gerisi (formasyon, roller, talimatlar) korunur. 11 kişi kalmadıysa kayıt silinir (maçta otomatik
 * dizilim kurulur).
 */
export async function dropFromTactic(tx: Db, clubId: string, playerId: string) {
  const [row] = await tx.select().from(tactics).where(eq(tactics.clubId, clubId));
  if (!row) return;
  const inTactic =
    row.tactic.lineup.some((s) => s.playerId === playerId) || row.tactic.bench.includes(playerId);
  if (!inTactic) return;
  const squad = await tx
    .select()
    .from(players)
    .where(and(eq(players.clubId, clubId), eq(players.squad, "first")));
  if (squad.length < 11) {
    await tx.delete(tactics).where(eq(tactics.clubId, clubId));
    return;
  }
  await tx
    .update(tactics)
    .set({ tactic: repairTactic(row.tactic, squad.map(rowToInternal)) })
    .where(eq(tactics.clubId, clubId));
}

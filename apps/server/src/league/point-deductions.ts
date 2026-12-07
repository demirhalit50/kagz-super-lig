import { and, eq, lte, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { pointDeductions } from "../db/schema";

/**
 * Sezonun puan cezaları (kulüp → silinen puan; GAME_DESIGN › Kredi). `maxRound` verilirse yalnızca
 * o haftaya kadar düşenler (geçmiş tablolar).
 */
export async function seasonDeductions(
  db: Db,
  season: number,
  maxRound?: number,
): Promise<Map<string, number>> {
  const rows = await db
    .select({ clubId: pointDeductions.clubId, points: sql<number>`sum(${pointDeductions.points})` })
    .from(pointDeductions)
    .where(
      and(
        eq(pointDeductions.season, season),
        maxRound !== undefined && Number.isSafeInteger(maxRound) && maxRound < 1_000_000
          ? lte(pointDeductions.round, maxRound)
          : undefined,
      ),
    )
    .groupBy(pointDeductions.clubId);
  return new Map(rows.map((r) => [r.clubId, Number(r.points)]));
}

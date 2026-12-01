import { contract, type AbilityHistoryPoint } from "@kagz/shared";
import { desc, eq, max } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import type { Db } from "../db/client";
import { fixtures, playerHistory, players } from "../db/schema";
import { rowToInternal, toPublicPlayer } from "../domain/players";
import { notFound } from "../http/errors";
import { registerRoute } from "../http/route";
import { getSetting } from "../settings/service";

/** İçinde bulunulan sezon: fikstürdeki en büyük sezon (fikstür yoksa 1). */
export async function currentSeason(db: Db): Promise<number> {
  const [row] = await db.select({ season: max(fixtures.season) }).from(fixtures);
  return row?.season ?? 1;
}

/**
 * Sezon sezon MY geçmişi (eskiden yeniye): geçmiş sezonların her biri için o sezonun son haftalık
 * kaydı, içinde bulunulan sezon için güncel MY. Yaş, sezon farkı kadar geriye sayılır.
 */
export function abilityHistory(
  rows: readonly { season: number; week: number; currentAbility: number }[],
  current: { season: number; age: number; currentAbility: number },
): AbilityHistoryPoint[] {
  const lastOfSeason = new Map<number, { week: number; currentAbility: number }>();
  for (const r of rows) {
    if (r.season >= current.season) continue;
    const seen = lastOfSeason.get(r.season);
    if (!seen || r.week > seen.week) lastOfSeason.set(r.season, r);
  }
  const past = [...lastOfSeason.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([season, r]) => ({
      season,
      age: current.age - (current.season - season),
      currentAbility: r.currentAbility,
    }))
    // Şema alt sınırı (14 yaş); daha gencin kaydı olamaz, yine de yanıt bozulmasın.
    .filter((p) => p.age >= 14);
  return [...past, current];
}

export function playerRoutes(app: FastifyInstance, { db }: AppDeps) {
  /** Oyuncu profili: lig üyelerine açık; gizli değerler yanıta girmez (PlayerPublic). */
  registerRoute(app, contract.getPlayer, async ({ params }) => {
    const [row] = await db.select().from(players).where(eq(players.id, params.playerId));
    if (!row) throw notFound("Oyuncu");
    const width = await getSetting(db, "potential.placeholderRangeWidth");
    const season = await currentSeason(db);
    const history = await db
      .select({
        season: playerHistory.season,
        week: playerHistory.week,
        currentAbility: playerHistory.currentAbility,
      })
      .from(playerHistory)
      .where(eq(playerHistory.playerId, row.id))
      .orderBy(desc(playerHistory.season), desc(playerHistory.week));
    return {
      player: toPublicPlayer(rowToInternal(row), width),
      history: abilityHistory(history, {
        season,
        age: row.age,
        currentAbility: row.currentAbility,
      }),
    };
  });
}

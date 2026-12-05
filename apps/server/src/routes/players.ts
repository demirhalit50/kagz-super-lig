import {
  ATTRIBUTE_CHANGE_WEEKS,
  attributeDiff,
  contract,
  type AbilityHistoryPoint,
  type AttributeChanges,
  type Attributes,
} from "@kagz/shared";
import { desc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { playerHistory, players } from "../db/schema";
import { rowToPublic } from "../domain/players";
import { notFound } from "../http/errors";
import { registerRoute } from "../http/route";
import { seasonRatings, withSeasonRating } from "../league/ratings";
import { viewerPotentialView } from "../league/scouting";
import { currentSeason } from "../league/service";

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

/**
 * Gelişim okları: güncel özellikler ile `weeks` hafta önceki haftalık gelişim kaydının farkı.
 * `recent` yeniden eskiye (kayıt sırasıyla); ilk kayıt son işlenen haftanın sonucudur. İki kayıttan azsa karşılaştırılacak
 * bir önceki hafta yoktur (null).
 */
export function attributeChanges(
  current: Attributes,
  recent: readonly { attributes: Attributes }[],
  weeks = ATTRIBUTE_CHANGE_WEEKS,
): AttributeChanges | null {
  if (recent.length < 2) return null;
  const span = Math.min(weeks, recent.length - 1);
  return { weeks: span, changes: attributeDiff(current, recent[span]!.attributes) };
}

export function playerRoutes(app: FastifyInstance, { db }: AppDeps) {
  /** Oyuncu profili: lig üyelerine açık; gizli değerler yanıta girmez (PlayerPublic). */
  registerRoute(app, contract.getPlayer, async ({ params, user }) => {
    const [row] = await db.select().from(players).where(eq(players.id, params.playerId));
    if (!row) throw notFound("Oyuncu");
    const view = await viewerPotentialView(db, user?.clubId);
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
    const recent = await db
      .select({ attributes: playerHistory.attributes })
      .from(playerHistory)
      .where(eq(playerHistory.playerId, row.id))
      // Kayıt sırası: ertelenen hafta sonradan işlenince de gerçek sıra korunur.
      .orderBy(desc(playerHistory.id))
      .limit(ATTRIBUTE_CHANGE_WEEKS + 1);
    const changes = attributeChanges(row.attributes, recent);
    const ratings = await seasonRatings(db, season, [row.id]);
    return {
      player: withSeasonRating(rowToPublic(row, view), ratings),
      history: abilityHistory(history, {
        season,
        age: row.age,
        currentAbility: row.currentAbility,
      }),
      ...(changes ? { attributeChanges: changes } : {}),
    };
  });
}

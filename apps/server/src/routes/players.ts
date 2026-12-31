import { leaguePortraits } from "../domain/portraits";
import {
  ATTRIBUTE_CHANGE_WEEKS,
  attributeDiff,
  contract,
  visibleAttributes,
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
import { playingTimeRequestsOf, withPlayingTime } from "../league/playing-time";
import { seasonRatings, withSeasonRating } from "../league/ratings";
import { pricingRules } from "../league/auction";
import { withMarketValue } from "../league/squad-values";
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

/** Gelişim okları için okunan son kayıt sayısı (günlük gelişimde haftada 2–3 kayıt). */
const RECENT_HISTORY_ROWS = 60;

/**
 * Yeniden eskiye sıralı kayıtlardan her lig haftasının son kaydı (en çok `ATTRIBUTE_CHANGE_WEEKS`
 * + 1): günlük gelişimde de oklar "son 4 haftanın" değişimini gösterir.
 */
export function lastPerWeek<T extends { season: number; week: number }>(rows: readonly T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const r of rows) {
    const key = `${r.season}:${r.week}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
    if (out.length > ATTRIBUTE_CHANGE_WEEKS) break;
  }
  return out;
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
      // Günlük gelişimde bir haftada birden çok kayıt var: haftanın son kaydı (en büyük id) önde.
      .orderBy(desc(playerHistory.season), desc(playerHistory.week), desc(playerHistory.id));
    const recentRows = await db
      .select({
        season: playerHistory.season,
        week: playerHistory.week,
        attributes: playerHistory.attributes,
      })
      .from(playerHistory)
      .where(eq(playerHistory.playerId, row.id))
      // Kayıt sırası: ertelenen hafta sonradan işlenince de gerçek sıra korunur.
      .orderBy(desc(playerHistory.id))
      .limit(RECENT_HISTORY_ROWS);
    // Kayıtlar görünen değerleri (ara puanlı) tutar; güncel değer de öyle karşılaştırılır.
    const changes = attributeChanges(
      visibleAttributes(row.attributes, row.attributeProgress),
      lastPerWeek(recentRows),
    );
    const ratings = await seasonRatings(db, season, [row.id]);
    const photos = await leaguePortraits(db);
    const details = withPlayingTime(
      withMarketValue(withSeasonRating(rowToPublic(row, view), ratings), await pricingRules(db)),
      await playingTimeRequestsOf(db, [row.id], new Date()),
    );
    return {
      player: { ...details, portraitSlot: photos.get(row.id) ?? null },
      history: abilityHistory(history, {
        season,
        age: row.age,
        currentAbility: row.currentAbility,
      }),
      ...(changes ? { attributeChanges: changes } : {}),
    };
  });
}

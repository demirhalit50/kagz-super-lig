import type { PlayerMorale } from "@kagz/shared";
import { and, eq, isNull } from "drizzle-orm";
import type { Db } from "../db/client";
import { clubs, fixtures, matches, playingTimeRequests, players } from "../db/schema";
import {
  moraleEffectOf,
  moraleLevelOf,
  nextMorale,
  type MoraleMatch,
  type MoraleRules,
} from "../domain/morale";
import { getSetting } from "../settings/service";
import { isExhibition } from "./competition";

/**
 * Oyuncu morali (GAME_DESIGN › Oyuncu morali; kurallar `domain/morale.ts`). Resmî maç
 * kesinleşince (`jobs/matchday.ts` › `finalizeFixture`, sonuç herkese açılırken) iki kulübün A
 * takım oyuncularının morali güncellenir; seviyesi sonraki maçın kilidinde motora girer.
 *
 * GAME_DESIGN'da ayrıntısı olmayan seçimler (ROADMAP Notlar):
 * - Sonuç, normal süre ve uzatmanın skorudur; eşitlik penaltılarla bozulduysa penaltıları kazanan
 *   galibiyet, kaybeden mağlubiyet sayar.
 * - Kulübün A takımındaki herkes etkilenir (sakat, cezalı ve kadro dışı dahil: takımın sonucu);
 *   maça PAF'tan tamamlanan genç etkilenmez. Maç puanı yalnızca oynayan oyuncuda sayılır.
 * - Süre isteme, o maçtan sonra etiketi süren oyuncuya yazılır (etiket önce güncellenir).
 * - Sözleşme: yalnızca menajerli kulüpte (bot kulüp sezon sonunda kendiliğinden yeniler).
 * - Önceki maçı yayında sürerken kilitlenen maçta o maçın moral değişimi henüz yoktur (maçlar
 *   günler arayla oynandığı için olağan takvimde olmaz).
 * - Transferde moral olduğu gibi kalır; sezon sonunda herkesin morali normale döner.
 */

export async function moraleRules(db: Db): Promise<MoraleRules> {
  return {
    levels: await getSetting(db, "morale.levels"),
    changes: await getSetting(db, "morale.changes"),
    personality: await getSetting(db, "morale.personality"),
    effect: await getSetting(db, "morale.effect"),
  };
}

type FixtureRef = Pick<
  typeof fixtures.$inferSelect,
  "id" | "season" | "competition" | "homeClubId" | "awayClubId" | "derby"
>;

/** Bir kulübün maç sonucu (penaltılar eşitliği bozar). */
function resultOf(
  side: "home" | "away",
  m: {
    homeScore: number;
    awayScore: number;
    penaltiesHome: number | null;
    penaltiesAway: number | null;
  },
): MoraleMatch["result"] {
  let home = m.homeScore - m.awayScore;
  if (home === 0 && m.penaltiesHome !== null && m.penaltiesAway !== null) {
    home = m.penaltiesHome - m.penaltiesAway;
  }
  const own = side === "home" ? home : -home;
  return own > 0 ? "win" : own < 0 ? "loss" : "draw";
}

/**
 * Resmî maç kesinleşince iki kulübün A takımının moralini günceller (bkz. dosya başı). Maçla aynı
 * transaction'da, "süre istiyor" etiketleri güncellendikten sonra çağrılır. Dostluk ve Salı
 * Turnuvası maçı moral değiştirmez.
 */
export async function updateMorale(tx: Db, fixture: FixtureRef): Promise<void> {
  if (isExhibition(fixture.competition)) return;
  const [match] = await tx
    .select({
      homeScore: matches.homeScore,
      awayScore: matches.awayScore,
      penaltiesHome: matches.penaltiesHome,
      penaltiesAway: matches.penaltiesAway,
      lineups: matches.lineups,
      ratings: matches.ratings,
    })
    .from(matches)
    .where(eq(matches.fixtureId, fixture.id));
  if (!match) return;
  const rules = await moraleRules(tx);
  for (const side of ["home", "away"] as const) {
    const clubId = side === "home" ? fixture.homeClubId : fixture.awayClubId;
    const [club] = await tx
      .select({ isBot: clubs.isBot, ownerUserId: clubs.ownerUserId })
      .from(clubs)
      .where(eq(clubs.id, clubId));
    const managed = club !== undefined && !club.isBot && club.ownerUserId !== null;
    const squad = await tx
      .select({
        id: players.id,
        morale: players.morale,
        personality: players.personality,
        contractUntilSeason: players.contractUntilSeason,
      })
      .from(players)
      .where(
        and(eq(players.clubId, clubId), eq(players.squad, "first"), isNull(players.retiredSeason)),
      );
    if (squad.length === 0) continue;
    const wants = new Set(
      (
        await tx
          .select({ playerId: playingTimeRequests.playerId })
          .from(playingTimeRequests)
          .where(eq(playingTimeRequests.clubId, clubId))
      ).map((r) => r.playerId),
    );
    const starters = new Set(match.lineups[side].map((p) => p.playerId));
    const ratings = new Map((match.ratings?.[side] ?? []).map((r) => [r.playerId, r.rating]));
    const result = resultOf(side, match);
    for (const p of squad) {
      const next = nextMorale(
        p.morale,
        p.personality,
        {
          result,
          derby: fixture.derby,
          started: starters.has(p.id),
          rating: ratings.get(p.id) ?? null,
          wantsPlayingTime: wants.has(p.id),
          contractEnding:
            managed && p.contractUntilSeason !== null && p.contractUntilSeason <= fixture.season,
        },
        rules,
      );
      await tx
        .update(players)
        .set({ morale: next.points, moraleReasons: next.reasons })
        .where(eq(players.id, p.id));
    }
  }
}

/** Sezon sonu: herkesin morali normale döner (yeni sezon, yeni başlangıç). */
export async function resetMorale(tx: Db): Promise<void> {
  await tx.update(players).set({ morale: 0, moraleReasons: null });
}

/**
 * Kadro ekranındaki moral (yalnızca sahibine): `level` verilirse (maç kilitlendiyse dondurulan
 * seviye) o, yoksa güncel puanın seviyesi.
 */
export function playerMorale(
  row: { morale: number; moraleReasons: PlayerMorale["reasons"] | null },
  rules: Pick<MoraleRules, "levels" | "effect">,
  frozen?: { level: number; effect: number },
): PlayerMorale {
  const level = (frozen?.level ?? moraleLevelOf(row.morale, rules.levels)) as PlayerMorale["level"];
  return {
    level,
    effect: moraleEffectOf(level, frozen?.effect ?? rules.effect),
    reasons: row.moraleReasons ?? [],
  };
}

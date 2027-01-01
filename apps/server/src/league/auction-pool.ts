import { generateAuctionPool, type Rng } from "@kagz/engine";
import type { Position } from "@kagz/shared";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { players } from "../db/schema";
import { initialAttributeProgress } from "../domain/players";
import { getSetting } from "../settings/service";

/** Ligin A takım ortalama MY'si (havuzun gücü buna göre); kulüplerde oyuncu yoksa null. */
export async function leagueAbility(tx: Db): Promise<number | null> {
  const [league] = await tx
    .select({ ability: sql<number | null>`avg(${players.currentAbility})::float` })
    .from(players)
    .where(and(isNotNull(players.clubId), eq(players.squad, "first")));
  return league?.ability ?? null;
}

export interface PoolPlayer {
  id: string;
  age: number;
  ability: number;
  position: Position;
}

/**
 * Ligin havuza çıkardığı oyuncuları üretip yazar (GAME_DESIGN › Transfer: açık artırma › Havuzun
 * içeriği): her oyuncu için verilen mevkiden bir tane; olgunların gücü lig ortalaması çevresinde, en
 * çok `auction.pool` › `abilitySpread` uzak, gençler yaşa göre altında
 * (`auction.poolYoungGap`), yaşlar dengeli, birkaç yüksek potansiyelli genç (`auction.pool`) ve
 * dönem başına 1–2 istisna yıldız (`auction.poolWonderkids`). Dönem başına bir kez çağrılır. Tohum
 * saklanmaz: gizli değerler yeniden üretilemez.
 */
export async function insertPoolPlayers(
  tx: Db,
  rng: Rng,
  positions: readonly Position[],
  ability: number,
): Promise<PoolPlayer[]> {
  if (positions.length === 0) return [];
  const mix = await getSetting(tx, "auction.pool");
  const young = await getSetting(tx, "auction.poolYoungGap");
  const wk = await getSetting(tx, "auction.poolWonderkids");
  const existingNames = await tx
    .select({ firstName: players.firstName, lastName: players.lastName })
    .from(players)
    .where(isNull(players.retiredSeason));
  const pool = generateAuctionPool(rng, {
    existingNames,
    size: positions.length,
    positions,
    leagueAbility: ability,
    abilitySd: mix.abilitySd,
    abilitySpread: mix.abilitySpread,
    starShare: mix.starShare,
    starPotential: [mix.starPotentialMin, mix.starPotentialMax],
    young: [young.at17, young.at21],
    wonderkids: {
      count: [wk.countMin, wk.countMax],
      age: [wk.ageMin, wk.ageMax],
      abilityAbove: [wk.abilityAboveMin, wk.abilityAboveMax],
      potential: [wk.potentialMin, wk.potentialMax],
    },
  });
  return tx
    .insert(players)
    .values(
      pool.map((p) => ({
        clubId: null,
        firstName: p.firstName,
        lastName: p.lastName,
        age: p.age,
        position: p.position,
        shirtNumber: null,
        attributes: p.attributes,
        attributeProgress: initialAttributeProgress(p),
        currentAbility: p.currentAbility,
        personality: p.personality,
        potential: p.potential,
        growthRate: p.growthRate,
        agingProfile: p.agingProfile,
      })),
    )
    .returning({
      id: players.id,
      age: players.age,
      ability: players.currentAbility,
      position: players.position,
    });
}

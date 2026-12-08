import type { EnginePlayer, GeneratedPlayer } from "@kagz/engine";
import {
  PlayerPublicSchema,
  type PlayerInternal,
  type PlayerPublic,
  type PotentialRange,
} from "@kagz/shared";
import type { players } from "../db/schema";
import { potentialRange, type PotentialView } from "./potential";

type PlayerRow = typeof players.$inferSelect;

/** Veritabanı satırı → sunucu içi oyuncu (gizli değerler dahil). */
export function rowToInternal(row: PlayerRow): PlayerInternal {
  return {
    id: row.id,
    clubId: row.clubId,
    ...(row.loanFromClubId !== null && row.loanUntilSeason !== null
      ? { loan: { fromClubId: row.loanFromClubId, untilSeason: row.loanUntilSeason } }
      : {}),
    firstName: row.firstName,
    lastName: row.lastName,
    age: row.age,
    position: row.position,
    shirtNumber: row.shirtNumber,
    attributes: row.attributes,
    currentAbility: row.currentAbility,
    personality: row.personality,
    injuredMatches: row.injuredMatches,
    injuredUntil: row.injuredUntil?.toISOString() ?? null,
    suspendedMatches: row.suspendedMatches,
    yellowCards: row.yellowCards,
    ...(row.retiresAfterSeason !== null ? { retiresAfterSeason: row.retiresAfterSeason } : {}),
    ...(row.retiredSeason !== null ? { retiredSeason: row.retiredSeason } : {}),
    potential: row.potential,
    growthRate: row.growthRate,
    agingProfile: row.agingProfile,
  };
}

/**
 * Sunucu içi oyuncu → istemciye gidebilecek oyuncu. Gizli değerler (PO, GK, yaşlanma profili)
 * burada düşer; PO yalnızca aralık olarak döner. Alanlar tek tek kopyalanır (spread YOK),
 * böylece PlayerInternal'a eklenen yeni bir gizli alan yanlışlıkla sızmaz.
 */
export function toPublicPlayer(p: PlayerInternal, range: PotentialRange): PlayerPublic {
  return PlayerPublicSchema.parse({
    id: p.id,
    clubId: p.clubId,
    // Kiralık oynadığı ve sahibi herkese açıktır (GAME_DESIGN › Kiralık oyuncu).
    ...(p.loan !== undefined
      ? { loan: { fromClubId: p.loan.fromClubId, untilSeason: p.loan.untilSeason } }
      : {}),
    firstName: p.firstName,
    lastName: p.lastName,
    age: p.age,
    position: p.position,
    shirtNumber: p.shirtNumber,
    attributes: p.attributes,
    currentAbility: p.currentAbility,
    personality: p.personality,
    // Sakatlık ve ceza herkese açıktır (GAME_DESIGN › Sakatlık ve kart cezaları).
    ...(p.injuredMatches !== undefined ? { injuredMatches: p.injuredMatches } : {}),
    ...(p.injuredUntil !== undefined ? { injuredUntil: p.injuredUntil } : {}),
    ...(p.suspendedMatches !== undefined ? { suspendedMatches: p.suspendedMatches } : {}),
    ...(p.yellowCards !== undefined ? { yellowCards: p.yellowCards } : {}),
    // Emeklilik duyurusu ve emeklilik herkese açıktır.
    ...(p.retiresAfterSeason !== undefined ? { retiresAfterSeason: p.retiresAfterSeason } : {}),
    ...(p.retiredSeason !== undefined ? { retiredSeason: p.retiredSeason } : {}),
    potentialRange: range,
  });
}

/**
 * Veritabanı satırı → istemciye gidebilecek oyuncu. Potansiyel aralığı bakanın hocasına göre
 * (`view`) ve oyuncunun gizli tohumuyla hesaplanır (domain/potential.ts).
 */
export function rowToPublic(row: PlayerRow, view: PotentialView): PlayerPublic {
  return toPublicPlayer(
    rowToInternal(row),
    potentialRange(
      {
        potential: row.potential,
        currentAbility: row.currentAbility,
        seed: row.rangeSeed,
        epoch: row.bigMomentsUsed,
      },
      view,
    ),
  );
}

/**
 * Motor girdisi: yalnızca görünen değerler. Kişilik oyuncu profilinde herkese açıktır; maça küçük
 * etkileri vardır (GAME_DESIGN › Kişilik maçta).
 */
export function toEnginePlayer(p: PlayerInternal): EnginePlayer {
  return {
    id: p.id,
    name: `${p.firstName} ${p.lastName}`,
    shirtNumber: p.shirtNumber,
    position: p.position,
    age: p.age,
    attributes: p.attributes,
    personality: p.personality,
  };
}

/** Üretilmiş kadro → `players` tablosu satırları (A takım; forma numarası kadro sırasıyla). */
export function squadRows(
  clubId: string,
  squad: readonly GeneratedPlayer[],
): (typeof players.$inferInsert)[] {
  return squad.map((p, i) => ({
    clubId,
    firstName: p.firstName,
    lastName: p.lastName,
    age: p.age,
    position: p.position,
    shirtNumber: i + 1,
    attributes: p.attributes,
    currentAbility: p.currentAbility,
    personality: p.personality,
    potential: p.potential,
    growthRate: p.growthRate,
    agingProfile: p.agingProfile,
  }));
}

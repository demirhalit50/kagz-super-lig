import { startingElevenStrength } from "@kagz/engine";
import {
  PLAYER_VALUES_PAGE_DEFAULT,
  rankPlayerValues,
  rankSquadValues,
  roundToTenth,
  type ClubSquadValue,
  type PlayerPublic,
  type PlayerValuesPage,
  type PlayerValuesQuery,
  type SquadValues,
} from "@kagz/shared";
import type { Db } from "../db/client";
import { activeClub, inActiveClub } from "../db/active-clubs";
import { clubs, players } from "../db/schema";
import { basePrice, type PricingRules } from "../domain/pricing";
import { pricingRules } from "./auction";

/**
 * Oyuncu ve kadro değerleri (kullanıcı isteği, 2026-12-08; GAME_DESIGN › Oyuncu ve kadro
 * değerleri). Oyuncu değeri güncel taban fiyatıdır (MY ve yaştan, açık artırmadaki formül);
 * kadro değeri kulübün oyuncularının değerleri toplamı. Yalnızca açık değerler kullanılır.
 */

/** Oyuncuya değerini ekler; emekli oyuncunun değeri yoktur (olduğu gibi döner). */
export function withMarketValue(player: PlayerPublic, rules: PricingRules): PlayerPublic {
  if (player.retiredSeason !== undefined) return player;
  return { ...player, marketValue: basePrice(player.currentAbility, player.age, rules) };
}

/**
 * Ligdeki bütün kulüplerin (çöpteki hariç) kadro değeri, ilk 11 MY'si (motorun denge ölçüsü:
 * otomatik dizilim, mevki dışı uygunluk cezası düşülerek), A takım yaş ortalaması ve en değerli
 * oyuncusu; kadro değerine göre sıralı.
 */
export async function squadValues(db: Db): Promise<SquadValues> {
  const rules = await pricingRules(db);
  const clubRows = await db.select({ id: clubs.id }).from(clubs).where(activeClub());
  const rows = await db
    .select({
      id: players.id,
      clubId: players.clubId,
      squad: players.squad,
      firstName: players.firstName,
      lastName: players.lastName,
      position: players.position,
      age: players.age,
      currentAbility: players.currentAbility,
    })
    .from(players)
    .where(inActiveClub(db));
  const byClub = new Map<string, typeof rows>();
  for (const r of rows) {
    const list = byClub.get(r.clubId!) ?? [];
    list.push(r);
    byClub.set(r.clubId!, list);
  }

  const list = clubRows.map(({ id }): ClubSquadValue => {
    const squad = (byClub.get(id) ?? []).map((p) => ({
      ...p,
      value: basePrice(p.currentAbility, p.age, rules),
    }));
    const first = squad.filter((p) => p.squad === "first");
    const sum = (ps: typeof squad) => ps.reduce((s, p) => s + p.value, 0);
    const firstValue = sum(first);
    const pafValue = sum(squad) - firstValue;
    // En değerli: eşitlikte MY'si yüksek, sonra kimlik (kararlı).
    const top = [...squad].sort(
      (a, b) =>
        b.value - a.value || b.currentAbility - a.currentAbility || a.id.localeCompare(b.id),
    )[0];
    return {
      clubId: id,
      totalValue: firstValue + pafValue,
      firstValue,
      pafValue,
      firstCount: first.length,
      pafCount: squad.length - first.length,
      startingElevenAbility:
        first.length >= 11 ? roundToTenth(startingElevenStrength(first)) : null,
      averageAge:
        first.length > 0 ? roundToTenth(first.reduce((s, p) => s + p.age, 0) / first.length) : null,
      topPlayer: top
        ? {
            playerId: top.id,
            name: `${top.firstName} ${top.lastName}`,
            position: top.position,
            value: top.value,
          }
        : null,
    };
  });
  return { clubs: rankSquadValues(list) };
}

/**
 * Oyuncu değer sıralaması (GAME_DESIGN › Son transferler ve oyuncu değer sıralaması): ligdeki
 * kulüplerin (çöpteki hariç) bütün oyuncuları, değere göre sıralı. Sıra (`rank`) bütün lige göre
 * verilir; mevki ve kulüp süzgeci sırayı değiştirmez. Yalnızca açık değerler kullanılır.
 */
export async function playerValues(db: Db, query: PlayerValuesQuery): Promise<PlayerValuesPage> {
  const rules = await pricingRules(db);
  const rows = await db
    .select({
      id: players.id,
      clubId: players.clubId,
      squad: players.squad,
      firstName: players.firstName,
      lastName: players.lastName,
      position: players.position,
      age: players.age,
      currentAbility: players.currentAbility,
    })
    .from(players)
    .where(inActiveClub(db));
  const ranked = rankPlayerValues(
    rows.map((p) => ({
      playerId: p.id,
      name: `${p.firstName} ${p.lastName}`,
      position: p.position,
      age: p.age,
      clubId: p.clubId!,
      squad: p.squad,
      currentAbility: p.currentAbility,
      value: basePrice(p.currentAbility, p.age, rules),
    })),
  ).filter(
    (p) =>
      (query.position === undefined || p.position === query.position) &&
      (query.clubId === undefined || p.clubId === query.clubId),
  );
  const offset = query.offset ?? 0;
  const limit = query.limit ?? PLAYER_VALUES_PAGE_DEFAULT;
  return { players: ranked.slice(offset, offset + limit), total: ranked.length };
}

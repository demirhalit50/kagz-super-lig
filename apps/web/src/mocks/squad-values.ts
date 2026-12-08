/**
 * Mock oyuncu ve kadro değerleri (GAME_DESIGN › Oyuncu ve kadro değerleri): oyuncu değeri mock
 * taban fiyatı (`mockBasePrice`), kadro değeri A takım (`playersByClub`) + PAF (`youthSquad`).
 * Sıralama ve yuvarlama sunucuyla aynı shared fonksiyonlarla; ilk 11 MY motorun ölçüsüyle.
 */
import { startingElevenStrength } from "@kagz/engine";
import {
  rankSquadValues,
  roundToTenth,
  type ClubSquadValue,
  type PlayerPublic,
  type SquadValues,
} from "@kagz/shared";
import { leagueClubIds, playersByClub } from "./data";
import { mockBasePrice } from "./economy";
import { youthSquad } from "./youth";

/** Oyuncuya mock değerini ekler; emekli oyuncunun değeri yoktur. */
export const withMockValue = (p: PlayerPublic): PlayerPublic =>
  p.retiredSeason !== undefined ? p : { ...p, marketValue: mockBasePrice(p.currentAbility, p.age) };

export function squadValues(clubIds: readonly string[] = leagueClubIds()): SquadValues {
  const list = clubIds.map((clubId): ClubSquadValue => {
    const value = (p: PlayerPublic) => ({ p, value: mockBasePrice(p.currentAbility, p.age) });
    const first = (playersByClub.get(clubId) ?? []).map(value);
    const paf = youthSquad(clubId, false).players.map((y) => value(y.player));
    const sum = (ps: typeof first) => ps.reduce((s, x) => s + x.value, 0);
    const top = [...first, ...paf].sort(
      (a, b) =>
        b.value - a.value ||
        b.p.currentAbility - a.p.currentAbility ||
        a.p.id.localeCompare(b.p.id),
    )[0];
    return {
      clubId,
      totalValue: sum(first) + sum(paf),
      firstValue: sum(first),
      pafValue: sum(paf),
      firstCount: first.length,
      pafCount: paf.length,
      startingElevenAbility:
        first.length >= 11 ? roundToTenth(startingElevenStrength(first.map((x) => x.p))) : null,
      averageAge:
        first.length > 0
          ? roundToTenth(first.reduce((s, x) => s + x.p.age, 0) / first.length)
          : null,
      topPlayer: top
        ? {
            playerId: top.p.id,
            name: `${top.p.firstName} ${top.p.lastName}`,
            position: top.p.position,
            value: top.value,
          }
        : null,
    };
  });
  return { clubs: rankSquadValues(list) };
}

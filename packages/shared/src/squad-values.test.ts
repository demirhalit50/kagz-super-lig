import { describe, expect, it } from "vitest";
import {
  rankPlayerValues,
  rankSquadValues,
  roundToTenth,
  type ClubSquadValue,
  type PlayerValue,
} from "./squad-values";

const club = (clubId: string, totalValue: number, eleven: number | null): ClubSquadValue => ({
  clubId,
  totalValue,
  firstValue: totalValue,
  pafValue: 0,
  firstCount: 20,
  pafCount: 0,
  startingElevenAbility: eleven,
  averageAge: 25,
  topPlayer: null,
});

describe("kadro değerleri", () => {
  it("değeri yüksek önde; eşitlikte ilk 11 MY, sonra kulüp kimliği", () => {
    const ranked = rankSquadValues([
      club("c", 10, 70),
      club("a", 20, 60),
      club("d", 10, null),
      club("b", 10, 70),
    ]);
    expect(ranked.map((c) => c.clubId)).toEqual(["a", "b", "c", "d"]);
  });

  it("bir ondalığa yuvarlar", () => {
    expect(roundToTenth(69.84)).toBe(69.8);
    expect(roundToTenth(25.06)).toBe(25.1);
    expect(roundToTenth(24)).toBe(24);
  });
});

describe("oyuncu değer sıralaması", () => {
  const player = (playerId: string, v: Partial<PlayerValue> = {}): Omit<PlayerValue, "rank"> => ({
    playerId,
    name: playerId,
    position: "CM",
    age: 25,
    clubId: "c1",
    squad: "first",
    currentAbility: 70,
    value: 400_000,
    ...v,
  });

  it("değeri yüksek olan önde; sıra 1'den başlar", () => {
    const ranked = rankPlayerValues([
      player("a", { value: 300_000 }),
      player("b", { value: 900_000 }),
      player("c", { value: 500_000 }),
    ]);
    expect(ranked.map((p) => [p.playerId, p.rank])).toEqual([
      ["b", 1],
      ["c", 2],
      ["a", 3],
    ]);
  });
  it("eşitlikte MY'si yüksek olan, sonra genç olan, sonra kimlik", () => {
    const ranked = rankPlayerValues([
      player("d"),
      player("c"),
      player("b", { age: 22 }),
      player("a", { currentAbility: 72, age: 30 }),
    ]);
    expect(ranked.map((p) => p.playerId)).toEqual(["a", "b", "c", "d"]);
  });
  it("girdiyi değiştirmez", () => {
    const list = [player("a", { value: 1 }), player("b", { value: 2 })];
    rankPlayerValues(list);
    expect(list.map((p) => p.playerId)).toEqual(["a", "b"]);
  });
});

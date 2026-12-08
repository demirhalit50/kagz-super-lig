import { describe, expect, it } from "vitest";
import { rankSquadValues, roundToTenth, type ClubSquadValue } from "./squad-values";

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

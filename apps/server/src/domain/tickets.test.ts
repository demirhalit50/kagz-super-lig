import { describe, expect, it } from "vitest";
import { formPoints, occupancy, ticketIncome, type TicketRules } from "./tickets";

const RULES: TicketRules = {
  fullHouse: 300_000,
  baseOccupancy: 0.75,
  formStep: 0.03,
  opponentSwing: 0.1,
  minOccupancy: 0.4,
};

describe("bilet geliri", () => {
  it("form puanı son 5 maçtan: galibiyet +1, yenilgi −1", () => {
    expect(formPoints([])).toBe(0);
    expect(formPoints(["W", "W", "D", "L", "W"])).toBe(2);
    expect(formPoints(["L", "L", "L", "L", "L", "L"])).toBe(-5);
    // Yalnızca son 5 maç sayılır.
    expect(formPoints(["L", "L", "W", "W", "W", "W", "W"])).toBe(5);
  });

  it("doluluk formla ve rakibin sırasıyla artar; sınırların dışına çıkmaz", () => {
    expect(occupancy(0, null, 12, RULES)).toBeCloseTo(0.75, 10);
    expect(occupancy(5, null, 12, RULES)).toBeCloseTo(0.9, 10);
    expect(occupancy(-5, null, 12, RULES)).toBeCloseTo(0.6, 10);
    // Lider geliyorsa +0,10; sonuncu geliyorsa −0,10; ortadaki takım etkisiz.
    expect(occupancy(0, 1, 12, RULES)).toBeCloseTo(0.85, 10);
    expect(occupancy(0, 12, 12, RULES)).toBeCloseTo(0.65, 10);
    expect(occupancy(0, 6.5, 12, RULES)).toBeCloseTo(0.75, 10);
    expect(occupancy(5, 1, 12, RULES)).toBe(1);
    expect(occupancy(-5, 12, 12, { ...RULES, minOccupancy: 0.6 })).toBe(0.6);
  });

  it("derbide doluluk artar, tam doluyu aşmaz", () => {
    expect(occupancy(0, null, 12, RULES, 0.15)).toBeCloseTo(0.9, 10);
    expect(occupancy(5, 1, 12, RULES, 0.15)).toBe(1);
    expect(ticketIncome(0, null, 12, RULES, 1, 0.15)).toBe(270_000);
    expect(ticketIncome(0, null, 12, RULES, 2, 0.15)).toBe(540_000);
  });

  it("ortalama maç yaklaşık 225 bin € getirir; gelir bin €'ya yuvarlanır", () => {
    expect(ticketIncome(0, null, 12, RULES)).toBe(225_000);
    expect(ticketIncome(5, 1, 12, RULES)).toBe(300_000);
    expect(ticketIncome(-5, 12, 12, RULES)).toBe(150_000);
    expect(ticketIncome(1, 4, 12, RULES) % 1_000).toBe(0);
  });
});

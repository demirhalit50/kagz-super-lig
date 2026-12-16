import { describe, expect, it } from "vitest";
import { expectedConditionFactor } from "./condition";

describe("otomatik doldurma için beklenen güç oranı (GAME_DESIGN › Maça giriş kondisyonu)", () => {
  it("tam kondisyonda ~1, yoruldukça düşer; kaleci az etkilenir", () => {
    const f = (c: number) => expectedConditionFactor(c);
    expect(f(100)).toBeGreaterThan(0.99);
    expect(f(100)).toBeLessThanOrEqual(1);
    // Maçın ortasındaki kondisyona göre (giriş − kaybın yarısı): %85, %70, %60 girişte ~%7, ~%14, ~%18 kayıp.
    expect(f(85)).toBeCloseTo(0.93, 2);
    expect(f(70)).toBeCloseTo(0.863, 2);
    expect(f(60)).toBeCloseTo(0.819, 2);
    expect(f(40)).toBeLessThan(f(60));
    // Taban altına inmez; kaleci maçta az yorulduğu için aynı girişte daha az kaybeder.
    expect(f(0)).toBe(f(10));
    expect(expectedConditionFactor(70, true)).toBeGreaterThan(f(70));
    expect(expectedConditionFactor(100, true)).toBe(1);
  });
});

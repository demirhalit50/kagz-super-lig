import { MARKETS, marketPicks, type Position } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { price, priceFixture, teamLambdas, type OddsPlayer } from "./odds";

const POSITIONS: Position[] = ["GK", "LB", "CB", "CB", "RB", "LM", "CM", "CM", "RM", "ST", "ST"];
const team = (prefix: string, ability: number): OddsPlayer[] =>
  POSITIONS.map((position, i) => ({
    id: `${prefix}${i}`,
    name: `${prefix} ${i}`,
    position,
    currentAbility: ability,
    shooting: 12,
  }));

describe("iddia oranları", () => {
  it("güçlü takımın galibiyet oranı düşük; ev sahibi eşit güçte hafif favori", () => {
    const strong = priceFixture(team("h", 80), team("a", 55), 0.1);
    const r = strong.get("result")!;
    expect(r.get("1")!.odds).toBeLessThan(r.get("2")!.odds);
    const even = priceFixture(team("h", 65), team("a", 65), 0.1).get("result")!;
    expect(even.get("1")!.odds).toBeLessThan(even.get("2")!.odds);
    const { lh, la } = teamLambdas(team("h", 65), team("a", 65));
    expect(lh).toBeGreaterThan(la);
  });

  it("bütün pazarlar var; seçimler shared listesindekiler; oranlar 1,05–50", () => {
    const m = priceFixture(team("h", 70), team("a", 60), 0.1);
    for (const market of MARKETS) {
      const opts = m.get(market);
      expect(opts, market).toBeDefined();
      const fixed = marketPicks(market);
      if (fixed) for (const pick of opts!.keys()) expect(fixed).toContain(pick);
      for (const o of opts!.values()) {
        expect(o.odds).toBeGreaterThanOrEqual(1.05);
        expect(o.odds).toBeLessThanOrEqual(50);
      }
    }
  });

  it("oyuncu pazarları taraf ve adla; kaleci gol pazarında yok", () => {
    const m = priceFixture(team("h", 70), team("a", 60), 0.1);
    const scorer = m.get("anytimeScorer")!;
    expect(scorer.get("h9")).toMatchObject({ playerName: "h 9", side: "home" });
    expect(scorer.get("a10")!.side).toBe("away");
    expect(scorer.has("h0")).toBe(false);
    expect(m.get("firstScorer")!.get("none")!.side).toBeNull();
    // Forvet, bek'ten daha olası golcü.
    expect(scorer.get("h9")!.odds).toBeLessThan(scorer.get("h1")!.odds);
  });

  it("cömertlik oranı büyütür; olasılık 1'e yakınsa alt sınır 1,05", () => {
    expect(price(0.5, 0)).toBe(2);
    expect(price(0.5, 0.1)).toBe(2.2);
    expect(price(0.999, 0.1)).toBe(1.1);
    expect(price(0.99999, 0)).toBe(1.05);
    expect(price(0, 0.1)).toBe(50);
  });
});

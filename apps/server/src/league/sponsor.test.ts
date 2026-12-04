import { SPONSOR_BRANDS } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { SETTINGS } from "../settings/defaults";
import { pickBrands, sponsorOffers, strengthRanks } from "./sponsor";

const RULES = SETTINGS["economy.sponsor"].default;

describe("sponsorOffers", () => {
  it("üç teklif sırasıyla; hedef ilk 11 gücü sırasının bir üstü, en az ilk 1", () => {
    expect(sponsorOffers(RULES, ["X", "Y", "Z"], 9)).toEqual([
      { kind: "fixed", brand: "X", upfront: 1_000_000, bonus: 0, target: null },
      { kind: "target", brand: "Y", upfront: 400_000, bonus: 1_400_000, target: { topN: 8 } },
      { kind: "mixed", brand: "Z", upfront: 700_000, bonus: 600_000, target: { topN: 8 } },
    ]);
    expect(sponsorOffers(RULES, ["X", "Y", "Z"], 1)[1]!.target).toEqual({ topN: 1 });
    expect(sponsorOffers(RULES, ["X", "Y", "Z"], 2)[2]!.target).toEqual({ topN: 1 });
    expect(sponsorOffers({ ...RULES, targetMargin: 0 }, ["X", "Y", "Z"], 5)[1]!.target).toEqual({
      topN: 5,
    });
  });

  it("sabit teklifte ayarda prim olsa da prim yok", () => {
    const rules = { ...RULES, fixed: { upfront: 900_000, bonus: 50_000 } };
    expect(sponsorOffers(rules, ["X", "Y", "Z"], 3)[0]).toMatchObject({
      upfront: 900_000,
      bonus: 0,
      target: null,
    });
  });
});

describe("pickBrands", () => {
  it("listeden birbirinden farklı markalar", () => {
    for (let i = 0; i < 50; i++) {
      const brands = pickBrands(3);
      expect(new Set(brands).size).toBe(3);
      expect(brands.every((b) => (SPONSOR_BRANDS as readonly string[]).includes(b))).toBe(true);
    }
    expect(pickBrands(3, () => 0)).toEqual(SPONSOR_BRANDS.slice(0, 3));
  });
});

describe("strengthRanks", () => {
  it("her kulübün kendi liginde sıra; gücü ölçülemeyen en sonda", () => {
    const strengths = new Map([
      ["a", 70],
      ["b", 60],
      ["c", 65],
      ["d", 80],
      ["e", 50],
    ]);
    const division = (id: string) => (id === "d" || id === "e" ? "first" : "super");
    const ranks = strengthRanks(["a", "b", "c", "d", "e", "f"], strengths, (id) =>
      id === "f" ? "super" : division(id),
    );
    expect(Object.fromEntries(ranks)).toEqual({ a: 1, c: 2, b: 3, f: 4, d: 1, e: 2 });
    expect(Object.fromEntries(strengthRanks(["b", "a"], strengths, () => null))).toEqual({
      a: 1,
      b: 2,
    });
  });
});

import { describe, expect, it } from "vitest";
import {
  basePrice,
  contractSeasons,
  initialContractSeasons,
  contractSeasonsLeft,
  priceAgeFactor,
  releaseCompensation,
  saleProceeds,
  seasonSalary,
  wageCap,
  type PricingRules,
} from "./pricing";

/** GAME_DESIGN › Transfer dönemleri ve ekonomi sayıları. */
const RULES: PricingRules = {
  price: { base: 250_000, growth: 1.06, pivot: 50 },
  age: { youngTo: 21, young: 1.3, primeTo: 27, prime: 1, matureTo: 30, mature: 0.8, old: 0.5 },
  wageShare: 0.18,
  contract: { youngTo: 23, young: 3, primeTo: 29, prime: 2, old: 1 },
};

describe("taban fiyat, maaş ve sözleşme", () => {
  it("taban fiyat MY ile üstel artar: 50 MY'de 250 bin €, her MY %6", () => {
    expect(basePrice(50, 25, RULES)).toBe(250_000);
    expect(basePrice(60, 25, RULES)).toBe(450_000);
    expect(basePrice(70, 25, RULES)).toBe(800_000);
    expect(basePrice(80, 25, RULES)).toBe(1_440_000);
    for (let ca = 30; ca < 95; ca++) {
      expect(basePrice(ca + 1, 25, RULES)).toBeGreaterThanOrEqual(basePrice(ca, 25, RULES));
    }
    // 10 bin €'ya yuvarlanır, hiçbir zaman 10 bin €'nun altına inmez.
    expect(basePrice(63, 25, RULES) % 10_000).toBe(0);
    expect(basePrice(1, 40, RULES)).toBe(10_000);
  });

  it("yaş çarpanı: 21'e kadar 1,3; 27'ye kadar 1; 30'a kadar 0,8; sonrası 0,5", () => {
    expect([17, 21, 22, 27, 28, 30, 31, 38].map((age) => priceAgeFactor(age, RULES))).toEqual([
      1.3, 1.3, 1, 1, 0.8, 0.8, 0.5, 0.5,
    ]);
    expect(basePrice(60, 19, RULES)).toBe(580_000);
    expect(basePrice(60, 29, RULES)).toBe(360_000);
    expect(basePrice(60, 33, RULES)).toBe(220_000);
  });

  it("sezonluk maaş taban fiyatın %18'i, bin €'ya yuvarlanır", () => {
    expect(seasonSalary(50, 25, RULES)).toBe(45_000);
    expect(seasonSalary(70, 25, RULES)).toBe(144_000);
    expect(seasonSalary(1, 40, RULES)).toBe(2_000);
    expect(seasonSalary(63, 24, RULES) % 1_000).toBe(0);
  });

  it("sözleşme: 23 yaşa kadar 3 sezon, 29'a kadar 2, sonrası 1", () => {
    expect([17, 23, 24, 29, 30, 36].map((age) => contractSeasons(age, RULES))).toEqual([
      3, 3, 2, 2, 1, 1,
    ]);
  });

  it("başlangıç sözleşmesi: yaş formülünün bir eksiği, kendisi ya da bir fazlası (1–3), karışık", () => {
    const ids = Array.from({ length: 300 }, (_, i) => `oyuncu-${i}`);
    for (const age of [19, 26, 33]) {
      const base = contractSeasons(age, RULES);
      const got = ids.map((id) => initialContractSeasons(age, RULES, id));
      expect(got.every((n) => n >= 1 && n <= 3 && Math.abs(n - base) <= 1)).toBe(true);
      expect(new Set(got).size).toBeGreaterThan(1);
      // Aynı oyuncuya hep aynı süre.
      expect(initialContractSeasons(age, RULES, "x")).toBe(initialContractSeasons(age, RULES, "x"));
    }
  });

  it("maaş tavanı: ortak gelirin %60'ı (6 M € → 3,6 M €)", () => {
    expect(wageCap(6_000_000, 0.6)).toBe(3_600_000);
  });

  it("kalan sözleşme: sezon sürerken bu sezon dahil, sezon bitince yalnızca sonrakiler", () => {
    expect(contractSeasonsLeft(3, 1, false)).toBe(3);
    expect(contractSeasonsLeft(1, 1, false)).toBe(1);
    expect(contractSeasonsLeft(1, 1, true)).toBe(0);
    expect(contractSeasonsLeft(3, 1, true)).toBe(2);
    expect(contractSeasonsLeft(1, 4, false)).toBe(0);
    expect(contractSeasonsLeft(null, 1, false)).toBe(0);
  });

  it("serbest bırakma tazminatı kalan sözleşmenin yarısı; satışta %15 kesinti", () => {
    expect(releaseCompensation(100_000, 2, 0.5)).toBe(100_000);
    expect(releaseCompensation(45_000, 1, 0.5)).toBe(23_000);
    expect(releaseCompensation(45_000, 0, 0.5)).toBe(0);
    expect(saleProceeds(1_000_000, 0.15)).toBe(850_000);
    expect(saleProceeds(333_333, 0.15)).toBe(283_333);
  });
});

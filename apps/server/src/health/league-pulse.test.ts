import { describe, expect, it } from "vitest";
import { pulseFindings, type PulseData } from "./league-pulse";

const RULES = { minutes: 60, positionMy: 1.5, priceIndexPct: 10, playerMy: 6 };
const base: PulseData = {
  positionMy: { CM: 68, CB: 66 },
  priceIndex: 1_000_000,
  wages: 50_000_000,
  budgets: 100_000_000,
  my: { a: 80, b: 70 },
};

describe("ligin nabzı (otomatik denetim)", () => {
  it("küçük günlük değişimde uyarı yok", () => {
    expect(
      pulseFindings(
        base,
        {
          ...base,
          positionMy: { CM: 68.4, CB: 66.2 },
          priceIndex: 1_030_000,
          my: { a: 81, b: 70 },
        },
        RULES,
      ),
    ).toEqual([]);
  });

  it("MY'lerin toplu yeniden hesaplanmasını yakalar (mevki, fiyat, oyuncu)", () => {
    const found = pulseFindings(
      base,
      { ...base, positionMy: { CM: 62, CB: 66 }, priceIndex: 700_000, my: { a: 73, b: 70 } },
      RULES,
    );
    expect(found).toHaveLength(3);
    expect(found[0]).toContain("CM ortalama MY 68,0 → 62,0");
    expect(found[1]).toContain("fiyat endeksi %-30");
    expect(found[2]).toContain("1 oyuncunun MY'si");
  });
});

import { describe, expect, it } from "vitest";
import { roofLampSpots } from "./atmosphere";
import { matchAtmosphere, RAIN_CHANCE, weatherRoll } from "./match-weather";

describe("maç havası", () => {
  it("aynı maç her açılışta aynı havayı alır", () => {
    expect(weatherRoll("fx-17")).toBe(weatherRoll("fx-17"));
    expect(matchAtmosphere("fx-17", "2026-12-21T17:30:00.000Z")).toEqual(
      matchAtmosphere("fx-17", "2026-12-21T17:30:00.000Z"),
    );
  });

  it("maçların yaklaşık beşte biri yağmurlu", () => {
    const ids = Array.from({ length: 4000 }, (_, i) => `fx-${i}`);
    const rainy = ids.filter((id) => matchAtmosphere(id).rain).length / ids.length;
    expect(rainy).toBeGreaterThan(RAIN_CHANCE - 0.03);
    expect(rainy).toBeLessThan(RAIN_CHANCE + 0.03);
  });

  it("İstanbul saatiyle 18'den sonra başlayan maç gece maçı", () => {
    // 15:00Z = 18:00 İstanbul, 14:30Z = 17:30 İstanbul
    expect(matchAtmosphere("fx-1", "2026-12-21T15:00:00.000Z").night).toBe(true);
    expect(matchAtmosphere("fx-1", "2026-12-21T14:30:00.000Z").night).toBe(false);
    expect(matchAtmosphere("fx-1", "2026-12-21T09:00:00.000Z").night).toBe(false);
  });

  it("maç bilinmiyorsa açık gündüz", () => {
    expect(matchAtmosphere(undefined)).toEqual({ night: false, rain: false });
  });

  it("çatıdaki her lamba şeridine bir parlama düşer", () => {
    const spots = roofLampSpots(10.5);
    expect(spots).toHaveLength(32);
    expect(new Set(spots.map((p) => p.y.toFixed(2))).size).toBe(1);
  });
});

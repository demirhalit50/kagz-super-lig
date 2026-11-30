import { describe, expect, it } from "vitest";
import {
  BAND_EDGES,
  BANDS,
  LANES,
  bandThird,
  inBox,
  mirrorZone,
  outputZone,
  zoneCenter,
  zoneKey,
  zonePoint,
  type Zone,
} from "./zones";

const ALL: Zone[] = BANDS.flatMap((band) => LANES.map((lane) => ({ band, lane })));

describe("bölge modeli", () => {
  it("5 bant × 3 koridor, iç indeksler 0–14 ve benzersiz", () => {
    expect(ALL).toHaveLength(15);
    expect(new Set(ALL.map(zoneKey))).toEqual(new Set(Array.from({ length: 15 }, (_, i) => i)));
  });

  it("bant sınırları ceza sahasını (16,5 m) ve sahanın üçte birlerini izler", () => {
    expect(BAND_EDGES[1]).toBeCloseTo(16.5 / 105, 3);
    expect(BAND_EDGES[2]).toBeCloseTo(1 / 3, 6);
    expect(BAND_EDGES[3]).toBeCloseTo(2 / 3, 6);
    expect(BAND_EDGES[4]).toBeCloseTo(1 - 16.5 / 105, 3);
  });

  it("bant → 3×3 çıktıdaki üçlü: 0–1 savunma, 2 orta, 3–4 hücum", () => {
    expect(BANDS.map(bandThird)).toEqual([0, 0, 1, 2, 2]);
  });

  it("çıktı bölgesi shared tanımına uyar: 0 = ev sahibi sol-geri, 8 = ev sahibi sağ-ileri", () => {
    expect(outputZone("home", { band: 0, lane: 0 })).toBe(0);
    expect(outputZone("home", { band: 4, lane: 2 })).toBe(8);
    // Deplasman x = 0 yönüne hücum eder: onun sağ-ilerisi ev sahibinin sol-gerisidir.
    expect(outputZone("away", { band: 4, lane: 2 })).toBe(0);
    for (const z of ALL) {
      for (const side of ["home", "away"] as const) {
        const out = outputZone(side, z);
        expect(out).toBeGreaterThanOrEqual(0);
        expect(out).toBeLessThanOrEqual(8);
      }
    }
    expect(new Set(ALL.map((z) => outputZone("home", z))).size).toBe(9);
  });

  it("aynalama: iki kez uygulanınca aynı bölge; aynı fiziksel yer iki bakıştan aynı çıktıyı verir", () => {
    for (const z of ALL) {
      expect(mirrorZone(mirrorZone(z))).toEqual(z);
      expect(outputZone("away", mirrorZone(z))).toBe(outputZone("home", z));
    }
  });

  it("ceza sahası yalnızca son bandın orta koridoru", () => {
    expect(ALL.filter(inBox)).toEqual([{ band: 4, lane: 1 }]);
  });

  it("bölge merkezi ve görsel noktalar bölgenin içinde", () => {
    for (const z of ALL) {
      const lo = BAND_EDGES[z.band];
      const hi = BAND_EDGES[z.band + 1]!;
      for (const [u, v] of [
        [0, 0],
        [0.5, 0.5],
        [0.999, 0.999],
      ] as const) {
        const [x, y] = zonePoint(z, u, v);
        expect(x).toBeGreaterThan(lo);
        expect(x).toBeLessThan(hi);
        expect(y).toBeGreaterThan(z.lane / 3);
        expect(y).toBeLessThan((z.lane + 1) / 3);
      }
      const [cx, cy] = zoneCenter(z);
      expect(cx).toBeCloseTo((lo + hi) / 2, 9);
      expect(cy).toBeCloseTo((z.lane + 0.5) / 3, 9);
    }
  });
});

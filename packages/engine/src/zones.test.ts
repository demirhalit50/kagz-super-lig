import { describe, expect, it } from "vitest";
import {
  BAND_EDGES,
  BANDS,
  LANES,
  bandThird,
  airGeometry,
  boxSpot,
  inBox,
  mirrorZone,
  outputZone,
  PENALTY_SPOT,
  rangeSpot,
  runMetres,
  spotGeometry,
  zoneCenter,
  zoneDistanceSq,
  zoneKey,
  zoneNearest,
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

describe("ceza sahasında topun yeri", () => {
  const RANKS = Array.from({ length: 400 }, (_, i) => (i + 0.5) / 400);
  /** Takıma göreli noktadan: kale çizgisine uzaklık ve kale ortasından yana uzaklık (metre). */
  const metres = ([x, y]: [number, number]) => [(1 - x) * 105, Math.abs(y - 0.5) * 68] as const;

  it("her yer ceza sahasının içinde; noktalar alana yayılır", () => {
    let left = 0;
    for (const rank of RANKS) {
      for (const [jx, jy] of [
        [0, 0],
        [0.5, 0.5],
        [0.999, 0.999],
      ] as const) {
        const [x, y] = boxSpot(rank, jx, jy);
        const [depth, wide] = metres([x, y]);
        // Altıpas dışı: oyuncu kalecinin dibine girmez (0.56.0'da 2,5 m'den başlıyordu).
        expect(depth).toBeGreaterThan(8.4);
        expect(depth).toBeLessThan(16.5);
        expect(wide).toBeLessThan(11);
        expect(y).toBeGreaterThan(1 / 3);
        expect(y).toBeLessThan(2 / 3);
      }
      if (boxSpot(rank)[1] < 0.5) left++;
    }
    // Sol ve sağ yarı eşit: karar bir tarafa yatmaz.
    expect(left / RANKS.length).toBeGreaterThan(0.45);
    expect(left / RANKS.length).toBeLessThan(0.55);
  });

  it("sıra yükseldikçe yer kaleyi daha iyi görür: düşük sıra yanda, yüksek sıra ortada ve yakında", () => {
    const low = RANKS.filter((r) => r < 0.3).map((r) => metres(boxSpot(r)));
    const high = RANKS.filter((r) => r > 0.8).map((r) => metres(boxSpot(r)));
    const mean = (xs: (readonly [number, number])[], k: 0 | 1) =>
      xs.reduce((a, b) => a + b[k], 0) / xs.length;
    expect(mean(low, 1)).toBeGreaterThan(7);
    expect(mean(high, 1)).toBeLessThan(3.5);
    expect(mean(high, 0)).toBeLessThan(mean(low, 0));
    // Penaltı noktası çevresi (kaleye 9–13 m, ortadan en çok 3 m) sıranın üst yarısında: pas dilimi
    // (sıranın altı) buraya düşmez. Maçtaki paylar `box-spot.test.ts`'te.
    for (const rank of RANKS) {
      const [depth, wide] = metres(boxSpot(rank));
      if (depth >= 9 && depth <= 13 && wide <= 3) expect(rank).toBeGreaterThan(0.55);
    }
  });

  it("oyuncunun yeri verilirse kaleyi aynı açıyla gören yerlerden ona en yakını seçilir", () => {
    // Alan 24 × 24 hücre; sırası en çok 14 hücre uzak olanlar eş sayılır (`SPOT.window`).
    const CELLS = 24 * 24;
    const sameView = (rank: number) => {
      const at = Math.floor(rank * CELLS);
      const out: string[] = [];
      for (let i = Math.max(0, at - 14); i <= Math.min(CELLS - 1, at + 14); i++) {
        out.push(boxSpot((i + 0.5) / CELLS).join());
      }
      return out;
    };
    const metresTo = (p: [number, number], q: readonly [number, number]) =>
      Math.hypot((p[0] - q[0]) * 105, (p[1] - q[1]) * 68);
    let leftSide = 0;
    let rightSide = 0;
    for (const rank of RANKS) {
      const plain = boxSpot(rank);
      for (const near of [
        [0.9, 0.4],
        [0.9, 0.6],
        [0.95, 0.5],
      ] as const) {
        const spot = boxSpot(rank, 0.5, 0.5, near);
        // Oyuncuya en az düz seçim kadar yakın; kaleyi görme açısı neredeyse aynı (karar değişmez).
        expect(metresTo(spot, near)).toBeLessThanOrEqual(metresTo(plain, near) + 1e-9);
        expect(sameView(rank)).toContain(spot.join());
      }
      if (boxSpot(rank, 0.5, 0.5, [0.9, 0.4])[1] < 0.5) leftSide++;
      if (boxSpot(rank, 0.5, 0.5, [0.9, 0.6])[1] > 0.5) rightSide++;
    }
    // Solda duran oyuncuya top solda, sağdakine sağda gelir (tam ortadaki birkaç yer dışında).
    expect(leftSide / RANKS.length).toBeGreaterThan(0.9);
    expect(rightSide / RANKS.length).toBeGreaterThan(0.9);
    // Yer verilmezse seçim değişmez.
    expect(boxSpot(0.3, 0.5, 0.5, undefined)).toEqual(boxSpot(0.3));
  });

  it("karşı karşıya biraz daha yakından, kafa ve vole altıpasın içinden de olabilir", () => {
    const depths = (area: "open" | "through" | "air") =>
      RANKS.map((r) => metres(boxSpot(r, 0.5, 0.5, undefined, area))[0]);
    expect(Math.min(...depths("through"))).toBeGreaterThan(6.4);
    expect(Math.min(...depths("through"))).toBeLessThan(Math.min(...depths("open")));
    expect(Math.min(...depths("air"))).toBeGreaterThan(4.4);
    expect(Math.min(...depths("air"))).toBeLessThan(5.5);
  });

  it("xG çarpanı gerçek yerden: penaltı noktasında 1, yakında yüksek, uzakta ve yanda düşük", () => {
    const at = (depth: number, wide = 0) => spotGeometry(1 - depth / 105, 0.5 + wide / 68);
    expect(spotGeometry(...PENALTY_SPOT)).toBeCloseTo(1, 9);
    expect(at(8)).toBeGreaterThan(1.4);
    expect(at(16)).toBeLessThan(0.65);
    expect(at(11, 8)).toBeLessThan(0.65);
    // Havadan gelen topta ortalama 1: ortanın toplam değeri değişmez.
    const mean =
      RANKS.reduce((a, r) => a + airGeometry(...boxSpot(r, 0.5, 0.5, undefined, "air")), 0) /
      RANKS.length;
    expect(mean).toBeCloseTo(1, 1);
  });

  it("ceza sahası dışından şut: yakın yerler sık, yön oyuncunun tarafında, açı aynı", () => {
    const zone: Zone = { band: 3, lane: 1 };
    const depths = RANKS.map((u) => metres(rangeSpot(zone, u, 0.3))[0]);
    expect(Math.min(...depths)).toBeGreaterThan(17);
    expect(Math.max(...depths)).toBeLessThan(33);
    expect(depths.filter((d) => d < 25).length / depths.length).toBeGreaterThan(0.6);
    const left = rangeSpot(zone, 0.4, 0.8, [0.75, 0.2]);
    const right = rangeSpot(zone, 0.4, 0.8, [0.75, 0.8]);
    expect(left[1]).toBeLessThan(0.5);
    expect(right[1]).toBeGreaterThan(0.5);
    expect(left[1] + right[1]).toBeCloseTo(1, 9);
    expect(rangeSpot({ band: 3, lane: 0 }, 0.4, 0.8)[1]).toBeLessThan(1 / 3);
  });

  it("koşu yolu karekök olmadan gerçeğe yakın (en çok ~%10)", () => {
    for (const [dx, dy] of [
      [30, 0],
      [30, 12],
      [20, 20],
      [5, 30],
    ] as const) {
      const d = runMetres([0.5, 0.2], [0.5 + dx / 105, 0.2 + dy / 68]);
      expect(Math.abs(d / Math.hypot(dx, dy) - 1)).toBeLessThan(0.1);
    }
  });
});

describe("bölgede oyuncuya en yakın nokta (yalnızca görsel)", () => {
  it("bölgenin içindeki nokta yerinde kalır, dışındaki en yakın iç noktaya çekilir", () => {
    for (const z of ALL) {
      const [cx, cy] = zoneCenter(z);
      // Bölgenin içinde duran oyuncu: top ayağına gelir.
      expect(zoneNearest(z, cx, cy)).toEqual([cx, cy]);
      // Sahanın her yerinden: sonuç bölgenin içinde (kenarlardan %15 içeride, `zonePoint` gibi).
      const [x0, y0] = zonePoint(z, 0, 0);
      const [x1, y1] = zonePoint(z, 1, 1);
      for (const [px, py] of [
        [0, 0],
        [1, 1],
        [0.5, 0.5],
        [0.02, 0.98],
        [0.98, 0.02],
      ] as const) {
        const [x, y] = zoneNearest(z, px, py);
        expect(x).toBeGreaterThanOrEqual(x0 - 1e-9);
        expect(x).toBeLessThanOrEqual(x1 + 1e-9);
        expect(y).toBeGreaterThanOrEqual(y0 - 1e-9);
        expect(y).toBeLessThanOrEqual(y1 + 1e-9);
        // Bölgedeki hiçbir köşe oyuncuya daha yakın değil.
        const d = Math.hypot(x - px, y - py);
        for (const [qx, qy] of [
          [x0, y0],
          [x0, y1],
          [x1, y0],
          [x1, y1],
          [cx, cy],
        ] as const) {
          expect(d).toBeLessThanOrEqual(Math.hypot(qx - px, qy - py) + 1e-9);
        }
      }
    }
  });

  it("bölgeye uzaklık metreyle ölçülür: içeride 0, dışarıda en yakın iç noktaya", () => {
    for (const z of ALL) {
      const [cx, cy] = zoneCenter(z);
      expect(zoneDistanceSq(z, cx, cy)).toBe(0);
      const [x1, y1] = zonePoint(z, 1, 1);
      // Bölgenin iç köşesinden boyda 10 m, ende 5 m dışarı (saha 105 × 68 m).
      expect(zoneDistanceSq(z, x1 + 10 / 105, y1)).toBeCloseTo(100, 6);
      expect(zoneDistanceSq(z, x1, y1 + 5 / 68)).toBeCloseTo(25, 6);
      expect(zoneDistanceSq(z, x1 + 3 / 105, y1 + 4 / 68)).toBeCloseTo(25, 6);
    }
  });
});

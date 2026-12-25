import { describe, expect, it } from "vitest";
import { ATLAS, readGarment, type Pixels } from "./kit-atlas";
import { findNumber } from "./kit-number";
import { bleed } from "./kit-atlas";
import { tailor } from "./kit-tailor";
import { digitStrokes } from "./kit-cloth";
import { fromDesign } from "./kit";

const N = 512;
type Rgb = [number, number, number];
const NAVY: Rgb = [20, 40, 110];
const GREY: Rgb = [190, 195, 205];
const RED: Rgb = [210, 30, 40];
const WHITE: Rgb = [240, 240, 240];

/** Düz serilmiş forma: gövde, iki kol, göğüste kırmızı arma, sırtta beyaz "10". */
function shirt(back: boolean, checker = false): Pixels {
  const data = new Uint8ClampedArray(N * N * 4);
  const put = (x: number, y: number, [r, g, b]: Rgb) => {
    const i = 4 * (y * N + x);
    data.set([r, g, b, 255], i);
  };
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      if (checker) put(x, y, (x >> 3) % 2 === (y >> 3) % 2 ? [205, 205, 205] : [140, 140, 140]);
      const d = Math.abs(x - 256);
      // Omuz eğimi, gövde ve aşağı sarkan kollar.
      const shoulder = 20 + Math.max(0, d - 45) * 0.35;
      const torso = d < 120 && y > shoulder && y < 490;
      const out = (d - 110) / 110;
      const sleeve = d >= 105 && d < 220 && y > shoulder + out * 60 && y < 150 + out * 70;
      if (torso) put(x, y, NAVY);
      else if (sleeve) put(x, y, GREY);
      if (!back && x > 300 && x < 330 && y > 110 && y < 145) put(x, y, RED);
      if (back && y >= 170 && y < 310) {
        const one = x >= 190 && x < 222;
        const zero = x >= 242 && x < 318 && !(x >= 268 && x < 292 && y >= 196 && y < 284);
        if (one || zero) put(x, y, WHITE);
      }
    }
  return { data, width: N, height: N };
}
const at = (p: Pixels, x: number, y: number): Rgb => {
  const i = Math.floor(((x + ATLAS.x) / (2 * ATLAS.x)) * p.width);
  const j = Math.floor(((ATLAS.y1 - y) / (ATLAS.y1 - ATLAS.y0)) * p.height);
  const o = 4 * (j * p.width + i);
  return [p.data[o]!, p.data[o + 1]!, p.data[o + 2]!];
};
const close = (a: Rgb, b: Rgb) =>
  expect(Math.hypot(...a.map((v, i) => v - b[i]!))).toBeLessThan(40);

describe("yüklenen forma sahada birebir", () => {
  it("gövde, kollar ve göğüsteki arma oyuncunun aynı yerine gelir", () => {
    const { front } = tailor({ front: shirt(false), back: null, size: 256 });
    close(at(front!, 0, 1.2), NAVY);
    close(at(front!, 0.27, 1.43), GREY);
    close(at(front!, -0.27, 1.43), GREY);
    // Arma bakana göre sağda: oyuncunun sol göğsünde (+x).
    close(at(front!, 0.09, 1.41), RED);
    close(at(front!, -0.09, 1.41), NAVY);
  });

  it("arkadaki örnek numara bulunur, silinir ve ölçüsü numara baskısına geçer", () => {
    const { back, sample, number } = tailor({ front: null, back: shirt(true), size: 256 });
    expect(number).not.toBeNull();
    const garment = readGarment(shirt(true))!;
    const baked = findNumber(garment, bleed(garment))!;
    expect(Math.abs(baked.height - 140)).toBeLessThan(6);
    expect(Math.abs(baked.digit - 76)).toBeLessThan(6);
    expect(Math.abs(baked.stem - 26)).toBeLessThan(5);
    // "1"in ortası: örnekte beyaz, giyilen formada kumaş. Arka yüz ters çevrilidir.
    const x = 0.09;
    close(at(sample!, x, 1.22), WHITE);
    close(at(back!, x, 1.22), NAVY);
  });

  it("damalı sahte saydam zemin formadan sayılmaz", () => {
    const real = readGarment(shirt(false))!;
    const fake = readGarment(shirt(false, true))!;
    expect(fake).not.toBeNull();
    expect(Math.abs(fake.left - real.left)).toBeLessThan(8);
    expect(Math.abs(fake.right - real.right)).toBeLessThan(8);
  });

  it("forma olmayan görselde şablona dönülür", () => {
    const data = new Uint8ClampedArray(N * N * 4);
    expect(readGarment({ data, width: N, height: N })).toBeNull();
    data.fill(255);
    expect(readGarment({ data, width: N, height: N })).toBeNull();
    expect(tailor({ front: { data, width: N, height: N }, back: null, size: 64 }).front).toBeNull();
  });

  it("rakamlar kendi kutusunda kalır ve birbirinden farklıdır", () => {
    const seen = new Set<string>();
    for (let d = 0; d < 10; d++) {
      const lines = digitStrokes(d, 60, 100, 9);
      for (const [x, y] of lines.flat()) {
        expect(x).toBeGreaterThanOrEqual(-1);
        expect(x).toBeLessThanOrEqual(61);
        expect(y).toBeGreaterThanOrEqual(-1);
        expect(y).toBeLessThanOrEqual(101);
      }
      seen.add(JSON.stringify(lines));
    }
    expect(seen.size).toBe(10);
  });

  it("ön ve arka görselin adresi sahneye taşınır", () => {
    const kit = fromDesign({
      pattern: "plain",
      base: "#112233",
      patternColor: "#ffffff",
      sleeveColor: "#112233",
      collar: "v",
      numberColor: "#ffffff",
      imageUrl: "/a.png",
      backImageUrl: "/b.png",
    });
    expect(kit).toMatchObject({ imageUrl: "/a.png", backImageUrl: "/b.png" });
  });
});

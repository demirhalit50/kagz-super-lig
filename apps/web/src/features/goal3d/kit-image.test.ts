import { describe, expect, it } from "vitest";
import { applyKitColors, readKitColors } from "./kit-image";

const SIZE = 64;
type Rgb = [number, number, number];

/** Sentetik forma görseli: gövde, kollar ve yaka bölgeleri boyanır, gerisi şeffaf. */
function shirt(body: (x: number, y: number) => Rgb, sleeve: Rgb) {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE;
      const v = y / SIZE;
      const inBody = u > 0.25 && u < 0.75 && v > 0.08;
      const inSleeve = (u < 0.25 || u > 0.75) && v > 0.15 && v < 0.45;
      if (!inBody && !inSleeve) continue;
      const c = inBody ? body(x, y) : sleeve;
      const i = (y * SIZE + x) * 4;
      data.set([...c, 255], i);
    }
  return data;
}

const navy: Rgb = [22, 32, 64];
const white: Rgb = [240, 242, 246];

describe("forma görselinden 3D renkleri", () => {
  it("düz gövde: zemin gövdenin rengi, kollar kendi rengi, desen düz", () => {
    const c = readKitColors(
      shirt(() => navy, white),
      SIZE,
    )!;
    expect(c.base).toBe("#162040");
    expect(c.sleeve).toBe("#f0f2f6");
    expect(c.pattern).toBeUndefined();
    const kit = applyKitColors({ primary: "#4c9aff", secondary: "#ffffff" }, c);
    expect(kit).toMatchObject({ primary: "#162040", sleeve: "#f0f2f6", pattern: "plain" });
  });

  it("kalın dikey çizgiler çizgili sayılır", () => {
    const c = readKitColors(
      shirt((x) => (Math.floor(x / 4) % 2 ? white : navy), navy),
      SIZE,
    )!;
    expect(c.pattern?.kind).toBe("verticalStripes");
  });

  it("ince çizgiler (iğne çizgi) düz bırakılır, zemin yine gövdenin rengi", () => {
    const c = readKitColors(
      shirt((x) => (x % 8 === 0 ? white : navy), white),
      SIZE,
    )!;
    expect(c.base).toBe("#162040");
    expect(c.pattern?.kind ?? null).toBeNull();
  });

  it("boş görselde null", () => {
    expect(readKitColors(new Uint8ClampedArray(SIZE * SIZE * 4), SIZE)).toBeNull();
  });
});

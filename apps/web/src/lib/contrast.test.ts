import { describe, expect, it } from "vitest";
import { contrastRatio, parseHex, readablePair } from "./contrast";

const ratio = (p: { background: string; color: string }) =>
  contrastRatio(parseHex(p.background)!, parseHex(p.color)!);

describe("okunur renk çifti", () => {
  it("kontrast yeterliyse renklere dokunmaz", () => {
    expect(readablePair("#0b1f3a", "#ffffff")).toEqual({ background: "#0b1f3a", color: "#ffffff" });
    expect(readablePair("#ffd166", "#111111")).toEqual({ background: "#ffd166", color: "#111111" });
  });

  it("mavi üstünde beyaz: yazı beyaz kalır, mavi koyulaşır", () => {
    const p = readablePair("#4c9aff", "#ffffff");
    expect(p.color).toBe("#ffffff");
    expect(p.background).not.toBe("#4c9aff");
    expect(ratio(p)).toBeGreaterThanOrEqual(4.5);
    // Hâlâ mavi: mavi kanal en büyük.
    const [r, g, b] = parseHex(p.background)!;
    expect(b).toBeGreaterThan(r);
    expect(b).toBeGreaterThan(g);
  });

  it("koyu zeminde koyu yazı: zemin açılır", () => {
    const p = readablePair("#7a1f1f", "#101010");
    expect(p.color).toBe("#101010");
    expect(ratio(p)).toBeGreaterThanOrEqual(4.5);
  });

  it("iki renk birbirine çok yakınsa yazı siyah ya da beyaz olur", () => {
    const same = readablePair("#808080", "#808080");
    expect(same.background).toBe("#808080");
    expect(["#ffffff", "#0e141b", "#000000"]).toContain(same.color);
    expect(ratio(same)).toBeGreaterThanOrEqual(4.5);
    const yellow = readablePair("#ffe066", "#fff3b0");
    expect(ratio(yellow)).toBeGreaterThanOrEqual(4.5);
  });

  it("tanınmayan renk aynen döner; kısa yazım okunur", () => {
    expect(readablePair("rebeccapurple", "#fff")).toEqual({
      background: "rebeccapurple",
      color: "#fff",
    });
    expect(parseHex("#fa0")).toEqual([255, 170, 0]);
    expect(parseHex("yok")).toBeNull();
  });

  it("zemin korunacaksa (pembe forma trolü) yalnızca yazı değişir", () => {
    const r = readablePair("#ff69b4", "#ffffff", 4.5, "background");
    expect(r.background).toBe("#ff69b4");
    expect(r.color).not.toBe("#ffffff");
    expect(ratio(r)).toBeGreaterThanOrEqual(4.5);
  });

  it("her renk çiftinde sonuç en az 4,5 (örnek tarama)", () => {
    const steps = ["00", "55", "aa", "ff"];
    const colors = steps.flatMap((r) => steps.flatMap((g) => steps.map((b) => `#${r}${g}${b}`)));
    for (const bg of colors)
      for (const fg of colors) expect(ratio(readablePair(bg, fg))).toBeGreaterThanOrEqual(4.5);
  });
});

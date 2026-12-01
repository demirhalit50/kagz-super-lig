import { describe, expect, it } from "vitest";
import { Rng, cyrb128, hash32, hashUnit, hashUnit4 } from "./rng";

const take = (rng: Rng, n: number) => Array.from({ length: n }, () => rng.nextUint32());

describe("Rng", () => {
  it("aynı seed → aynı dizi", () => {
    expect(take(new Rng("abc"), 1000)).toEqual(take(new Rng("abc"), 1000));
  });

  it("farklı seed → farklı dizi", () => {
    expect(take(new Rng("abc"), 10)).not.toEqual(take(new Rng("abd"), 10));
  });

  it("bilinen değerler değişmez (regresyon)", () => {
    // Bu değerler değişirse eski maçlar yeniden oynatılamaz!
    expect(cyrb128("kagz")).toMatchInlineSnapshot(`
      [
        2119281654,
        3836253410,
        1731602782,
        451641,
      ]
    `);
    expect(take(new Rng("kagz"), 5)).toMatchInlineSnapshot(`
      [
        3507871507,
        3010823498,
        2672407974,
        86553978,
        639383867,
      ]
    `);
  });

  it("next() [0,1) aralığında ve yaklaşık tekdüze", () => {
    const rng = new Rng("uniform");
    const buckets = new Array(10).fill(0);
    const n = 100_000;
    for (let i = 0; i < n; i++) {
      const v = rng.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      buckets[Math.floor(v * 10)]++;
    }
    for (const b of buckets) expect(Math.abs(b - n / 10)).toBeLessThan(n * 0.01);
  });

  it("int() iki ucu da kapsar", () => {
    const rng = new Rng("int");
    const seen = new Set<number>();
    for (let i = 0; i < 1000; i++) seen.add(rng.int(1, 3));
    expect([...seen].sort()).toEqual([1, 2, 3]);
  });

  it("normal() ortalama ve sapma tutarlı", () => {
    const rng = new Rng("normal");
    const xs = Array.from({ length: 50_000 }, () => rng.normal(60, 12));
    const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
    const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length);
    expect(mean).toBeCloseTo(60, 0);
    expect(sd).toBeGreaterThan(11.5);
    expect(sd).toBeLessThan(12.5);
  });

  it("fork() deterministik ve ana akıştan bağımsız etiketli", () => {
    const a = new Rng("f").fork("x");
    const b = new Rng("f").fork("x");
    expect(take(a, 5)).toEqual(take(b, 5));
    expect(take(new Rng("f").fork("x"), 5)).not.toEqual(take(new Rng("f").fork("y"), 5));
  });

  it("weighted() ağırlıklara uyar", () => {
    const rng = new Rng("w");
    let a = 0;
    for (let i = 0; i < 10_000; i++) if (rng.weighted(["a", "b"], [3, 1]) === "a") a++;
    expect(a / 10_000).toBeGreaterThan(0.72);
    expect(a / 10_000).toBeLessThan(0.78);
  });

  it("hashUnit4, hashUnit ile aynı sonucu verir", () => {
    const cases: [number, number, number, number][] = [
      [1, 2, 3, 4],
      [123456789, 16, 1, 0],
      [-5, 32, 2, 1799],
    ];
    for (const [a, b, c, d] of cases) expect(hashUnit4(a, b, c, d)).toBe(hashUnit(a, b, c, d));
  });

  it("hash32 durumsuzdur", () => {
    expect(hash32(1, 2, 3)).toBe(hash32(1, 2, 3));
    expect(hash32(1, 2, 3)).not.toBe(hash32(1, 2, 4));
  });
});

import { Rng } from "@kagz/engine";
import { describe, expect, it } from "vitest";
import { assignWaves, nextWave, waveCount, waveEndsAt, waveOpensAt } from "./auction-waves";

const HOUR = 3_600_000;
const rules = { windowMs: 72 * HOUR, waveMs: 12 * HOUR };
const start = new Date("2027-01-10T12:00:00Z");
const at = (hours: number) => new Date(start.getTime() + hours * HOUR);

describe("dalga zamanlaması", () => {
  it("72 saatlik dönemde 12 saatte bir dalga: 6 dalga, sonuncusu dönemin bitişinde biter", () => {
    expect(waveCount(rules)).toBe(6);
    expect(waveOpensAt(start, 1, rules)).toEqual(start);
    expect(waveOpensAt(start, 6, rules)).toEqual(at(60));
    expect(waveEndsAt(waveOpensAt(start, 6, rules), rules)).toEqual(at(72));
    expect(waveCount({ windowMs: 72 * HOUR, waveMs: 72 * HOUR })).toBe(1);
    expect(waveCount({ windowMs: 12 * HOUR, waveMs: 72 * HOUR })).toBe(1);
  });

  it("konan oyuncu konduktan sonra açılan ilk dalgaya girer; son dalga açıldıktan sonra konmaz", () => {
    expect(nextWave(start, at(-100), rules)).toBe(1);
    expect(nextWave(start, at(-0.001), rules)).toBe(1);
    expect(nextWave(start, start, rules)).toBe(2);
    expect(nextWave(start, at(11.9), rules)).toBe(2);
    expect(nextWave(start, at(12), rules)).toBe(3);
    expect(nextWave(start, at(59.9), rules)).toBe(6);
    expect(nextWave(start, at(60), rules)).toBeNull();
    expect(nextWave(start, at(80), rules)).toBeNull();
  });
});

describe("havuzun dalgalara bölünmesi", () => {
  it("eşit sayıda ve her dalgada benzer güçte oyuncu; dağılım tohuma göre değişir", () => {
    const abilities = Array.from({ length: 30 }, (_, i) => 40 + i);
    const waves = assignWaves(abilities, 6, new Rng("a"));
    for (let w = 1; w <= 6; w++) {
      const mine = abilities.filter((_, i) => waves[i] === w);
      expect(mine).toHaveLength(5);
      // Her güç grubundan (6'lık) bir oyuncu: en güçlü 6'dan biri her dalgada.
      expect(mine.some((a) => a >= 64)).toBe(true);
      expect(mine.some((a) => a < 46)).toBe(true);
    }
    expect(assignWaves(abilities, 6, new Rng("b"))).not.toEqual(waves);
  });

  it("sayı tam bölünmezse dalgalar arasında en çok bir fark olur", () => {
    const waves = assignWaves(
      [50, 60, 70, 55, 65, 45, 52, 58, 61, 49, 66, 71, 40, 44],
      6,
      new Rng("c"),
    );
    const counts = [1, 2, 3, 4, 5, 6].map((w) => waves.filter((x) => x === w).length);
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
    expect(counts.reduce((s, n) => s + n, 0)).toBe(14);
    expect(assignWaves([], 6, new Rng("d"))).toEqual([]);
    expect(assignWaves([50, 60], 1, new Rng("e"))).toEqual([1, 1]);
  });
});

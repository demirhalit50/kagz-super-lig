import { Rng } from "@kagz/engine";
import { POSITIONS } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import {
  assignWaves,
  assignWavesByPosition,
  nextWave,
  poolPositions,
  waveCount,
  waveEndsAt,
  waveOf,
  waveOpensAt,
  wavesView,
} from "./auction-waves";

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

describe("mevkiye göre havuz (her dalgada her mevkiden en az 4, kışta 2)", () => {
  it("yaz: 12 mevki × 4 × 6 dalga = 288 oyuncu; her dalgada her mevkiden tam 4", () => {
    const positions = poolPositions(4, 6);
    expect(positions).toHaveLength(288);
    const rng = new Rng("mevki-dalga");
    const entries = positions.map((position) => ({ position, ability: rng.int(40, 80) }));
    // Serbest oyuncular sayının üstüne eklenir: bir dalgaya fazladan birer.
    entries.push({ position: "GK", ability: 70 }, { position: "ST", ability: 50 });
    const waves = assignWavesByPosition(entries, 6, rng);
    for (let wave = 1; wave <= 6; wave++) {
      for (const position of POSITIONS) {
        const n = entries.filter((e, i) => e.position === position && waves[i] === wave).length;
        expect(n).toBeGreaterThanOrEqual(4);
        expect(n).toBeLessThanOrEqual(position === "GK" || position === "ST" ? 5 : 4);
      }
    }
    expect(poolPositions(2, 6)).toHaveLength(144);
  });
});

describe("yanıttaki dalga durumu", () => {
  const window = (status: "scheduled" | "open" | "closed", closedEarlyAt: Date | null = null) => ({
    status,
    startsAt: start,
    closedEarlyAt,
  });

  it("açılmadan: dalga yok, sıradaki dalga dönemin açılışı", () => {
    expect(wavesView(window("scheduled"), rules, at(-5))).toEqual({
      total: 6,
      current: null,
      nextOpensAt: start.toISOString(),
    });
  });

  it("açıkken: son açılan dalga ve sıradakinin saati; son dalgadan sonra sıradaki yok", () => {
    expect(wavesView(window("open"), rules, at(13))).toEqual({
      total: 6,
      current: { number: 2, opensAt: at(12).toISOString(), endsAt: at(24).toISOString() },
      nextOpensAt: at(24).toISOString(),
    });
    expect(wavesView(window("open"), rules, at(65)).current?.number).toBe(6);
    expect(wavesView(window("open"), rules, at(65)).nextOpensAt).toBeNull();
    expect(wavesView(window("closed"), rules, at(80)).current?.number).toBe(6);
  });

  it("erken kapatılınca kapanıştan sonra dalga açılmaz, sıradaki yok", () => {
    const view = wavesView(window("open", at(30)), rules, at(50));
    expect(view.current?.number).toBe(3);
    expect(view.nextOpensAt).toBeNull();
  });

  it("oyuncunun dalgası açılışından", () => {
    expect(waveOf(start, start, rules)).toBe(1);
    expect(waveOf(start, at(60), rules)).toBe(6);
  });
});

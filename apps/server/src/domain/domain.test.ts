import { Rng, generatePlayer } from "@kagz/engine";
import { SECRET_PLAYER_FIELDS, type PlayerInternal } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { generateMatchSeed, hashSeed, verifySeed } from "./commit-reveal";
import { toEnginePlayer, toPublicPlayer } from "./players";
import { potentialRange } from "./potential";

const makePlayer = (i: number): PlayerInternal => ({
  ...generatePlayer(new Rng(`p${i}`), { position: "CM" }),
  id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
  clubId: null,
  shirtNumber: 8,
});

describe("gizli değer kuralı", () => {
  it("toPublicPlayer gizli alanları içermez", () => {
    for (let i = 0; i < 50; i++) {
      const pub = toPublicPlayer(makePlayer(i), 16);
      const json = JSON.stringify(pub);
      for (const secret of SECRET_PLAYER_FIELDS) {
        expect(json).not.toContain(`"${secret}"`);
      }
    }
  });

  it("motor girdisi gizli alanları içermez", () => {
    const json = JSON.stringify(toEnginePlayer(makePlayer(1)));
    for (const secret of SECRET_PLAYER_FIELDS) expect(json).not.toContain(`"${secret}"`);
  });
});

describe("potentialRange", () => {
  it("gerçek değeri her zaman içerir, sınırlar içinde kalır", () => {
    for (let i = 0; i < 2000; i++) {
      const potential = 30 + (i % 70);
      const currentAbility = Math.max(1, potential - (i % 25));
      const r = potentialRange({ playerId: `id-${i}`, potential, currentAbility }, 16);
      expect(r.min).toBeLessThanOrEqual(potential);
      expect(r.max).toBeGreaterThanOrEqual(potential);
      expect(r.min).toBeGreaterThanOrEqual(currentAbility);
      expect(r.max).toBeLessThanOrEqual(100);
    }
  });

  it("ortalanmaz: gerçek değerin aralıktaki yeri oyuncuya göre değişir", () => {
    const offsets = new Set<number>();
    for (let i = 0; i < 100; i++) {
      const r = potentialRange({ playerId: `x-${i}`, potential: 60, currentAbility: 30 }, 16);
      offsets.add(60 - r.min);
    }
    expect(offsets.size).toBeGreaterThan(5);
  });

  it("aynı oyuncu her istekte aynı aralığı görür", () => {
    const a = potentialRange({ playerId: "same", potential: 70, currentAbility: 50 }, 16);
    const b = potentialRange({ playerId: "same", potential: 70, currentAbility: 50 }, 16);
    expect(a).toEqual(b);
  });
});

describe("commit-reveal", () => {
  it("seed hash'i doğrulanır, başka seed doğrulanmaz", () => {
    const seed = generateMatchSeed();
    expect(seed).toMatch(/^[0-9a-f]{64}$/);
    const h = hashSeed(seed);
    expect(verifySeed(seed, h)).toBe(true);
    expect(verifySeed(generateMatchSeed(), h)).toBe(false);
  });
});

import { POSITIONS, type AttributeKey } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { POSITION_WEIGHTS, computeCurrentAbility } from "./ability";
import { ATTRIBUTE_GROUPS, generatePlayer } from "./generator";
import { Rng } from "./rng";

const KEEPER_KEYS = ATTRIBUTE_GROUPS.goalkeeping as readonly string[];
const ALL_KEYS = Object.values(ATTRIBUTE_GROUPS).flat() as readonly string[];

describe("MY ağırlıkları (GAME_DESIGN › MY ağırlıkları)", () => {
  it("her mevkide 7–10 geçerli özellik; ağırlıklar 1–6, toplam 23–25", () => {
    for (const position of POSITIONS) {
      const weights = POSITION_WEIGHTS[position];
      const keys = Object.keys(weights);
      expect(keys.length, position).toBeGreaterThanOrEqual(7);
      expect(keys.length, position).toBeLessThanOrEqual(10);
      for (const key of keys) {
        expect(ALL_KEYS, `${position} ${key}`).toContain(key);
        const w = weights[key as AttributeKey]!;
        expect(Number.isInteger(w) && w >= 1 && w <= 6, `${position} ${key}`).toBe(true);
      }
      const total = Object.values(weights).reduce((s, w) => s + w, 0);
      expect(total, position).toBeGreaterThanOrEqual(23);
      expect(total, position).toBeLessThanOrEqual(25);
    }
  });

  it("kalecilik özellikleri yalnızca kalecide; sağ ve sol mevkiler aynı", () => {
    for (const position of POSITIONS) {
      const keeperKeys = Object.keys(POSITION_WEIGHTS[position]).filter((k) =>
        KEEPER_KEYS.includes(k),
      );
      if (position === "GK") expect(keeperKeys).toHaveLength(KEEPER_KEYS.length);
      else expect(keeperKeys, position).toEqual([]);
    }
    expect(POSITION_WEIGHTS.LB).toEqual(POSITION_WEIGHTS.RB);
    expect(POSITION_WEIGHTS.LM).toEqual(POSITION_WEIGHTS.RM);
    expect(POSITION_WEIGHTS.LW).toEqual(POSITION_WEIGHTS.RW);
  });

  it("ölçümde maça etkisi çıkmayan özellikler tabloda yok", () => {
    // Orta sahada kondisyon (otomatik değişiklik etkisini siler), stoperde ve forvette orta,
    // kalecide pas: 2026-12 ölçümünde etkisi gürültüden ayrışmadı.
    expect(POSITION_WEIGHTS.CM.stamina).toBeUndefined();
    expect(POSITION_WEIGHTS.LM.stamina).toBeUndefined();
    expect(POSITION_WEIGHTS.CB.crossing).toBeUndefined();
    expect(POSITION_WEIGHTS.GK.passing).toBeUndefined();
  });

  it("üretilen oyuncunun MY'si özelliklerinden hesaplanır; tablodaki özellikleri diğerlerinden yüksek", () => {
    for (const position of POSITIONS) {
      const rng = new Rng(`ability:${position}`);
      let weighted = 0;
      let other = 0;
      const n = 40;
      for (let i = 0; i < n; i++) {
        const p = generatePlayer(rng, { position, age: 26 });
        expect(p.currentAbility).toBe(computeCurrentAbility(p.attributes, position));
        const flat = {
          ...p.attributes.technical,
          ...p.attributes.mental,
          ...p.attributes.physical,
        };
        const keys = Object.keys(flat) as (keyof typeof flat)[];
        const inTable = keys.filter((k) => POSITION_WEIGHTS[position][k]);
        const rest = keys.filter((k) => !POSITION_WEIGHTS[position][k]);
        const avg = (ks: typeof keys) => ks.reduce((sum, k) => sum + flat[k], 0) / ks.length;
        weighted += avg(inTable);
        other += avg(rest);
      }
      expect(weighted / n, position).toBeGreaterThan(other / n + 1.5);
    }
  });
});

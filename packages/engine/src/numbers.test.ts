import { FORMATIONS, type Formation } from "@kagz/shared";
import { afterEach, describe, expect, it } from "vitest";
import { computeCurrentAbility } from "./ability";
import { autoPickTactic } from "./lineup";
import { MODEL } from "./model";
import { numbersOdds, numbersRatio, numbersRatios } from "./numbers";
import { simulateMatch } from "./simulate";
import { makeBalancedTeams, relabel } from "./test-helpers";
import type { EngineTeam } from "./types";
import type { Zone } from "./zones";

/** Denemeler için `MODEL.numbers`'ın yazılabilir görünümü (her testten sonra geri alınır). */
const N = MODEL.numbers as unknown as Record<keyof typeof MODEL.numbers, number>;
const saved = { ...N };
afterEach(() => {
  Object.assign(N, saved);
});

const BOX: Zone = { band: 4, lane: 1 };
const LEFT_WING_BOX: Zone = { band: 4, lane: 0 };

describe("formasyonda sayı üstünlüğü (motor 0.44.0)", () => {
  it("iki takım da 4-4-2 oynarsa her bölgede çarpan 1", () => {
    for (const band of [0, 1, 2, 3, 4] as const)
      for (const lane of [0, 1, 2] as const) {
        const z: Zone = { band, lane };
        expect(numbersRatio("4-4-2", "4-4-2", z)).toBeCloseTo(1, 12);
        expect(numbersOdds("4-4-2", "4-4-2", z, 1)).toBe(1);
      }
  });

  it("yalnızca son üçte birde etkili; taktik gücü 0 iken etki yok", () => {
    for (const a of FORMATIONS)
      for (const d of FORMATIONS) {
        for (const band of [0, 1, 2] as const)
          expect(numbersOdds(a, d, { band, lane: 0 }, 1)).toBe(1);
        expect(numbersOdds(a, d, BOX, 0)).toBe(1);
      }
  });

  it("beşli savunma ceza sahasında ve önünde topun gerisinde kalabalık", () => {
    for (const five of ["5-3-2", "5-4-1"] as const) {
      expect(numbersRatios("4-4-2", five, BOX).defence).toBeGreaterThan(1.15);
      expect(numbersRatios("4-4-2", five, LEFT_WING_BOX).defence).toBeGreaterThan(1.1);
      expect(numbersRatios("4-4-2", five, { band: 3, lane: 1 }).defence).toBeGreaterThan(1.15);
    }
    // Üçlü savunmanın kanat arkası boş.
    for (const three of ["3-5-2", "3-4-3"] as const)
      expect(numbersRatios("4-4-2", three, LEFT_WING_BOX).defence).toBeLessThan(0.9);
  });

  it("4-3-3 ve 3-4-3 son üçte bire kanattan, 4-3-1-2 ortadan kalabalık gelir; 5-4-1 az adam taşır", () => {
    expect(numbersRatios("4-3-3", "4-4-2", LEFT_WING_BOX).attack).toBeGreaterThan(1.3);
    expect(numbersRatios("3-4-3", "4-4-2", { band: 3, lane: 2 }).attack).toBeGreaterThan(1.3);
    expect(numbersRatios("4-3-1-2", "4-4-2", { band: 3, lane: 1 }).attack).toBeGreaterThan(1.1);
    expect(numbersRatios("4-3-1-2", "4-4-2", { band: 3, lane: 0 }).attack).toBeLessThan(1);
    expect(numbersRatios("5-4-1", "4-4-2", BOX).attack).toBeLessThan(0.7);
  });

  it("çarpan hücum oranı^(hücum × güç) / savunma oranı^(savunma × güç)", () => {
    N.attack = 0.5;
    N.defence = 1.5;
    const r = numbersRatios("4-3-3", "5-3-2", LEFT_WING_BOX);
    expect(numbersOdds("4-3-3", "5-3-2", LEFT_WING_BOX, 1)).toBeCloseTo(
      r.attack ** 0.5 / r.defence ** 1.5,
      12,
    );
    expect(numbersOdds("4-3-3", "5-3-2", LEFT_WING_BOX, 0.5)).toBeCloseTo(
      r.attack ** 0.25 / r.defence ** 0.75,
      12,
    );
    expect(numbersRatio("4-3-3", "5-3-2", LEFT_WING_BOX)).toBeCloseTo(r.attack / r.defence, 12);
    N.attack = 0;
    N.defence = 0;
    expect(numbersOdds("4-3-3", "5-3-2", LEFT_WING_BOX, 1)).toBe(1);
  });

  it("motor 0.54.0 ağırlıkları: beşli savunma ve kanattan kalabalık gelen hücum ölçülü etki eder", () => {
    // Ağırlıklar 0.52.0'dakinin yarısı (hücum 0,1, savunma 0,5): beşli savunma ceza sahasında
    // rakibin başarı oranını ~%11 düşürür (önce ~%21), 4-3-3 kanattan ~%7 artırır (önce ~%14).
    const five = numbersOdds("4-4-2", "5-3-2", BOX, 1);
    expect(five).toBeGreaterThan(0.86);
    expect(five).toBeLessThan(0.93);
    const wing = numbersOdds("4-3-3", "4-4-2", LEFT_WING_BOX, 1);
    expect(wing).toBeGreaterThan(1.03);
    expect(wing).toBeLessThan(1.1);
  });

  it("maçta: beşli savunma daha az pozisyon verir, 5-4-1 daha az pozisyon üretir", () => {
    // Aynı kadro ve tohumlar, kural açık ve kapalı. Motor 0.44.0'da 400 maçta: 5-3-2'nin 4-4-2'ye
    // karşı yediği xG 1,26 → 1,08; 5-4-1'in 4-3-3'e karşı ürettiği xG 1,21 → 1,05. Motor 0.54.0'da
    // ağırlıklar yarıya indi; 300 maçta 1,27 → 1,17 ve 1,20 → 1,13. 0.61.0'da
    // 1200 maçta fark 0,10 (0.60.0'da 0,13); 300 maçta hata payı eşiği geçiyordu.
    const base = makeBalancedTeams("counters", 12)[5]!;
    const shaped = (id: string, f: Formation): EngineTeam => {
      const t = relabel(base, id, id);
      const picked = autoPickTactic(
        t.players.map((p) => ({
          id: p.id,
          position: p.position,
          currentAbility: computeCurrentAbility(p.attributes, p.position),
        })),
        f,
        t.tactic.instructions,
      );
      return { ...t, tactic: { ...t.tactic, ...picked } };
    };
    /** `a`nın bakışından maç başı [üretilen, yenen] xG (ev/deplasman dönüşümlü). */
    const xgOf = (a: EngineTeam, b: EngineTeam, n: number): [number, number] => {
      let f = 0;
      let g = 0;
      for (let i = 0; i < n; i++) {
        const home = i % 2 === 0;
        const r = simulateMatch(home ? a : b, home ? b : a, `nb:${i}`, { recordFrames: false });
        f += home ? r.stats.xg.home : r.stats.xg.away;
        g += home ? r.stats.xg.away : r.stats.xg.home;
      }
      return [f / n, g / n];
    };
    const onOff = (a: EngineTeam, b: EngineTeam, n: number) => {
      const on = xgOf(a, b, n);
      N.attack = 0;
      N.defence = 0;
      const off = xgOf(a, b, n);
      Object.assign(N, saved);
      return { on, off };
    };
    const five = onOff(shaped("bes", "5-3-2"), shaped("dort", "4-4-2"), 1200);
    expect(five.on[1]).toBeLessThan(five.off[1] - 0.06);
    const lone = onOff(shaped("tek", "5-4-1"), shaped("uc", "4-3-3"), 1200);
    expect(lone.on[0]).toBeLessThan(lone.off[0] - 0.04);
  });

  it("yoğunluk tablosu şekil sayıları değişince yeniden hesaplanır", () => {
    const attack = numbersRatios("4-3-3", "4-4-2", LEFT_WING_BOX).attack;
    const defence = numbersRatios("4-4-2", "5-3-2", BOX).defence;
    N.spread = 0.3;
    N.lateral = 0.4;
    expect(numbersRatios("4-3-3", "4-4-2", LEFT_WING_BOX).attack).not.toBeCloseTo(attack, 6);
    expect(numbersRatios("4-4-2", "5-3-2", BOX).defence).not.toBeCloseTo(defence, 6);
    Object.assign(N, saved);
    expect(numbersRatios("4-3-3", "4-4-2", LEFT_WING_BOX).attack).toBeCloseTo(attack, 12);
    expect(numbersRatios("4-4-2", "5-3-2", BOX).defence).toBeCloseTo(defence, 12);
  });
});

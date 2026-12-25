import type { AttributeKey, Attributes, TeamInstructions } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { drainPerMinute } from "./condition";
import { blockDepth, effectivePressing, tempoBlockEffect, tempoBreakChance } from "./counters";
import { MODEL } from "./model";
import { simulateMatch } from "./simulate";
import { makeBalancedTeams, relabel } from "./test-helpers";
import type { EnginePlayer, EngineTeam, MatchResult } from "./types";

/**
 * Tempo kimliği (GAME_DESIGN › Taktiklerin birbirini kesmesi › Tempo; kullanıcı kararı, 2026-12-18;
 * motor 0.45.0): yüksek tempo presi kırar ama alçak bloğa çarpar ve kondisyonu bitirir; düşük tempo
 * alçak bloğu sabırla açar ve kondisyonu korur ama preste top kaptırır.
 */

const attrs = (over: Partial<Record<AttributeKey, number>> = {}): Attributes => {
  const a: Attributes = {
    technical: {
      passing: 10,
      shooting: 10,
      dribbling: 10,
      crossing: 10,
      firstTouch: 10,
      heading: 10,
      tackling: 10,
    },
    mental: { vision: 10, positioning: 10, decisions: 10, composure: 10, workRate: 10 },
    physical: { pace: 10, stamina: 10, strength: 10, agility: 10 },
    goalkeeping: { reflexes: 13, gkPositioning: 13, handling: 13, rushingOut: 13 },
  };
  for (const [key, v] of Object.entries(over) as [AttributeKey, number][]) {
    for (const group of Object.values(a) as Record<string, number>[])
      if (key in group) group[key] = v;
  }
  return a;
};

const B3: TeamInstructions = {
  mentality: 3,
  pressing: 3,
  defensiveLine: 3,
  tempo: 3,
  width: 3,
  passingStyle: 3,
};
const ins = (over: Partial<TeamInstructions> = {}) => ({ ...B3, ...over });

describe("tempo: saf fonksiyonlar", () => {
  it("yüksek tempo presi zayıflatır, düşük tempo güçlendirir; dengeli tempo ve güç 0 etkisiz", () => {
    const base = effectivePressing(5, attrs(), B3, 100, 1);
    expect(effectivePressing(5, attrs(), ins({ tempo: 3 }), 100, 1)).toBe(base);
    expect(effectivePressing(5, attrs(), ins({ tempo: 5 }), 100, 1)).toBeLessThan(base);
    expect(effectivePressing(5, attrs(), ins({ tempo: 1 }), 100, 1)).toBeGreaterThan(base);
    expect(effectivePressing(5, attrs(), ins({ tempo: 5 }), 100, 0)).toBe(5);
    // Dengeli ya da düşük pres tempodan etkilenmez.
    expect(effectivePressing(3, attrs(), ins({ tempo: 1 }), 100, 1)).toBe(3);
    expect(effectivePressing(2, attrs(), ins({ tempo: 5 }), 100, 1)).toBe(2);
  });

  it("blok derinliği: hat ve anlayış dengenin altındaysa 0–1", () => {
    expect(blockDepth(3, 3)).toBe(0);
    expect(blockDepth(5, 5)).toBe(0);
    expect(blockDepth(1, 1)).toBe(1);
    expect(blockDepth(1, 3)).toBe(0.5);
    expect(blockDepth(3, 1)).toBe(0.5);
    expect(blockDepth(1, 2)).toBe(0.75);
    // Önde oynayan anlayış derin hattı dengeler.
    expect(blockDepth(1, 5)).toBe(0);
  });

  it("alçak bloğa karşı son üçte birde düşük tempo kazanır, yüksek tempo kaybeder", () => {
    expect(tempoBlockEffect(1, 1, 1, 3, 1)).toBeGreaterThan(1);
    expect(tempoBlockEffect(1, 1, 1, 4, 1)).toBeGreaterThan(1);
    expect(tempoBlockEffect(5, 1, 1, 3, 1)).toBeLessThan(1);
    // Derin blok daha güçlü etki.
    expect(tempoBlockEffect(1, 1, 1, 3, 1)).toBeGreaterThan(tempoBlockEffect(1, 1, 3, 3, 1));
    // Son üçte birin dışı, dengeli tempo, derinde olmayan rakip ve güç 0 etkisiz.
    expect(tempoBlockEffect(1, 1, 1, 2, 1)).toBe(1);
    expect(tempoBlockEffect(3, 1, 1, 3, 1)).toBe(1);
    expect(tempoBlockEffect(1, 3, 3, 3, 1)).toBe(1);
    expect(tempoBlockEffect(5, 5, 4, 4, 1)).toBe(1);
    expect(tempoBlockEffect(1, 1, 1, 3, 0)).toBe(1);
  });

  it("presi kıran tempo: yalnızca tempo ve pres dengenin üstündeyse, ikisiyle büyür", () => {
    expect(tempoBreakChance(0, 2, 1)).toBe(0);
    expect(tempoBreakChance(2, 0, 1)).toBe(0);
    expect(tempoBreakChance(-2, 2, 1)).toBe(0);
    expect(tempoBreakChance(2, -1, 1)).toBe(0);
    expect(tempoBreakChance(2, 2, 0)).toBe(0);
    expect(tempoBreakChance(1, 1, 1)).toBeGreaterThan(0);
    expect(tempoBreakChance(2, 2, 1)).toBeGreaterThan(tempoBreakChance(1, 2, 1));
    expect(tempoBreakChance(2, 2, 1)).toBeGreaterThan(tempoBreakChance(2, 1, 1));
    expect(tempoBreakChance(2, 2, 1)).toBeCloseTo(MODEL.counters.tempoBreak * 4);
  });

  it("kondisyon: yüksek tempo kaybı hızlandırır, düşük tempo yavaşlatır; kaleci etkilenmez", () => {
    const p: EnginePlayer = {
      id: "p",
      name: "Oyuncu",
      shirtNumber: 8,
      position: "CM",
      age: 25,
      attributes: attrs(),
    };
    const base = drainPerMinute(p, false, 3);
    expect(drainPerMinute(p, false, 3, undefined, 3)).toBe(base);
    expect(drainPerMinute(p, false, 3, undefined, 5)).toBeGreaterThan(base);
    expect(drainPerMinute(p, false, 3, undefined, 1)).toBeLessThan(base);
    expect(drainPerMinute(p, true, 3, undefined, 5)).toBe(drainPerMinute(p, true, 3));
  });
});

describe("tempo: maç düzeyinde", () => {
  const base = makeBalancedTeams("tempo", 12)[5]!;
  const team = (id: string, over: Partial<TeamInstructions>): EngineTeam => {
    const t = relabel(base, id, id);
    return { ...t, tactic: { ...t.tactic, instructions: { ...B3, ...over } } };
  };
  const play = (a: EngineTeam, b: EngineTeam, label: string, n: number, s = 1): MatchResult[] =>
    Array.from({ length: n }, (_, i) =>
      i % 2 === 0
        ? simulateMatch(a, b, `tp:${label}:${i}`, { recordFrames: false, tacticStrength: s })
        : simulateMatch(b, a, `tp:${label}:${i}`, { recordFrames: false, tacticStrength: s }),
    );
  /** `a`nın bakışından maç başı xG farkı (ev/deplasman dönüşümlü). */
  const xgDiffOf = (rs: MatchResult[]) =>
    rs.reduce((sum, r, i) => {
      const [f, g] =
        i % 2 === 0 ? [r.stats.xg.home, r.stats.xg.away] : [r.stats.xg.away, r.stats.xg.home];
      return sum + f - g;
    }, 0) / rs.length;
  /** `a`nın oyuncularının maçı bitirdiği ortalama kondisyon. */
  const endConditionOf = (rs: MatchResult[]) =>
    rs.reduce((sum, r, i) => {
      const own = Object.values(i % 2 === 0 ? r.finalCondition.home : r.finalCondition.away);
      return sum + own.reduce((s, v) => s + v, 0) / own.length;
    }, 0) / rs.length;

  // Eşikler motor 0.45.0'daki ölçümün yarısı kadar (aşağıdaki yorumlar); güç 0 kuralları kapatır.
  it("yüksek tempo yoğun prese karşı güç 1'de güç 0'dan daha iyi oynar", () => {
    const fast = team("fast", { tempo: 5 });
    const press = team("press", { pressing: 5 });
    const on = xgDiffOf(play(fast, press, "fast-press", 300, 1));
    const off = xgDiffOf(play(fast, press, "fast-press", 300, 0));
    expect(on).toBeGreaterThan(off + 0.05);
  });

  it("düşük tempo alçak bloğa karşı güç 1'de güç 0'dan daha iyi, yüksek tempo daha kötü oynar", () => {
    const block = team("block", { defensiveLine: 1, mentality: 1, pressing: 2 });
    const slow = team("slow", { tempo: 1 });
    const fast = team("fast", { tempo: 5 });
    // Etki 2000 maçta +0,11 ± 0,02 (0.58.0). 700 maçta hata ±0,04 olduğundan aynı etki eşiğin
    // altına düşebiliyordu; eşik aynı, maç sayısı arttı (hızlı tempoda da, 0.61.0).
    const slowOn = xgDiffOf(play(slow, block, "slow-block", 2000, 1));
    const slowOff = xgDiffOf(play(slow, block, "slow-block", 2000, 0));
    const fastOn = xgDiffOf(play(fast, block, "fast-block", 1500, 1));
    const fastOff = xgDiffOf(play(fast, block, "fast-block", 1500, 0));
    expect(slowOn).toBeGreaterThan(slowOff + 0.05);
    expect(fastOn).toBeLessThan(fastOff - 0.05);
  }, 900_000);

  it("düşük tempolu takım maçı daha dinç bitirir", () => {
    const opponent = team("opp", {});
    const slow = endConditionOf(play(team("slow", { tempo: 1 }), opponent, "cond", 60));
    const fast = endConditionOf(play(team("fast", { tempo: 5 }), opponent, "cond", 60));
    expect(slow).toBeGreaterThan(fast + 2);
  });
});

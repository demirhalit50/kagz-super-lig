import { Rng, autoPickTactic, computeCurrentAbility, generateSquad } from "@kagz/engine";
import type { MatchInput } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { counterfactual } from "./match-fixing-simulation";

function team(seed: string): MatchInput["home"] {
  const players = generateSquad(new Rng(seed)).map((p, i) => ({
    id: `${seed}${i}`,
    name: `Oyuncu ${i}`,
    shirtNumber: i + 1,
    position: p.position,
    age: p.age,
    attributes: p.attributes,
    condition: 100,
  }));
  const tactic = autoPickTactic(
    players.map((p) => ({
      id: p.id,
      position: p.position,
      currentAbility: computeCurrentAbility(p.attributes, p.position),
      attributes: p.attributes,
    })),
  );
  return { players, tactic };
}

/** Kaleye saha oyuncusu, en pasif taktik. */
function sabotage(t: MatchInput["home"]): MatchInput["home"] {
  const used = new Set(t.tactic.lineup.map((s) => s.playerId));
  const outfield = t.players.find((p) => p.position !== "GK" && !used.has(p.id))!;
  return {
    ...t,
    tactic: {
      ...t.tactic,
      lineup: t.tactic.lineup.map((s) => (s.slot === 0 ? { ...s, playerId: outfield.id } : s)),
      bench: t.tactic.bench.filter((id) => id !== outfield.id),
      instructions: { ...t.tactic.instructions, mentality: 1, pressing: 1 },
    },
  };
}

describe("karşı-olgu simülasyonu", () => {
  const input = { config: {}, home: sabotage(team("ev")), away: team("dep") } as MatchInput;

  it("deterministik; sabote edilen dizilimin kazanma ihtimali en iyi dizilimden düşük", async () => {
    // Az maçta kayıp oranları eşit çıkabiliyordu (0.48.0'da 12 maçta 3/12 ve 3/12, 0.51.0'da 30 maçta
    // 7/30 ve 7/30): 60 maçta 0.51.0'da %37 ve %18.
    const a = await counterfactual(input, "home", "tohum", 60, 80);
    const b = await counterfactual(input, "home", "tohum", 60, 80);
    expect(a).toEqual(b);
    for (const s of [a.played, a.best]) expect(s.win + s.draw + s.loss).toBeCloseTo(1);
    expect(a.best.win).toBeGreaterThan(a.played.win);
    expect(a.best.loss).toBeLessThan(a.played.loss);
  });
});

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
    // 12 maçta kayıp oranları eşit çıkabiliyordu (motor 0.47.0'da 3/12 ve 3/12): 30 maç.
    const a = await counterfactual(input, "home", "tohum", 30, 80);
    const b = await counterfactual(input, "home", "tohum", 30, 80);
    expect(a).toEqual(b);
    for (const s of [a.played, a.best]) expect(s.win + s.draw + s.loss).toBeCloseTo(1);
    expect(a.best.win).toBeGreaterThan(a.played.win);
    expect(a.best.loss).toBeLessThan(a.played.loss);
  });
});

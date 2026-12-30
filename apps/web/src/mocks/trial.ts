import {
  Rng,
  generateBalancedSquads,
  autoPickTactic,
  simulateMatch,
  type EngineTeam,
} from "@kagz/engine";

// İki sentetik kadro ve sabit tohum. Lig, kullanıcı ve fikstür verisi okunmaz.
export function trialMatch() {
  const squads = generateBalancedSquads(new Rng("kagz-tv-squads-01"), 2);
  function team(i: number, name: string): EngineTeam {
    const players = squads[i]!.map((p, j) => ({
      id: "trial-" + i + "-" + j,
      name: p.firstName + " " + p.lastName,
      shirtNumber: j + 1,
      position: p.position,
      age: p.age,
      attributes: p.attributes,
      currentAbility: p.currentAbility,
    }));
    return { meta: { id: "trial-" + i, name }, players, tactic: autoPickTactic(players) };
  }
  return simulateMatch(team(0, "Boğaz FK"), team(1, "Anadolu SK"), "kagz-tv-match-01", {
    substitutions: true,
  });
}

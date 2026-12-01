import type { Formation, TeamInstructions } from "@kagz/shared";
import { generateBalancedSquads, squadOfStrength, type GeneratedPlayer } from "./generator";

export { squadOfStrength };
import { autoPickTactic } from "./lineup";
import { Rng } from "./rng";
import type { EnginePlayer, EngineTeam } from "./types";

/** Üretilmiş oyuncuları motor girdisine çevirir. */
export function toEngineTeam(
  squad: GeneratedPlayer[],
  idPrefix: string,
  options: { formation?: Formation; instructions?: TeamInstructions; name?: string } = {},
): EngineTeam {
  const players: EnginePlayer[] = squad.map((p, i) => ({
    id: `${idPrefix}-p${i}`,
    name: `${p.firstName} ${p.lastName}`,
    shirtNumber: i + 1,
    position: p.position,
    age: p.age,
    attributes: p.attributes,
  }));
  const tactic = autoPickTactic(
    squad.map((p, i) => ({
      id: players[i]!.id,
      position: p.position,
      currentAbility: p.currentAbility,
    })),
    options.formation ?? "4-4-2",
    options.instructions,
  );
  return {
    meta: { id: idPrefix, name: options.name ?? idPrefix, owner: null },
    players,
    tactic,
  };
}

/** Testler ve CLI için güçleri dengelenmiş takımlar. */
export function makeBalancedTeams(seed: string, count: number): EngineTeam[] {
  const squads = generateBalancedSquads(new Rng(seed), count);
  return squads.map((s, i) => toEngineTeam(s, `club${i + 1}`));
}

/** Bir takımın kimliğini (meta + oyuncu id/isimleri) yeniden etiketler; özellikler aynı kalır. */
export function relabel(team: EngineTeam, newPrefix: string, newName: string): EngineTeam {
  const idMap = new Map(team.players.map((p, i) => [p.id, `${newPrefix}-x${i}`]));
  return {
    meta: { id: newPrefix, name: newName, owner: `owner-of-${newPrefix}` },
    players: team.players.map((p, i) => ({
      ...p,
      id: idMap.get(p.id)!,
      name: `Oyuncu ${newPrefix} ${i}`,
    })),
    tactic: {
      ...team.tactic,
      lineup: team.tactic.lineup.map((s) => ({ ...s, playerId: idMap.get(s.playerId)! })),
      bench: team.tactic.bench.map((id) => idMap.get(id)!),
    },
  };
}

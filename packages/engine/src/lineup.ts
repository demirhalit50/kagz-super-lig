import type { Formation, Position, Tactic, TeamInstructions } from "@kagz/shared";
import { FORMATION_SLOTS } from "./formations";

const DEFAULT_INSTRUCTIONS: TeamInstructions = {
  mentality: 3,
  pressing: 3,
  defensiveLine: 3,
  tempo: 3,
  width: 3,
  passingStyle: 3,
};

const GROUP: Record<Position, "GK" | "DEF" | "MID" | "WIDE" | "FWD"> = {
  GK: "GK",
  CB: "DEF",
  LB: "DEF",
  RB: "DEF",
  DM: "MID",
  CM: "MID",
  AM: "MID",
  LM: "WIDE",
  RM: "WIDE",
  LW: "WIDE",
  RW: "WIDE",
  ST: "FWD",
};

/** Bir oyuncunun bir yuvaya uygunluk cezası (0 = tam uygun). */
export function positionPenalty(player: Position, slot: Position): number {
  if (player === slot) return 0;
  if (player === "GK" || slot === "GK") return 1000;
  const a = GROUP[player];
  const b = GROUP[slot];
  if (a === b) return 6;
  if ((a === "WIDE" && b === "FWD") || (a === "FWD" && b === "WIDE")) return 12;
  if ((a === "MID" && b === "WIDE") || (a === "WIDE" && b === "MID")) return 12;
  return 25;
}

interface PickablePlayer {
  id: string;
  position: Position;
  currentAbility: number;
}

/**
 * Kayıtlı taktiği olmayan takımlar için otomatik taktik: her yuvaya en uygun oyuncu.
 * Yalnızca sunucu ve mock'lar kullanır; simulateMatch her zaman açık bir taktik alır.
 * Kimlikten bağımsız: eşitlikte oyuncu listesi sırası belirleyicidir, id değil.
 */
export function autoPickTactic(
  players: readonly PickablePlayer[],
  formation: Formation = "4-4-2",
  instructions: TeamInstructions = DEFAULT_INSTRUCTIONS,
): Tactic {
  const slots = FORMATION_SLOTS[formation];
  const used = new Set<number>();
  // Önce kaleci, sonra diğer yuvalar sırayla.
  const lineup = slots.map((slot, slotIndex) => {
    let best = -1;
    let bestScore = -Infinity;
    players.forEach((p, i) => {
      if (used.has(i)) return;
      const score = p.currentAbility - positionPenalty(p.position, slot.position);
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    });
    if (best < 0) throw new Error("Dizilim için yeterli oyuncu yok (en az 11 gerekli)");
    used.add(best);
    return { slot: slotIndex, playerId: players[best]!.id, role: slot.role };
  });
  const bench = players
    .map((p, i) => ({ p, i }))
    .filter(({ i }) => !used.has(i))
    .sort((a, b) => b.p.currentAbility - a.p.currentAbility)
    .slice(0, 7)
    .map(({ p }) => p.id);
  return { formation, lineup, bench, instructions };
}

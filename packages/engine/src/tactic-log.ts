import type { LineupSlot } from "@kagz/shared";
import type { MatchContext } from "./context";
import { FORMATION_SLOTS } from "./formations";
import type { TeamState } from "./team";
import type { TacticSnapshot } from "./types";

/**
 * Taktik geçmişi (`MatchResult.tactics`; yalnızca bilgi, maçı etkilemez). Takımın taktiği
 * değişebilen her yerde (başlama vuruşu, senaryo, canlı emir, oyuncu değişikliği, kırmızı kart)
 * `noteTactic` çağrılır; önceki kayıtla aynıysa yazılmaz.
 */

/** Takımın şu anki hali: sahadaki oyuncular (atılanlar hariç) yuva sırasıyla. */
export function tacticSnapshot(team: TeamState, t: number): TacticSnapshot {
  const layout = FORMATION_SLOTS[team.formation];
  const lineup: LineupSlot[] = [];
  team.players.forEach((p, i) => {
    if (team.sentOffAt[i] !== Infinity) return;
    const slot = layout.indexOf(team.slots[i]!);
    lineup.push({ playerId: p.id, slot: slot >= 0 ? slot : i, role: team.roles[i]! });
  });
  lineup.sort((a, b) => a.slot - b.slot);
  return {
    t: Math.round(t * 10) / 10,
    side: team.side,
    formation: team.formation,
    instructions: { ...team.ins },
    lineup,
  };
}

const sameSnapshot = (a: TacticSnapshot, b: TacticSnapshot) =>
  a.formation === b.formation &&
  JSON.stringify(a.instructions) === JSON.stringify(b.instructions) &&
  JSON.stringify(a.lineup) === JSON.stringify(b.lineup);

/** Takımın taktiği değiştiyse geçmişe yazar. */
export function noteTactic(c: MatchContext, team: TeamState): void {
  const now = tacticSnapshot(team, c.t);
  for (let i = c.tactics.length - 1; i >= 0; i--) {
    const last = c.tactics[i]!;
    if (last.side !== team.side) continue;
    if (sameSnapshot(last, now)) return;
    break;
  }
  c.tactics.push(now);
}

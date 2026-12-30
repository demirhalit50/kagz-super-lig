import type { MatchEvent } from "@kagz/shared";
import { scorerCheer, type Cheer } from "./cheer";

// Yalnızca bu golden önceki olaylar. Canlı ve tamamlanmış kayıtta aynı seçim.
export function goalReaction(events: readonly MatchEvent[], index: number): Cheer {
  const goal = events[index];
  if (!goal?.side || goal.type !== "goal") return "fists";
  let margin = 0,
    personal = 0,
    total = 0;
  for (let i = 0; i < index; i++) {
    const e = events[i]!;
    if (e.type !== "goal" || !e.side) continue;
    total++;
    margin += e.side === goal.side ? 1 : -1;
    if (
      goal.playerId &&
      e.side === goal.side &&
      e.playerId === goal.playerId &&
      events[i - 1]?.type !== "ownGoal"
    )
      personal++;
  }
  const own = events[index - 1]?.type === "ownGoal";
  if (margin < -1) return "rally";
  if (own) return "clap";
  if (goal.minute >= 85 && margin === 0) return "surge";
  if (goal.minute >= 85 && margin === -1) return "rally";
  if (personal === 2) return "salute";
  if (margin === -1) return "crest";

  if (personal === 1) return "salute";
  let id = 0;
  for (const ch of goal.playerId ?? "") id = (id * 31 + ch.charCodeAt(0)) >>> 0;
  if (!total) return (["sky", "fists", "wings", "ears"] as const)[id % 4]!;
  const pick = (id + total + goal.seq) % 9;
  return pick === 6 ? "crest" : pick === 7 ? "wings" : pick === 8 ? "salute" : scorerCheer(pick);
}

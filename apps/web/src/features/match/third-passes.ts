import type { MatchEvent } from "@kagz/shared";
const final = (e: MatchEvent) =>
  e.side != null && e.zone != null && e.zone % 3 === (e.side === "home" ? 2 : 0);
const open = (e: MatchEvent) => ["pass", "dribble", "cross", "longBall"].includes(e.type);
function completed(p: MatchEvent, q: MatchEvent) {
  return (
    p.type === "pass" &&
    p.zone != null &&
    !!p.targetPlayerId &&
    p.targetPlayerId === q.playerId &&
    p.side === q.side &&
    final(q) &&
    (open(q) || q.type === "shot")
  );
}
// Görüntülenen kısa kesit ile şut öncesindeki tam zincir farklı olabilir.
export function thirdPasses(list: readonly MatchEvent[]) {
  let entries = 0,
    inside = 0;
  for (let i = 0; i < list.length - 1; i++) {
    const p = list[i]!,
      q = list[i + 1]!;
    if (!completed(p, q)) continue;
    if (final(p)) inside++;
    else entries++;
  }
  return { entries, inside };
}
export function shotChain(events: readonly MatchEvent[], index: number) {
  const shot = events[index];
  let total = 0,
    unbroken = 0;
  if (!shot || shot.type !== "shot") return { total, unbroken };
  for (let j = index - 1; j >= 0; j--) {
    const p = events[j]!,
      q = events[j + 1]!;
    if (p.side !== shot.side || !final(p) || !open(p)) break;
    if (completed(p, q)) {
      total++;
      if (index - j === unbroken + 1) unbroken++;
    }
  }
  return { total, unbroken };
}

import type { TeamInstructions, Position } from "@kagz/shared";
import { corridor, type Point } from "./pitch-reading";

export type Participant = { id: number; role: Position; x: number; y: number; free: boolean };
export type Move = {
  id: number;
  x: number;
  y: number;
  kind: "draw" | "fill" | "outside" | "inside" | "third" | "switch";
  marker?: number;
};
const distance = (p: Participant, x: number, y: number) => Math.hypot(p.x - x, p.y - y);
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(n, b));

// Hücum yönünde metre. Yalnızca çıkmış pasın hedefi ve o andaki oyuncular.
export function organize(
  team: Participant[],
  def: Participant[],
  x: number,
  y: number,
  wall: boolean,
  mode: TeamInstructions["fullBackRuns"],
  short: boolean,
) {
  const moves: Move[] = [];
  if (x < 32 || x > 85) return moves;
  const rivals: Point[] = def.map((p) => [p.x, p.y]);
  const side = y < 34 ? -1 : 1;
  const wide = Math.abs(y - 34) > 13;
  function offer(
    kind: Move["kind"],
    roles: Position[],
    gx: number,
    gy: number,
    limit: number,
    half = 0,
    marker?: number,
  ) {
    gx = clamp(gx, 18, 89);
    gy = clamp(gy, 3, 65);
    if (Math.hypot(gx - x, gy - y) < 5 || moves.some((m) => Math.hypot(m.x - gx, m.y - gy) < 6))
      return;
    const route = corridor([x, y], [gx, gy], rivals);
    if (kind !== "draw" && kind !== "fill" && (route.room < 2.6 || route.lane < 1.25)) return;
    let chosen: Participant | undefined,
      best = limit;
    for (const p of team) {
      const gap = distance(p, gx, gy);
      if (
        !p.free ||
        !roles.includes(p.role) ||
        (p.y - 34) * half < 0 ||
        gap >= best ||
        moves.some((m) => m.id === p.id)
      )
        continue;
      if (
        team.some(
          (q) =>
            q !== p &&
            !(kind === "fill" && moves.some((m) => m.kind === "draw" && m.id === q.id)) &&
            distance(q, gx, gy) < 3.5,
        )
      )
        continue;
      chosen = p;
      best = gap;
    }
    if (chosen) moves.push({ id: chosen.id, x: gx, y: gy, kind, marker });
    return chosen;
  }
  const mids: Position[] = ["CM", "AM", "LM", "RM"];
  if (wall) {
    const preferred = y > 34 ? -1 : 1;
    for (const sign of [preferred, -preferred]) {
      if (offer("third", [...mids, "ST", "LW", "RW"], x + (short ? 7 : 11), y + sign * 9, 16))
        break;
    }
  }
  if (wide && mode !== "stay") {
    const inside = mode === "underlap" || (mode === "balanced" && Math.abs(y - 34) > 24);
    const back = offer(
      inside ? "inside" : "outside",
      ["LB", "RB"],
      x + 6,
      34 + side * (inside ? 15 : 30),
      mode === "balanced" ? 17 : 23,
      side,
    );
    if (back)
      offer(
        inside ? "outside" : "inside",
        ["LM", "RM", "LW", "RW"],
        x + 9,
        34 + side * (inside ? 29 : 10),
        16,
        side,
      );
  }
  if (x > 46 && !wall) {
    for (const p of team) {
      if (!p.free || p.role !== "ST" || p.x < x + 3 || p.x > x + 24 || Math.abs(p.y - 34) > 14)
        continue;
      const cb = def.find((d) => d.role === "CB" && distance(d, p.x, p.y) < 6);
      if (!cb) continue;
      const sign = p.y > 34 ? 1 : -1;
      const draw = offer("draw", [p.role], p.x - 4, p.y + sign * 6, 8, sign, cb.id);
      if (draw !== p) {
        if (draw) moves.pop();
        continue;
      }
      // Boşalan yarı koridoru yalnız savunmacı gerçekten çıkarsa kullan.
      if (offer("fill", mids, p.x - 1, p.y - sign * 3, 17, 0, cb.id)) break;
      moves.pop();
    }
  }
  if (def.filter((d) => distance(d, x, y) < 11).length >= 2 && Math.abs(y - 34) > 6)
    offer(
      "switch",
      ["LM", "RM", "LW", "RW", "LB", "RB"],
      x + (short ? -3 : 4),
      34 - side * 25,
      19,
      -side,
    );
  return moves;
}
export function canFill(age: number, nearest: number, strikerGap: number) {
  return age >= 0.55 && nearest > 3.2 && strikerGap > 5;
}
// Bölgeler kesiştiğinde daha yakın komşuya devret, eşitlikte markajı koru.
export function handoffCost(gap: number, drift: number, holding: boolean) {
  return gap + drift * 15 - (holding ? (drift > 0.17 ? 0.8 : 3.4) : 0);
}

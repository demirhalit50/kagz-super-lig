// node scripts/check-offside.mjs MATCH.json ...   (simulateMatch outputs)
import { readFileSync } from "node:fs";
import { basename } from "node:path";
function audit({ events, lineups }) {
  const rosters = { home: new Map(), away: new Map() };
  for (const side of ["home", "away"])
    for (const p of lineups[side]) rosters[side].set(p.playerId, p.slot);
  const results = [];
  for (const [i, e] of events.entries()) {
    if (!e.side) continue;
    const roster = rosters[e.side];
    if (e.type === "substitution") {
      const slot = roster.get(e.targetPlayerId);
      roster.delete(e.targetPlayerId);
      if (slot != null) roster.set(e.playerId, slot);
    }
    if (e.type === "redCard") roster.delete(e.playerId);
    if (e.type !== "offside") continue;
    const p = events[i - 1],
      f = p?.snapshot,
      slot = roster.get(e.playerId);
    const row = { t: e.t, side: e.side, pass: p?.type, gap: null };
    results.push(row);
    if (!f || slot == null || p.side !== e.side || !["pass", "longBall"].includes(p.type)) continue;
    const other = e.side === "home" ? "away" : "home",
      dir = e.side === "home" ? 1 : -1;
    const xs = Array.from(rosters[other].values(), (j) => f[other][j * 2])
      .filter((x) => Number.isFinite(x) && x >= 0 && x <= 1050)
      .sort((a, b) => dir * (b - a));
    const x = f[e.side][slot * 2];
    if (xs.length < 2 || !(x >= 0 && x <= 1050) || !Number.isFinite(f.ball[0])) continue;
    row.gap = (dir * x - Math.max(dir * 525, dir * xs[1], dir * f.ball[0])) / 10;
  }
  return results;
}
for (const file of process.argv.slice(2)) {
  const rows = audit(JSON.parse(readFileSync(file, "utf8")));
  console.log(JSON.stringify({ file: basename(file), rows }));
}

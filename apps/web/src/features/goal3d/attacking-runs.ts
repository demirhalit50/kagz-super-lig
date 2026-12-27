import { PITCH_WIDTH as W, type MatchEvent } from "@kagz/shared";

// Savunulan kaleye uzaklık x. Birimler dm, süre saniye.
export type Attacker = { j: number; x: number; y: number; gap: number; role: string; id: string };
type Lane =
  | "wall"
  | "third"
  | "overlap"
  | "underlap"
  | "cut"
  | "late"
  | "drop"
  | "reset"
  | "switch"
  | "support";
type Run = { player: Attacker; x: number; y: number; lane: Lane };
const mid = W / 2;
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(n, b));
const backs = ["LB", "RB", "LWB", "RWB"],
  wide = ["LM", "RM", "LW", "RW"],
  central = ["CM", "AM", "DM"],
  strikers = ["ST", "CF"];
const distance = (a: { x: number; y: number }, x: number, y: number) =>
  Math.hypot(a.x - x, a.y - y);

// Pas çizgisinin ortasındaki rakip de alıcının omzundaki kadar önemli.
function clearance(bx: number, by: number, x: number, y: number, rivals: Attacker[]) {
  const dx = x - bx,
    dy = y - by,
    den = Math.max(1, dx * dx + dy * dy);
  let space = 90;
  for (const d of rivals) {
    const u = clamp(((d.x - bx) * dx + (d.y - by) * dy) / den, 0.3, 1);
    space = Math.min(space, distance(d, bx + dx * u, by + dy * u) + 12 * (1 - u));
  }
  return space;
}

export function openWing(bx: number, by: number, rivals: Attacker[]) {
  if (bx < 205 || bx > 550 || Math.abs(by - mid) > 122) return 0;
  const left = clearance(bx, by, bx - 65, mid - 238, rivals);
  const right = clearance(bx, by, bx - 65, mid + 238, rivals);
  if (Math.max(left, right) < 40 || Math.abs(left - right) < 22) return 0;
  return left > right ? -1 : 1;
}

// Kayıttaki pasörü ve alıcıyı yerinden oynatmadan kalan koşuları paylaş.
// Gelecekteki pası bilmez. Önceki bağlantı ve mevcut savunma şekli yeterli.
export function attackingRuns(
  team: Attacker[],
  rivals: Attacker[],
  bx: number,
  by: number,
  line: number,
  event: MatchEvent,
  previous: MatchEvent | undefined,
  elapsed: number,
) {
  const result: Run[] = [];
  if (
    !event.side ||
    bx < 65 ||
    bx > 510 ||
    elapsed < 0 ||
    elapsed > 6 ||
    (event.type !== "pass" && event.type !== "dribble")
  )
    return result;
  const linked =
    previous?.type === "pass" &&
    previous.side === event.side &&
    previous.targetPlayerId === event.playerId &&
    !!event.playerId &&
    event.t - previous.t < 7;
  const wall = linked && previous.playerId === event.targetPlayerId;
  const flank = Math.abs(by - mid) > 122;
  const switchTo = openWing(bx, by, rivals);
  const wing = Math.sign(by - mid) || switchTo || 1;
  const crowd = rivals.filter(
    (d) => d.x < bx + 40 && d.x > bx - 175 && Math.abs(d.y - by) < 112,
  ).length;
  const available = team.filter(
    (p) =>
      p.role !== "CB" &&
      p.id !== event.playerId &&
      p.id !== event.targetPlayerId &&
      p.gap > 42 &&
      p.gap < 340 &&
      p.x > 42,
  );
  const offer = (
    lane: Lane,
    roles: string[],
    tx: number,
    ty: number,
    limit: number,
    half = 0,
    preferred?: string | null,
  ) => {
    let best: Run | undefined,
      score = -Infinity;
    for (const p of available) {
      if (!roles.includes(p.role) || half * (p.y - mid) < 0 || distance(p, tx, ty) > 205) continue;
      const dx = Math.max(Math.min(p.x, line), tx) - p.x;
      const dy = clamp(ty, 30, W - 30) - p.y;
      const k = Math.min(
        1,
        limit / Math.max(1, Math.hypot(dx, dy)),
        ((p.gap - 38) * 0.8) / Math.max(1, Math.hypot(dx, dy)),
      );
      const x = p.x + k * dx,
        y = p.y + k * dy;
      if (
        Math.hypot(x - bx, y - by) < 52 ||
        result.some((q) => distance(q, x, y) < 62) ||
        team.some((q) => q !== p && distance(q, x, y) < 35)
      )
        continue;
      const room = clearance(bx, by, x, y, rivals);
      if (room < 16 || rivals.some((d) => distance(d, x, y) < 25)) continue;
      const value = room * 0.55 - distance(p, tx, ty) + (p.id === preferred ? 54 : 0);
      if (value > score) {
        best = { player: p, x, y, lane };
        score = value;
      }
    }
    if (best) {
      result.push(best);
      available.splice(available.indexOf(best.player), 1);
    }
  };
  if (flank) {
    // Çizgideki kanadın içinden, içe kat edenin dışından geç.
    const touchline = Math.abs(by - mid) > 230;
    offer(
      touchline ? "underlap" : "overlap",
      backs,
      bx - 68,
      mid + wing * (touchline ? 168 : 286),
      79,
      wing,
    );
    offer("cut", wide, bx - 83, mid + wing * 99, 73, wing);
  } else if (switchTo) {
    offer("switch", [...wide, ...backs], bx - 38, mid + switchTo * 258, 82, switchTo);
  }
  if (crowd >= 3) {
    offer("reset", central, bx + 95, clamp(by - wing * 88, 60, W - 60), 71);
    offer("drop", strikers, bx - 32, by - wing * 70, 61);
  } else if (linked) {
    // A-B-A dönüşünde başka bir oyuncu içeri sızar. A-B-C'de A duvar olur.
    offer(
      wall ? "third" : "wall",
      ["AM", "CM", "CF", "ST", ...wide],
      Math.max(86, bx - (wall ? 92 : -52)),
      by - wing * (wall ? 96 : 82),
      75,
      0,
      wall ? undefined : previous.playerId,
    );
    if (!flank && bx > 215) offer("drop", strikers, bx - 63, by + wing * 64, 52);
  }
  if (bx < 285 && elapsed > 0.65)
    offer(
      "late",
      ["CM", "AM"],
      Math.max(144, bx - 62),
      mid + wing * 32,
      70 * clamp((elapsed - 0.65) / 1.2, 0, 1),
    );
  if ((flank || linked) && crowd < 3)
    offer("support", central, bx + 82, by + (flank ? -wing : wing) * 86, 72);
  return result;
}

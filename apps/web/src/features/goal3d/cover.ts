import {
  PITCH_LENGTH as L,
  PITCH_WIDTH as W,
  type MatchEvent,
  type MatchLineups,
  type PositionFrame,
  type Side,
} from "@kagz/shared";
import { eventCountAt, lineupsAt, sentOffIds } from "../match/replay";

// Kayıt birimi dm. Yalnızca topsuz koşuların güzergâhı değişir. Temas, top, kaleci,
// duran top dizilişi ve maç olayları kayıttaki konumlarını korur.
const OPEN = new Set(["pass", "dribble", "cross", "longBall", "interception", "tackle"]);
const MID = W / 2;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
type Runner = { j: number; x: number; y: number; gap: number; role: string };
const back = (p: Runner) => ["CB", "LB", "RB", "LWB", "RWB"].includes(p.role);
const centre = (p: Runner) => p.role === "CB" || p.role === "DM";

// Kaleye uzaklık x, enine konum y. İki takım için de x=0 savunulan kale.
function targets(
  f: PositionFrame,
  attack: Side,
  lineup: MatchLineups,
  removed: ReadonlySet<string>,
) {
  const defend = attack === "home" ? "away" : "home";
  const sign = defend === "home" ? 1 : -1;
  const depth = (x: number) => (sign === 1 ? x : L - x);
  const bx = depth(f.ball[0]),
    by = f.ball[1];
  const delta = { home: new Float64Array(22), away: new Float64Array(22) };
  const team = (side: Side) => {
    const list: Runner[] = [];
    for (const p of lineup[side]) {
      if (!p.slot || removed.has(p.playerId)) continue;
      const j = p.slot * 2;
      const x = depth(f[side][j]!),
        y = f[side][j + 1]!;
      if (!(x > 0 && x < L && y > 0 && y < W)) continue;
      list.push({ j, x, y, gap: Math.hypot(x - bx, y - by), role: p.position });
    }
    return list;
  };
  const defenders = team(defend),
    attackers = team(attack);
  const shift = (side: Side, p: Runner, x: number, y: number, limit: number) => {
    const dx = x - p.x,
      dy = y - p.y;
    const k = Math.min(1, limit / Math.max(1, Math.hypot(dx, dy)));
    delta[side][p.j] = sign * dx * k;
    delta[side][p.j + 1] = dy * k;
  };

  // Hücumda iki stoperin birden ileri sürüklenmesini önle. Bek bindirmesini
  // kesmeden, merkezdeki ikilinin arasını daraltıp birini daha derinde tut.
  const weight = clamp((650 - bx) / 200, 0, 1);
  const pair = attackers
    .filter((p) => p.role === "CB")
    .sort((a, b) => b.x - a.x)
    .slice(0, 2);
  if (pair.length === 2) {
    const far = Math.abs(pair[0]!.y - by) > Math.abs(pair[1]!.y - by) ? pair[0] : pair[1];
    const mid = MID + (by - MID) * 0.16;
    for (const p of pair) {
      const y = clamp(p.y, mid - 92, mid + 92);
      const x = Math.max(p.x, Math.min(615, bx + 210) + (p === far ? 32 : 0));
      shift(attack, p, x, y, weight * 36);
    }
  }
  if (!weight || defenders.length < 3) return delta;

  // Birinci oyuncu baskıya gider. İkinciyi topa olan mesafeye göre değil,
  // presin arkasındaki iç koridora ne kadar çabuk yetişeceğine göre seç.
  defenders.sort((a, b) => a.gap - b.gap);
  const press = defenders[0]!;
  const wide = clamp(Math.abs(by - MID) / 240, 0, 1);
  const cx = Math.max(32, bx - clamp(bx * 0.29, 32, 72));
  const cy = by + (MID - by) * (0.28 + 0.17 * wide);
  const cost = (p: Runner) =>
    Math.hypot(cx - p.x, cy - p.y) +
    0.55 * Math.max(0, p.x - bx) -
    (centre(p) ? 20 : back(p) ? 10 : 0);
  const candidates = defenders
    .slice(1)
    .filter((p) => p.gap > 22 && (back(p) || centre(p) || p.role === "CM"));
  // Arkadan yetişmeye çalışan presçi artık top ile kale arasında değilse
  // önündeki en yakın bek/stoper karşılar. Son adamı tek başına öne çekme.
  const goalSide = candidates.filter((p) => p.x < bx && back(p));
  const step =
    goalSide.length >= 2 && (press.x > bx + 12 || press.gap > 90)
      ? goalSide
          .filter((p) => p.gap < 210 && Math.abs(p.y - by) < 95)
          .sort((a, b) => a.gap - b.gap)[0]
      : undefined;
  if (step) {
    const support = clamp((press.gap - 18) / 42, 0, 1);
    shift(defend, step, Math.max(24, bx - 40), by + (MID - by) * 0.08, weight * support * 68);
  }
  const cover = candidates.filter((p) => p !== step).sort((a, b) => cost(a) - cost(b))[0];
  if (!cover) return delta;
  // Geriye kaçan stoperi kademeye çıkarmak için son hattı bozma.
  shift(defend, cover, Math.min(cx, cover.x + 18), cy, weight * 62);

  // Ceza alanına girenleri kale tarafından karşıla. En derin koşu öncelikli,
  // her koşucuya en fazla bir markajcı. Ters bek uzak direğe, ön libero yayı kapatır.
  const assigned = new Set([press, cover]);
  if (step) assigned.add(step);
  const runners = attackers
    .filter((p) => p.gap > 35 && p.x < Math.min(400, bx + 110) && Math.abs(p.y - MID) < 190)
    .sort((a, b) => a.x - b.x);
  for (const runner of runners) {
    let best: Runner | undefined;
    let distance = 145;
    for (const p of candidates) {
      if (assigned.has(p)) continue;
      const d = Math.hypot(p.x - runner.x, p.y - runner.y);
      if (d < distance) {
        best = p;
        distance = d;
      }
    }
    if (!best) continue;
    assigned.add(best);
    shift(
      defend,
      best,
      Math.max(24, runner.x - 20),
      runner.y + (MID - runner.y) * 0.12,
      weight * 44,
    );
  }
  for (const p of candidates) {
    if (assigned.has(p)) continue;
    const weakSide = (p.y - MID) * (by - MID) < 0;
    if (back(p)) {
      const spread = weakSide ? 135 - 60 * wide : 165 + 50 * wide;
      const y = clamp(p.y, MID - spread, MID + spread);
      shift(defend, p, Math.min(p.x, Math.max(46, cx - 18)), y, weight * (weakSide ? 50 : 36));
    } else if (p.role === "DM") {
      shift(defend, p, Math.min(p.x, Math.max(166, bx + 28)), MID + (by - MID) * 0.2, weight * 38);
    }
  }
  return delta;
}

const sides = ["home", "away"] as const;
// Aynı saniye penceresi geri sarıldığında ve kameralar değiştiğinde aynı yolu verir.
// 0,5 saniyelik örneklere yayılmış geçiş, rol değişince ani yön değişimini bastırır.
export function planCover(
  events: MatchEvent[],
  initial: MatchLineups | null,
  frames: PositionFrame[],
  interval: number,
  second: number,
) {
  const unchanged = (f: PositionFrame) => f;
  if (!initial || !events.length || interval !== 0.5 || !frames.length) return unchanged;
  const start = Math.max(0, second * 2 - 4),
    end = Math.min(frames.length - 1, second * 2 + 6);
  const path = new Map<number, ReturnType<typeof targets>>();
  let cursor = 0;
  let players = initial;
  let removed: ReadonlySet<string> = new Set();
  for (let i = start; i <= end; i++) {
    const f = frames[i]!;
    const count = eventCountAt(events, f.t);
    if (count !== cursor) {
      players = lineupsAt(initial, events, count)!;
      removed = sentOffIds(events, count);
      cursor = count;
    }
    const event = events[count - 1];
    if (
      !event?.side ||
      !OPEN.has(event.type) ||
      f.ball[0] <= 0 ||
      f.ball[0] >= L ||
      f.ball[1] <= 0 ||
      f.ball[1] >= W
    )
      continue;
    path.set(i, targets(f, event.side, players, removed));
  }
  if (!path.size) return unchanged;
  const samples = [second * 2, second * 2 + 1, second * 2 + 2].map((i) => {
    const out = { home: new Float64Array(22), away: new Float64Array(22) };
    for (const side of sides)
      for (let j = 2; j < 22; j += 2) {
        let dx = 0,
          dy = 0,
          limit = Infinity;
        for (let n = -4; n <= 4; n++) {
          const f = frames[i + n],
            d = path.get(i + n);
          // Temastan önce ham yola dön. Topu alacak, ikili mücadeleye girecek
          // veya oyundan çıkacak futbolcuyu topun yanından çekme.
          const gap = f && d ? Math.hypot(f[side][j]! - f.ball[0], f[side][j + 1]! - f.ball[1]) : 0;
          limit = Math.min(limit, Math.max(0, gap - 27) * 0.6 + Math.max(0, Math.abs(n) - 1) * 14);
          // Sprintte şekli düzeltmek için oyuncuya ikinci bir depar ekleme.
          const next = frames[i + n + 1];
          if (f && next && n < 4) {
            const step = Math.hypot(
              next[side][j]! - f[side][j]!,
              next[side][j + 1]! - f[side][j + 1]!,
            );
            const lead = Math.max(0, n, -n - 1);
            limit = Math.min(limit, Math.max(0, 38 - step) * 2.6 + lead * 10);
          }
          if (!d) continue;
          const weight = (5 - Math.abs(n)) / 25;
          dx += d[side][j]! * weight;
          dy += d[side][j + 1]! * weight;
        }
        const k = Math.min(1, limit / Math.max(1, Math.hypot(dx, dy)));
        out[side][j] = dx * k;
        out[side][j + 1] = dy * k;
      }
    return out;
  });
  return (f: PositionFrame, t: number, swapped: boolean) => {
    const u = clamp((t - second) * 2, 0, 2),
      i = Math.min(1, Math.floor(u)),
      k = u - i;
    const view = { ...f, home: f.home.slice(), away: f.away.slice() };
    for (const side of sides)
      for (let j = 2; j < 22; j += 2) {
        const x = f[side][j]!,
          y = f[side][j + 1]!;
        if (!(x > 0 && x < L && y > 0 && y < W)) continue;
        const clearance = clamp((Math.hypot(x - f.ball[0], y - f.ball[1]) - 22) / 15, 0, 1);
        const shift = (index: number) =>
          clearance *
          ((1 - k) * samples[i]![side][index]! + k * samples[i + 1]![side][index]!) *
          (swapped ? -1 : 1);
        view[side][j] = clamp(x + shift(j), 0, L);
        view[side][j + 1] = clamp(y + shift(j + 1), 0, W);
      }
    return view;
  };
}

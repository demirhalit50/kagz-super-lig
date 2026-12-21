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
  recovery: number,
) {
  const defend = attack === "home" ? "away" : "home";
  const sign = defend === "home" ? 1 : -1;
  const depth = (x: number) => (sign === 1 ? x : L - x);
  const bx = depth(f.ball[0]),
    by = f.ball[1];
  const delta = {
    home: new Float64Array(22),
    away: new Float64Array(22),
    active: { home: 0, away: 0 },
  };
  const team = (side: Side) => {
    const list: Runner[] = [];
    for (const p of lineup[side]) {
      if (!p.slot || removed.has(p.playerId)) continue;
      const j = p.slot * 2;
      const x = depth(f[side][j]!),
        y = f[side][j + 1]!;
      if (!(x > 0 && x < L && y > 0 && y < W)) continue;
      delta.active[side] |= 1 << j;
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
  // Son adamın arkasına yapay koşu çizme. Koşu yolunda hem ilk karşılayanı
  // hem de aynı cebe yönelen takım arkadaşını hesaba kat.
  if (defenders.length < 3) return delta;
  const line = defenders
    .filter(back)
    .map((p) => p.x)
    .sort((a, b) => a - b);
  const onside = Math.min(bx, Math.max(0, (line[0] ?? bx) + 12), L / 2);
  const options = attackers.filter(
    (p) => !back(p) && p.role !== "DM" && p.gap > 38 && p.gap < 340 && p.x > 60 && p.x < bx + 225,
  );
  const reserved: [number, number][] = [];
  for (const p of options.sort((a, b) => a.x - b.x)) {
    const wideRole = ["LW", "RW", "LM", "RM"].includes(p.role);
    const advance = p.x >= bx ? 50 : p.role === "CM" ? 22 : 36;
    const forward = Math.min(p.x, Math.max(onside, p.x - advance));
    let targetX = forward;
    let best = -Infinity,
      lane = p.y;
    for (const x of [forward, p.x])
      for (const offset of [0, -46, 46]) {
        const y = clamp(p.y + offset, 29, W - 29);
        let space = 95,
          marker = 100;
        for (const d of defenders) {
          marker = Math.min(marker, Math.hypot(d.x - x, d.y - y));
          const u = clamp(
            ((d.x - bx) * (x - bx) + (d.y - by) * (y - by)) /
              Math.max(1, (x - bx) ** 2 + (y - by) ** 2),
            0.25,
            1,
          );
          space = Math.min(
            space,
            Math.hypot(x - d.x, y - d.y),
            19 + Math.hypot(bx + u * (x - bx) - d.x, by + u * (y - by) - d.y),
          );
        }
        for (const q of attackers)
          if (q !== p) space = Math.min(space, Math.hypot(q.x - x, q.y - y) * 0.75);
        for (const [rx, ry] of reserved) space = Math.min(space, Math.hypot(rx - x, ry - y) * 0.55);
        const width = Math.abs(y - MID);
        const score =
          space +
          1.35 * Math.min(61, marker) -
          Math.abs(offset) * 0.08 +
          (p.x - x) * (p.x >= bx ? 0.75 : 0.28) +
          (wideRole && bx > 235 ? width * 0.11 : -width * 0.055);
        if (score > best) {
          best = score;
          lane = y;
          targetX = x;
        }
      }
    reserved.push([targetX, lane]);
    shift(attack, p, targetX, lane, Math.min(52, Math.max(0, (p.gap - 38) * 0.65)));
  }
  const anchor = line[Math.floor((line.length - 1) / 2)];
  const press = defenders.sort((a, b) => a.gap - b.gap)[0]!;
  // Presçi topa giderken diğerleri aynı hat üzerinde kayar. Son çizgiyi
  // öne zorlamak yerine önce ileride kalanları o çizgiye döndür.
  for (const p of defenders) {
    if (p === press) continue;
    const tuck = recovery * (p.x > bx - 45 ? 1 : 0.4);
    let x = p.x - tuck * (p.role === "ST" ? 16 : 50);
    if (back(p) && anchor !== undefined && line.length >= 3) {
      x = Math.min(x, anchor + 19);
      if (
        p.x < anchor - 40 &&
        bx > anchor + 125 &&
        !attackers.some((a) => a.x < p.x + 55 && Math.abs(a.y - p.y) < 90)
      )
        x = Math.min(anchor - 24, p.x + 14);
    }
    const y = p.y + tuck * (MID - p.y) * 0.21;
    shift(defend, p, x, y, 26 + 28 * tuck);
  }
  if (!weight) return delta;

  // Birinci oyuncu baskıya gider. İkinciyi topa olan mesafeye göre değil,
  // presin arkasındaki iç koridora ne kadar çabuk yetişeceğine göre seç.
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
      const retreat = Math.min(p.x + sign * delta[defend][p.j]!, Math.max(46, cx - 18));
      shift(defend, p, retreat, y, Math.max(26, weight * (weakSide ? 50 : 36), recovery * 48));
    } else if (p.role === "DM") {
      shift(defend, p, Math.min(p.x, Math.max(166, bx + 28)), MID + (by - MID) * 0.2, weight * 38);
    }
  }
  return delta;
}

// Topsuz koşucunun rakibin içinden geçip son anda seken düz rotası
// yerine boş omzuna doğru yay çiz. Koşuyu savunma arkasına uzatma.
// Buradaki dm cinsinden ek pay aşağıda aynı süre ve temas sınırlarından geçer.
function curveRuns(
  prev: PositionFrame,
  f: PositionFrame,
  next: PositionFrame,
  attack: Side,
  shape: ReturnType<typeof targets>,
) {
  const other = attack === "home" ? "away" : "home";
  for (const side of sides) {
    const opp = side === attack ? other : attack;
    for (let j = 2; j < 22; j += 2) {
      if (!(shape.active[side] & (1 << j))) continue;
      const x = f[side][j]!,
        z = f[side][j + 1]!;
      const vx = next[side][j]! - x,
        vz = next[side][j + 1]! - z;
      const ux = x - prev[side][j]!,
        uz = z - prev[side][j + 1]!;
      const speed = Math.hypot(vx, vz);
      if (!(speed > 6 && speed < 43 && Math.hypot(ux, uz) < 43)) continue;
      const free = clamp((Math.hypot(f.ball[0] - x, f.ball[1] - z) - 31) / 34, 0, 1);
      if (!free) continue;
      // Dönüşte köşeyi yumuşat, duruş ve kalkışta geri salınım yaratma.
      const bend = clamp((ux * vz - uz * vx) / speed, -17, 17) * 0.34;
      let room = 0;
      for (let k = 2; k < 22; k += 2) {
        if (!(shape.active[opp] & (1 << k))) continue;
        const dx = f[opp][k]! - x,
          dz = f[opp][k + 1]! - z;
        const along = (dx * vx + dz * vz) / speed;
        if (along < 0 || along > 52) continue;
        const across = (dz * vx - dx * vz) / speed;
        if (Math.abs(across) > 21) continue;
        const width = (21 - Math.abs(across)) * (1 - Math.abs(along - 19) / 34);
        const sign =
          Math.abs(across) > 1
            ? Math.sign(across)
            : Math.sign((f.ball[1] - z) * vx - (f.ball[0] - x) * vz);
        room -= sign * width;
      }
      const swing =
        free *
        clamp((speed - 6) / 9, 0, 1) *
        clamp(bend + room * (side === attack ? 0.88 : 0.38), -14, 14);
      const dx = (-vz / speed) * swing;
      shape[side][j] =
        shape[side][j]! + (side !== attack || (side === "home" ? dx < 0 : dx > 0) ? dx : 0);
      shape[side][j + 1] = shape[side][j + 1]! + (vx / speed) * swing;
    }
  }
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
    // Aynı zaman damgasındaki top kapma ve pas tek geçiştir. Duran
    // topun ardından önceki hücumun geri koşusunu taşımayız.
    let recovery = 0;
    for (let k = count - 2; k >= 0; k--) {
      const prev = events[k]!;
      const change = events[k + 1]!.t;
      if (f.t - change > 5 || !OPEN.has(prev.type)) break;
      if (prev.side && prev.side !== event.side) {
        recovery = clamp((f.t - change) / 0.65, 0, 1) * clamp((5 - (f.t - change)) / 2, 0, 1);
        break;
      }
    }
    const shape = targets(f, event.side, players, removed, recovery);
    const next = frames[i + 1],
      prior = frames[i - 1];
    if (prior && next) curveRuns(prior, f, next, event.side, shape);
    path.set(i, shape);
  }
  if (!path.size) return unchanged;
  const samples = [second * 2, second * 2 + 1, second * 2 + 2].map((i) => {
    const out = { home: new Float64Array(22), away: new Float64Array(22) };
    for (const side of sides) {
      const active = path.get(i)?.active[side] ?? 0;
      const limits = new Float64Array(22);
      for (let j = 2; j < 22; j += 2) {
        if (!(active & (1 << j))) continue;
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
        limits[j] = limit;
        const k = Math.min(1, limit / Math.max(1, Math.hypot(dx, dy)));
        out[side][j] = dx * k;
        out[side][j + 1] = dy * k;
      }
      const f = frames[i];
      if (f && active) separate(f, side, out[side], limits, active, frames[i + 1]);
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

// Aynı takımda kesişen iki koşu için yana adım. Rakip temasına, kaleciye,
// hızlı koşulara veya topa dokunmak üzere olan oyuncuya alan açtırma.
function separate(
  f: PositionFrame,
  side: Side,
  shift: Float64Array,
  limits: Float64Array,
  active: number,
  next?: PositionFrame,
) {
  const xy = f[side];
  const valid = (j: number) => (active & (1 << j)) !== 0;
  const room = (j: number) => clamp(limits[j]! - Math.hypot(shift[j]!, shift[j + 1]!), 0, 11);
  for (let a = 2; a < 22; a += 2) {
    if (!valid(a)) continue;
    for (let b = a + 2; b < 22; b += 2) {
      if (!valid(b)) continue;
      const dx = xy[a]! + shift[a]! - xy[b]! - shift[b]!;
      const dy = xy[a + 1]! + shift[a + 1]! - xy[b + 1]! - shift[b + 1]!;
      if (Math.abs(dx) > 43 || Math.abs(dy) > 43) continue;
      const vx = next ? next[side][a]! - next[side][b]! - xy[a]! + xy[b]! : 0;
      const vy = next ? next[side][a + 1]! - next[side][b + 1]! - xy[a + 1]! + xy[b + 1]! : 0;
      const t = clamp(-(dx * vx + dy * vy) / Math.max(1, vx * vx + vy * vy), 0, 0.75);
      let x = dx + t * vx,
        y = dy + t * vy;
      const distance = Math.hypot(x, y);
      const need = Math.min(20 - distance, (44 - Math.hypot(dx, dy)) * 0.55);
      const ra = room(a),
        rb = room(b);
      if (need <= 0 || ra + rb === 0) continue;
      if (distance < 1) {
        x = -vy;
        y = vx || (side === "home" ? 1 : -1);
      }
      const k = Math.min(1, need / (ra + rb)) / Math.max(1, Math.hypot(x, y));
      shift[a] = shift[a]! + x * k * ra;
      shift[a + 1] = shift[a + 1]! + y * k * ra;
      shift[b] = shift[b]! - x * k * rb;
      shift[b + 1] = shift[b + 1]! - y * k * rb;
    }
  }
}

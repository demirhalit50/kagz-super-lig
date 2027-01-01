import { PITCH_LENGTH, PITCH_WIDTH, type PositionFrame, type Side } from "@kagz/shared";
import type { Track } from "./play-track";
import { shotSeed } from "./shot-kinds";

/**
 * Top sürme ve omuz mücadelesi (Burak, 2027-01-01: "sadece dümdüz olmayan dribling opsiyonları,
 * fiziksel mücadele"). Kayıtta topu taşıyan iki nokta arasında düz koşar. Burada koşunun içine yön
 * değiştirmeler, makas, dur-kalk ve iki ayak arası geçiş girer; yanındaki rakip omuz omuza sokulur.
 * Koşunun başı, sonu, kayıt ve skor değişmez; her şey yalnızca `t`den hesaplanır.
 * Ölçüler desimetre, saatler maç saniyesi.
 */
type Point = readonly [number, number];
interface Who {
  side: Side;
  slot: number;
}
/** İçe ya da dışa kesme, iki ayak arası hızlı geçiş, makasla aldatıp çıkma, tabanla dur-kalk. */
export type Skill = "cut" | "switch" | "scissors" | "stop";
export interface Move {
  t: number;
  who: Who;
  skill: Skill;
  /** Topu çeken ayak (±1). */
  foot: number;
  dirX: number;
  dirY: number;
  /** Gövdenin ve topun koşu çizgisinden ayrıldığı yol. */
  dx: number;
  dy: number;
  /** Koşu çizgisine döndüğü an: top ayaktan çıkmadan önce. */
  end: number;
}
export interface Shove {
  /** Omuzların buluştuğu aralık. */
  from: number;
  until: number;
  carrier: Who;
  rival: Who;
  /** Savunmacının bu aralıkta topu taşıyana göre yeri. */
  x: number;
  y: number;
}
export interface Weaves {
  moves: Move[];
  shoves: Shove[];
}

const BEFORE = 0.7;
const AFTER = 1.5;
/** Topu aldıktan sonra ve topu çıkarmadan önce serbest bırakılan süre (sn). */
const SETTLED = 0.45;
const RELEASE = 0.95;
/** Koşu sayılan hız (dm/sn) ve oyuncunun sahnede çıkabileceği hız. */
const RUNNING = 24;
const SPRINT = 92;
/** Savunmacının omuz omuza durduğu uzaklık ve yanaşma süresi. */
const SHOULDER = 8.4;
const CLOSE_IN = 0.7;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const smooth = (a: number, b: number, v: number) => {
  const u = clamp((v - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
};
const place = (f: PositionFrame, { side, slot }: Who): Point => [
  f[side][2 * slot]!,
  f[side][2 * slot + 1]!,
];
const other = (side: Side): Side => (side === "home" ? "away" : "home");

function amount(m: Move, t: number) {
  const u = t - m.t;
  // Vuruş anında sapma bitmiştir; yoksa giden topun yolu da eğilirdi.
  const back = 1 - smooth(Math.max(m.t + 0.2, m.end - 0.85), m.end, t);
  // Dur-kalkta gövde geride kalır, sonra açılarak koşusuna yetişir.
  if (m.skill === "stop") return smooth(-0.55, 0, u) * back;
  return smooth(-0.08, m.skill === "switch" ? 0.34 : 0.5, u) * back;
}
const shoveWeight = (s: Shove, t: number) =>
  smooth(s.from - CLOSE_IN, s.from, t) * (1 - smooth(s.until, s.until + CLOSE_IN, t));

function since<T>(list: readonly T[], start: (v: T) => number, t: number) {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (start(list[mid]!) < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function applyWeaves({ moves, shoves }: Weaves, f: PositionFrame, t: number) {
  for (let k = since(moves, (m) => m.t, t - AFTER); k < moves.length; k++) {
    const m = moves[k]!;
    if (m.t > t + BEFORE) break;
    const w = amount(m, t);
    if (!w) continue;
    const team = f[m.who.side];
    const j = 2 * m.who.slot;
    team[j] = team[j]! + w * m.dx;
    team[j + 1] = team[j + 1]! + w * m.dy;
    f.ball = [f.ball[0] + w * m.dx, f.ball[1] + w * m.dy];
  }
  for (let k = since(shoves, (s) => s.from, t - 4); k < shoves.length; k++) {
    const s = shoves[k]!;
    if (s.from - CLOSE_IN > t) break;
    const w = shoveWeight(s, t);
    if (!w) continue;
    const [cx, cy] = place(f, s.carrier);
    const team = f[s.rival.side];
    const j = 2 * s.rival.slot;
    // İki omuz darbesi: savunmacı yüklenir, taşıyan bir adım savrulup karşılık verir.
    const hit = Math.sin(((t - s.from) / (s.until - s.from)) * 2 * Math.PI) ** 2;
    const inside = w * (t > s.from && t < s.until ? hit : 0);
    const gap = 1 - 0.13 * inside;
    team[j] = team[j]! + w * (cx + s.x * gap - team[j]!);
    team[j + 1] = team[j + 1]! + w * (cy + s.y * gap - team[j + 1]!);
  }
}

/** `at` çalım ve müdahale sahneleri yerleşmiş görüntüdür. */
export function planWeaves(
  track: Pick<Track, "holder" | "legOf" | "encounters">,
  interval: number,
  at: (t: number) => PositionFrame & { locked?: boolean },
  busy: (who: Who, from: number, to: number) => boolean,
): Weaves {
  const moves: Move[] = [];
  const shoves: Shove[] = [];
  const { holder, legOf, encounters } = track;
  const n = holder.length;
  const involved = (who: Who, from: number, to: number) =>
    encounters.some(
      (e) =>
        e.start < to &&
        Math.max(e.end, e.settle) > from &&
        [e.attacker, e.defender].some((p) => p.side === who.side && p.slot === who.slot),
    );
  for (let i = 0; i < n;) {
    const k = holder[i]!;
    if (k < 0 || legOf[i]! >= 0) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < n && holder[j + 1] === k && legOf[j]! < 0 && legOf[j + 1]! < 0) j++;
    const who: Who = { side: k < 11 ? "home" : "away", slot: k % 11 };
    if (who.slot) carry(who, i * interval + SETTLED, j * interval - RELEASE, j * interval);
    i = j + 1;
  }
  return { moves, shoves: shoves.sort((a, b) => a.from - b.from) };

  function carry(who: Who, from: number, until: number, release: number) {
    if (until - from < 0.5) return;
    const foes = other(who.side);
    let side = 0;
    for (let t = from + 0.1; t <= until - 0.1;) {
      const now = at(t);
      const back = place(at(t - 0.3), who);
      const ahead = place(at(t + 0.3), who);
      const pace = Math.hypot(ahead[0] - back[0], ahead[1] - back[1]) / 0.6;
      if (now.locked || pace < RUNNING || busy(who, t - BEFORE, t + AFTER)) {
        t += 0.4;
        continue;
      }
      if (involved(who, t - 0.7, t + 1.2)) {
        t += 0.4;
        continue;
      }
      const dir: Point = [(ahead[0] - back[0]) / (pace * 0.6), (ahead[1] - back[1]) / (pace * 0.6)];
      const right: Point = [dir[1], -dir[0]];
      const me = place(now, who);
      // En yakın rakip: önündeyse ters yana çıkılır, yanındaysa omuz omuza gidilir.
      let near = Infinity;
      let across = 0;
      let front = 0;
      let rival = 0;
      for (let slot = 1; slot < 11; slot++) {
        const [x, y] = place(now, { side: foes, slot });
        const gap = Math.hypot(x - me[0], y - me[1]);
        if (gap >= near) continue;
        near = gap;
        rival = slot;
        across = (x - me[0]) * right[0] + (y - me[1]) * right[1];
        front = (x - me[0]) * dir[0] + (y - me[1]) * dir[1];
      }
      const seed = shotSeed(me[0], me[1], t);
      const foe: Who = { side: foes, slot: rival };
      if (rival && near < 30 && front < 12 && Math.abs(across) > 2 && seed < 0.62) {
        const end = t + CLOSE_IN + Math.min(1.5, until - t);
        if (shove(who, foe, t + CLOSE_IN, end, dir, right, Math.sign(across))) {
          side = -Math.sign(across);
          t = end + 0.3;
          continue;
        }
      }
      const pressed = near < 48;
      if (seed > (pressed ? 0.9 : 0.5)) {
        t += 0.9;
        continue;
      }
      // Art arda hamleler yan değiştirir; ilki rakibin uzağına gider.
      const turn = side
        ? -side
        : Math.abs(across) > 1 && near < 80
          ? -Math.sign(across)
          : seed < 0.25
            ? 1
            : -1;
      const pick = (seed * 7.13) % 1;
      const skill: Skill =
        pressed && pace < 62 && pick < 0.2
          ? "stop"
          : pressed && pick < 0.42
            ? "scissors"
            : pressed && pick < 0.66
              ? "switch"
              : "cut";
      const size = skill === "switch" ? 7 : skill === "scissors" ? 11 : pressed ? 12.5 : 17;
      const made =
        add(who, t, skill, turn, skill === "stop" ? 0 : size, dir, right, release) ||
        add(who, t, skill, -turn, skill === "stop" ? 0 : size * 0.8, dir, right, release);
      if (made) side = made;
      t += made ? 1.25 + 0.5 * pick : 0.5;
    }
  }

  function add(
    who: Who,
    t: number,
    skill: Skill,
    turn: number,
    size: number,
    dir: Point,
    right: Point,
    release: number,
  ) {
    const back = skill === "stop" ? -8.5 : 0;
    const m: Move = {
      t,
      who,
      skill,
      foot: turn,
      dirX: dir[0],
      dirY: dir[1],
      dx: right[0] * turn * size + dir[0] * back,
      dy: right[1] * turn * size + dir[1] * back,
      end: Math.min(release, t + (skill === "switch" ? 1.15 : 1.45)),
    };
    let before: Point | undefined;
    const rivals = other(who.side);
    for (let u = t - BEFORE; u <= t + AFTER; u += 0.1) {
      const f = at(u);
      const w = amount(m, u);
      const [x0, y0] = place(f, who);
      const p: Point = [x0 + w * m.dx, y0 + w * m.dy];
      if (w > 0.05) {
        if (p[0] < 12 || p[0] > PITCH_LENGTH - 12 || p[1] < 12 || p[1] > PITCH_WIDTH - 12) return 0;
        // Rakibin üstüne kesilmez.
        for (let slot = 1; slot < 11; slot++) {
          const [x, y] = place(f, { side: rivals, slot });
          const gap = Math.hypot(x - p[0], y - p[1]);
          if (gap < 7 && gap < Math.hypot(x - x0, y - y0)) return 0;
        }
      }
      if (before && Math.hypot(p[0] - before[0], p[1] - before[1]) > SPRINT * 0.1) return 0;
      before = p;
    }
    moves.push(m);
    return turn;
  }

  function shove(
    carrier: Who,
    rival: Who,
    from: number,
    until: number,
    dir: Point,
    right: Point,
    hand: number,
  ) {
    if (until - from < 0.6 || busy(rival, from - 1, until + 1)) return false;
    if (involved(rival, from - 1, until + 1) || involved(carrier, from - 0.5, until + 0.5))
      return false;
    if (
      shoves.some(
        (s) => s.rival.side === rival.side && s.rival.slot === rival.slot && s.until > from - 2,
      )
    )
      return false;
    const s: Shove = {
      from,
      until,
      carrier,
      rival,
      x: right[0] * hand * SHOULDER - dir[0] * 1.6,
      y: right[1] * hand * SHOULDER - dir[1] * 1.6,
    };
    let before: Point | undefined;
    for (let u = from - CLOSE_IN; u <= until + CLOSE_IN; u += 0.1) {
      const f = at(u);
      const w = shoveWeight(s, u);
      const [x, y] = place(f, rival);
      const [cx, cy] = place(f, carrier);
      if (w > 0.5 && Math.hypot(x - cx, y - cy) > 42) return false;
      const p: Point = [x + w * (cx + s.x - x), y + w * (cy + s.y - y)];
      if (before && Math.hypot(p[0] - before[0], p[1] - before[1]) > SPRINT * 0.1) return false;
      before = p;
    }
    shoves.push(s);
    return true;
  }
}

import type { PositionFrame, MatchEvent } from "@kagz/shared";
import { ACTION_LEAD } from "./clip";
import { trackOf, type PlayFrame } from "./play-track";

type Move = (f: PlayFrame, t: number) => void;
const ease = (u: number) => u * u * (3 - 2 * u);
const clamp = (x: number) => Math.max(0, Math.min(1, x));

// Kurgusal maçta iki temas arasına eklenen hareketler. Başlangıç ve bitişte
// konum ve hız farkı sıfır. Duran toplara, vuruşlara ve uçuşlara uygulanmaz.
export function trialMotion(
  frames: PositionFrame[],
  dt: number,
  events: MatchEvent[],
  dynamics = false,
) {
  const { holder, legs, legOf } = trackOf(frames, dt);
  const moves = new Map<number, Move>();
  let previous = 0;
  for (let start = 0; start < holder.length;) {
    const k = holder[start]!,
      j = (k % 11) * 2;
    let end = start;
    while (end + 1 < holder.length && holder[end + 1] === k) end++;
    const first = start;
    start = end + 1;
    if (k < 0 || !j || end - first < 3) continue;
    const side = k < 11 ? "home" : "away",
      other = k < 11 ? "away" : "home";
    const from = first * dt,
      to = end * dt,
      span = to - from;
    while (previous + 1 < events.length && events[previous + 1]!.t <= from) previous++;
    const entry = events[previous];
    if (!entry || !["pass", "dribble", "interception", "tackle", "longBall"].includes(entry.type))
      continue;
    if (
      events[previous + 1] &&
      events[previous + 1]!.t < to &&
      events[previous + 1]!.type !== "dribble"
    )
      continue;
    const a = frames[first]![side],
      b = frames[end]![side];
    const dx = b[j]! - a[j]!,
      dy = b[j + 1]! - a[j + 1]!,
      length = Math.hypot(dx, dy);
    if (length < 16 || length / span > 79 || span > 6) continue;
    const ux = dx / length,
      uy = dy / length;
    const mid = frames[Math.floor((first + end) / 2)]!;
    const x = mid[side][j]!,
      y = mid[side][j + 1]!;
    let gap = 60,
      away = 0;
    for (let i = 2; i < 22; i += 2) {
      const rx = mid[other][i]! - x,
        ry = mid[other][i + 1]! - y;
      if (rx * ux + ry * uy < -14) continue;
      const d = Math.hypot(rx, ry);
      if (d < gap) {
        gap = d;
        away = Math.sign(rx * uy - ry * ux);
      }
    }
    const load = clamp((56 - gap) / 40);
    const width = Math.min(10, span * 3.2, Math.max(0, Math.min(x, 1050 - x, y, 680 - y) - 12));
    // Açık alanda kontrollü ilk dokunuş ve patlayıcı ikinci adım.
    // Pres gelince omuz aldatması, dışa çıkış ve kısa dokunuş.
    const swerve = width * away * load;
    const burst = Math.min(length * 0.055, 4, Math.max(0, (78 * span - length) / 9)) * (1 - load);
    if (!burst && !swerve) continue;
    const apply: Move = (f, t) => {
      const u = (t - from) / span;
      if (u <= 0 || u >= 1 || f.locked || f.hidden || f.loft || f.ballHeight) return;
      const row = f[side],
        px = row[j]!,
        py = row[j + 1]!;
      if (Math.hypot(f.ball[0] - px, f.ball[1] - py) > 11) return;
      const w = Math.sin(Math.PI * u) ** 2;
      const lateral = swerve * w * (2 * ease(clamp(u / 0.56)) - 1);
      const push = -burst * w * Math.sin(2 * Math.PI * u);
      const mx = push * ux - lateral * uy,
        my = push * uy + lateral * ux;
      const room = clamp(
        (Math.min(
          px,
          1050 - px,
          py,
          680 - py,
          f.ball[0],
          1050 - f.ball[0],
          f.ball[1],
          680 - f.ball[1],
        ) -
          3) /
          12,
      );
      let space = room;
      for (let i = 0; i < 22; i += 2) {
        if (i !== j)
          space = Math.min(
            space,
            clamp((Math.hypot(row[i]! - px - mx, row[i + 1]! - py - my) - 6) / 8),
          );
      }
      row[j] = px + mx * space;
      row[j + 1] = py + my * space;
      // Baskıda kısa dokun, boş alanda ilk adımda topu en çok 22 cm öne aç.
      const touch = dynamics ? Math.sin(Math.PI * clamp((t - from) / 0.75)) ** 2 : 0;
      const lead = touch * (1 - load) * Math.min(2.2, length / span / 24);
      const shield = load * w * away * 1.6;
      f.ball = [
        f.ball[0] + (mx - uy * shield + ux * lead) * space,
        f.ball[1] + (my + ux * shield + uy * lead) * space,
      ];
    };
    for (let i = first; i < end; i++) if (legOf[i] === -1) moves.set(i, apply);
  }
  // Pas veya ortayı bekleyen oyuncu önce savunmacının kör tarafına
  // açılır, sonra kayıtlı buluşma noktasına çapraz hızlanır.
  const runs = new Map<number, Move>();
  for (const l of legs) {
    const { a, b } = l;
    if (
      l.fetch ||
      !a.who ||
      !b.who ||
      !b.who.slot ||
      a.who.side !== b.who.side ||
      a.who.slot === b.who.slot
    )
      continue;
    const span = b.t - a.t;
    if (span < 1.2 || span > 4 || Math.hypot(a.x - b.x, a.y - b.y) < 115) continue;
    const { side, slot } = b.who,
      j = slot * 2;
    const mid = frames[Math.round(((a.t + b.t) * 0.5) / dt)]!,
      opp = mid[side === "home" ? "away" : "home"];
    let mark = -1,
      gap = 45;
    for (let i = 2; i < 22; i += 2) {
      const dist = Math.hypot(opp[i]! - mid[side][j]!, opp[i + 1]! - mid[side][j + 1]!);
      if (dist < gap) {
        mark = i;
        gap = dist;
      }
    }
    if (mark < 0) continue;
    const dir = Math.sign(mid[side][j + 1]! - opp[mark + 1]!) || Math.sign(b.y - 340);
    const offset = dir * Math.min(l.loft ? 13 : 8, span * 3.7);
    const apply: Move = (f, t) => {
      const u = (t - a.t) / span;
      if (u <= 0 || u >= 1 || f.hidden || f.locked) return;
      const row = f[side],
        y = row[j + 1]!,
        x = row[j]!;
      const free = clamp((Math.hypot(f.ball[0] - x, f.ball[1] - y) - 13) / 22);
      const shift =
        offset * Math.sin(u * Math.PI) ** 2 * free * clamp((Math.min(y, 680 - y) - 5) / 14);
      let room = 1;
      for (let i = 0; i < 22; i += 2)
        if (i !== j)
          room = Math.min(room, clamp((Math.hypot(row[i]! - x, row[i + 1]! - y - shift) - 6) / 9));
      row[j + 1] = y + shift * room;
    };
    for (let i = Math.floor(a.t / dt); i * dt < b.t; i++) runs.set(i, apply);
  }
  return (f: PlayFrame, t: number) => {
    const i = Math.floor(t / dt);
    moves.get(i)?.(f, t);
    runs.get(i)?.(f, t);
  };
}

// Son iki adımda kalçayı gelen koşuya göre aç. Temas ekseni ve zamanını koru.
export function trialApproach(
  actions: import("./clip").ClipAction[],
  frames: PositionFrame[],
  dt: number,
  swapped: boolean,
  dynamics = false,
) {
  for (const a of actions) {
    if (dynamics && !a.slot && a.reactAt !== undefined && a.reach) {
      const hit = a.t + ACTION_LEAD[a.kind];
      if (a.nearMiss) {
        // Son anda dışa açılan topa uzan, topu eldivene bağlama.
        if (a.reach.lateral > 1.4 && a.reach.height > 0.75) a.fingertip = true;
      } else if (a.flight && a.shotSeq !== undefined) {
        const { release, dx, dz } = a.flight;
        const span = hit - release;
        if (span > 0.1) {
          const pace = Math.hypot(dx, dz) / span;
          const delay = a.followUp ? 0.095 : 0.18 - 0.055 * clamp((pace - 14) / 16);
          const ready = release + Math.min(delay, span * 0.55);
          a.reactAt = Math.max(a.t, ready, a.reactAt - 0.045);
        }
      }
    }
    const s = a.stance;
    if (
      !s ||
      !a.kick ||
      !a.slot ||
      a.air ||
      a.kind === "penaltyKick" ||
      !(a.kind === "kick" || a.kind === "strike" || a.kind === "kickLong")
    )
      continue;
    const i = Math.floor(a.t / dt);
    if (i <= 0 || i >= frames.length) continue;
    const p = frames[i - 1]![a.side],
      q = frames[i]![a.side],
      j = a.slot * 2;
    const dx = q[j]! - p[j]!,
      dy = q[j + 1]! - p[j + 1]!;
    const speed = Math.hypot(dx, dy) / (dt * 10);
    if (speed < 1.2 || speed > 10) continue;
    const angle = Math.atan2(dx, dy) + (swapped ? Math.PI : 0) - s.yaw;
    const cut = Math.atan2(Math.sin(angle), Math.cos(angle));
    const turn = (a.kind === "kick" ? 0.38 : 0.56) * Math.tanh(cut) * clamp(speed / 5);
    a.stance = { ...s, approach: s.approach * 0.65 + turn };
  }
}

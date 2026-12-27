import {
  PITCH_LENGTH as L,
  PITCH_WIDTH as W,
  type MatchEvent,
  type MatchLineups,
  type PositionFrame,
  type Side,
} from "@kagz/shared";
import { lineupsAt } from "../match/replay";

export interface Lane {
  side: Side;
  j: number;
  start: number;
  hit: number;
  receive?: boolean;
  dx: number;
  dy: number;
}
const mid = W / 2;
const ease = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));

// Desimetre. Topu sürerken son adımları kısalt. Uçuşun sonu, kaleci ve
// şut sonucu kayıtta kalır. Kontrollü bir yaklaşma yoksa topu taşıma.
export function planLanes(
  events: readonly MatchEvent[],
  initial: MatchLineups,
  frames: PositionFrame[],
  dt: number,
) {
  const lanes: Lane[] = [];
  if (dt !== 0.5) return lanes;
  for (let i = 1; i < events.length; i++) {
    const e = events[i]!,
      p = events[i - 1]?.type === "substitution" && i > 1 ? events[i - 2]! : events[i - 1]!,
      side = e.side;
    const regain =
      p.type === "interception" &&
      p.playerId === e.playerId &&
      p.t === e.t &&
      events[i - 2]?.type === "pass";
    if (
      e.type !== "shot" ||
      e.shotKind !== "foot" ||
      !side ||
      p.side !== side ||
      (!regain && e.t - p.t < 1.45) ||
      !(
        regain ||
        (p.type === "dribble" && p.playerId === e.playerId) ||
        ((p.type === "pass" || p.type === "longBall") && p.targetPlayerId === e.playerId)
      )
    )
      continue;
    const player = lineupsAt(initial, events as MatchEvent[], i)?.[side].find(
      (r) => r.playerId === e.playerId,
    );
    if (!player?.slot) continue;
    const j = player.slot * 2;
    // Olay saati ilk havadaki kareye denk gelebilir. Son ayak temasını bul.
    let k = Math.floor(e.t / dt);
    const current = frames[k];
    if (!current) continue;
    if (
      (current.ballHeight ?? 0) > 1 ||
      Math.hypot(current.ball[0] - current[side][j]!, current.ball[1] - current[side][j + 1]!) > 11
    )
      k--;
    const f = frames[k];
    if (!f) continue;
    const sign = side === "home" ? 1 : -1,
      depth = sign === 1 ? L - f.ball[0] : f.ball[0],
      y = f.ball[1] - mid;
    if (depth < 0 || depth > 183 || Math.abs(y) > 120) continue;
    let first = k;
    for (let h = k; h >= k - 5 && h >= 0; h--) {
      const a = frames[h]!;
      if (
        a.t < p.t ||
        (a.ballHeight ?? 0) > 1 ||
        Math.hypot(a.ball[0] - a[side][j]!, a.ball[1] - a[side][j + 1]!) > 11
      )
        break;
      first = h;
    }
    // Tek vuruş: hızlı gelen yer pasını kaleye sürüklenmeden karşıla.
    // Önceki konum topun geliş hattında değilse mevcut temas yerini koru.
    const single = first === k;
    if (
      single &&
      depth >= 60 &&
      depth <= 125 &&
      p.type === "pass" &&
      (f.ballHeight ?? 0) <= 1 &&
      Math.hypot(f.ball[0] - f[side][j]!, f.ball[1] - f[side][j + 1]!) <= 11
    ) {
      // Tek pasla şut: seyrek örneklerden kurulan uçuş son teması
      // atlamasın. Ham kayıtta alıcının ayağında olan topu esas al.
      lanes.push({
        side,
        j,
        start: Math.max(p.t, f.t - 1.7),
        hit: f.t,
        dx: 0,
        dy: 0,
        receive: true,
      });
      continue;
    }
    if (single) {
      const incoming = frames[k - 1];
      if (
        !incoming ||
        depth >= 61 ||
        Math.abs(y) > 60 ||
        (f.ballHeight ?? 0) > 1 ||
        (incoming.ballHeight ?? 0) > 1 ||
        sign * (f.ball[0] - incoming.ball[0]) < 13 ||
        Math.hypot(f.ball[0] - f[side][j]!, f.ball[1] - f[side][j + 1]!) > 11 ||
        (!regain && p.type !== "pass")
      )
        continue;
      first = k - 1;
    }
    const span = (k - first) * dt;
    if (span < 0.5) continue;
    const rival = side === "home" ? "away" : "home",
      opp = f[rival];
    let pressure = Infinity,
      markerY = mid;
    for (let h = 2; h < 22; h += 2) {
      const gap = Math.hypot(opp[h]! - f.ball[0], opp[h + 1]! - f.ball[1]);
      if (gap < pressure) {
        pressure = gap;
        markerY = opp[h + 1]!;
      }
    }
    const origin = frames[first]!.ball;
    const wing = ["LM", "RM", "LW", "RW"].includes(player.position);
    const sideStep =
      Math.sign(Math.abs(y) > 10 ? y : pressure < 38 ? f.ball[1] - markerY : origin[1] - mid) ||
      sign;
    const angle = wing || Math.abs(origin[1] - mid) > 44 || pressure < 32;
    const across =
      !single && angle && Math.abs(y) < 65 ? sideStep * Math.min(wing ? 34 : 24, span * 15) : 0;
    // Yayda baskıya gelen orta saha, ceza alanına girmeden topu çıkarır.
    const arc =
      depth > 129 && depth < 171 && (pressure < 46 || ["AM", "CM", "DM"].includes(player.position));
    const stop =
      depth < 71
        ? 76 + Math.min(10, Math.abs(y) * 0.25)
        : arc
          ? 171
          : pressure < 28
            ? depth + 13
            : depth;
    const back = Math.max(
      0,
      Math.min(stop - depth, single ? Math.min(21, sign * (f.ball[0] - origin[0])) : span * 32, 56),
    );
    if (!back && !across) continue;
    const dx = -sign * back;
    // Kapalı omza açılma. Takım arkadaşının veya rakibin üzerinden geçme.
    let dy = across;
    for (const team of [side, rival] as const) {
      for (let h = 0; h < 22; h += 2) {
        if (team === side && h === j) continue;
        const ox = f[team][h]! - f.ball[0] - dx,
          oy = f[team][h + 1]! - f.ball[1];
        if (Math.abs(ox) < 11 && oy * dy > 0 && Math.abs(oy) < Math.abs(dy) + 11)
          dy = Math.sign(dy) * Math.max(0, Math.abs(oy) - 11);
      }
    }
    // Yay çevresinde enine ve geriye iki tam adım eklemek yerine
    // ortak bir hareket payı kullan. Kaleye yakın duruşta fren payı ayrı.
    const scale = depth < 71 ? 1 : Math.min(1, (arc ? 30 : 20) / Math.max(1, Math.hypot(dx, dy)));
    if (dx || dy)
      lanes.push({ side, j, start: frames[first]!.t, hit: f.t, dx: dx * scale, dy: dy * scale });
  }
  return lanes;
}

export function applyLane(l: Lane, f: PositionFrame, t: number, raw: PositionFrame) {
  const u = ease((t - l.start) / (l.hit - l.start));
  const body = u * ease((l.hit + 1.65 - t) / 1.55);
  const ball = u * ease((l.hit + 0.5 - t) / 0.5);
  const a = f[l.side];
  if (l.receive) {
    const from = raw[l.side];
    for (const j of [l.j, l.j + 1]) a[j] = a[j]! + body * (from[j]! - a[j]!);
    if (ball > 0)
      f.ball = [
        f.ball[0] + ball * (raw.ball[0] - f.ball[0]),
        f.ball[1] + ball * (raw.ball[1] - f.ball[1]),
      ];
    return;
  }
  a[l.j] = a[l.j]! + body * l.dx;
  a[l.j + 1] = a[l.j + 1]! + body * l.dy;
  if (ball > 0) f.ball = [f.ball[0] + ball * l.dx, f.ball[1] + ball * l.dy];
}
